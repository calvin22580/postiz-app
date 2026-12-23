import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyAppLogs, newLines } from '../src/app.logs';

describe('the lines added since the last time', () => {
  let logs: string;
  let sent: string;
  const next = () =>
    execFileSync('bash', ['-c', newLines(logs, sent)], { encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  beforeEach(() => {
    logs = mkdtempSync(join(tmpdir(), 'app-logs-'));
    sent = mkdtempSync(join(tmpdir(), 'app-logs-sent-'));
  });
  afterEach(() => [logs, sent].forEach((dir) => rmSync(dir, { recursive: true })));

  it('gives each line once, with the app it came from', () => {
    writeFileSync(join(logs, 'backend-out.log'), 'one\ntwo\n');
    writeFileSync(join(logs, 'schema-push.log'), 'in sync\n');
    expect(next()).toEqual(['backend-out | one', 'backend-out | two', 'schema-push | in sync']);
    expect(next()).toEqual([]);
    appendFileSync(join(logs, 'backend-out.log'), 'three\n');
    expect(next()).toEqual(['backend-out | three']);
  });

  it('starts again with a file that was emptied', () => {
    writeFileSync(join(logs, 'backend-out.log'), 'a long first line\n');
    next();
    writeFileSync(join(logs, 'backend-out.log'), 'new\n');
    expect(next()).toEqual(['backend-out | new']);
  });

  it('keeps the newest lines of a burst and says that it left some out', () => {
    // Short and empty lines grow most when the app's name is put before them.
    writeFileSync(join(logs, 'backend-out.log'), 'x\n\n'.repeat(20_000) + 'last\n');
    const lines = next();
    expect(lines[0]).toBe('backend-out | (earlier lines left out)');
    expect(lines.at(-1)).toBe('backend-out | last');
    expect(lines.join('\n').length).toBeLessThan(31_000);
    expect(new Set(lines.slice(1, -1))).toEqual(new Set(['backend-out | x']));
  });

  it('says so too when only the app name takes it over the limit', () => {
    writeFileSync(join(logs, 'backend-out.log'), 'x\n'.repeat(10_000));
    expect(next()[0]).toBe('backend-out | (earlier lines left out)');
    appendFileSync(join(logs, 'backend-out.log'), 'x\n'.repeat(1_000));
    expect(next()).toEqual(Array(1_000).fill('backend-out | x'));
  });

  it('looks where the start script puts them', () => {
    const start = readFileSync('ours/deploy/cloudflare/start.sh', 'utf8');
    const home = /PM2_HOME:-([^}]+)}/.exec(start)![1];
    expect(newLines()).toContain(`cd '${home}/logs'`);
  });

  it('is quiet before the app has a log folder', () => {
    logs = join(logs, 'none');
    expect(next()).toEqual([]);
    logs = join(logs, '..');
  });
});

describe('copying them into the Worker logs', () => {
  const container = (exec: () => unknown) => ({ running: true, exec }) as unknown as Container;
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  beforeEach(() => vi.stubGlobal('scheduler', { wait: (ms: number) => new Promise((done) => setTimeout(done, ms)) }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    log.mockClear();
    warn.mockClear();
  });

  it('logs one line at a time, without colours', async () => {
    const stdout = new TextEncoder().encode('backend-out | \x1b[32mstarted\x1b[39m\n\nbackend-out | ready\n').buffer;
    await copyAppLogs(container(async () => ({ output: async () => ({ stdout, exitCode: 0 }) })));
    expect(log.mock.calls).toEqual([['backend-out | started'], ['backend-out | ready']]);
  });

  it('logs what arrived before the script was cut off, and says that it was', async () => {
    const stdout = new TextEncoder().encode('backend-out | started\n').buffer;
    await copyAppLogs(container(async () => ({ output: async () => ({ stdout, exitCode: 124 }) })));
    expect(log.mock.calls).toEqual([['backend-out | started']]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('gives up on a container that fails or never answers', async () => {
    await copyAppLogs(container(async () => { throw new Error('no'); }));
    expect(warn).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    const copied = copyAppLogs(container(() => new Promise(() => undefined)));
    await vi.advanceTimersByTimeAsync(90_000);
    await copied;
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
