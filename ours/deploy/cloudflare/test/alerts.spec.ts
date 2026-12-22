import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(public ctx: unknown, public env: unknown) {}
  },
}));
import { AlertState, firstState, Health, nextAlert } from '../src/alerts';
import { AppContainer } from '../src/index';

const start = Date.UTC(2026, 11, 22, 9, 0);
const fine: Health = { problems: [], overdue: 0, failed: {} };

// One check a minute, keeping the state each time as the Worker does.
const run = (checks: (Health | undefined)[], from: AlertState = firstState(start), at = start) => {
  let state = from;
  const sent: { minute: number; subject: string; text: string }[] = [];
  checks.forEach((health, minute) => {
    const next = nextAlert(state, health, at + minute * 60_000);
    state = next.sent ?? next.state;
    if (next.alert) sent.push({ minute, ...next.alert });
  });
  return { state, sent };
};
const minutes = <T>(count: number, value: T) => Array<T>(count).fill(value);

describe('operator alerts', () => {
  it('says nothing while everything works, or during a deploy', () => {
    expect(run([...minutes(30, fine), ...minutes(12, undefined), ...minutes(30, fine)]).sent).toEqual([]);
  });

  it('emails once when the app stays down, and once when it is back', () => {
    const { sent } = run([fine, ...minutes(60, undefined), ...minutes(30, fine)]);
    expect(sent.map(({ minute, subject }) => [minute, subject])).toEqual([
      [16, 'Kanosena alert: something is not working'],
      [65, 'Kanosena is working again'],
    ]);
    expect(sent[0].text).toContain('has not answered');
  });

  it('names late posts at once and other problems after five minutes, and emails again when more goes wrong', () => {
    const late: Health = { ...fine, problems: ['overdue'], overdue: 4 };
    const both: Health = { ...late, problems: ['worker', 'overdue'] };
    const { sent } = run([...minutes(10, late), ...minutes(10, both), ...minutes(20, late)]);
    expect(sent.map(({ minute }) => minute)).toEqual([0, 15]);
    expect(sent[0].text).toContain('Posts late: 4');
    expect(sent[1].text).toContain('background worker');
  });

  it('ignores a passing problem', () => {
    const slow: Health = { ...fine, problems: ['redis'] };
    expect(run(Array.from({ length: 60 }, (_, i) => (i % 10 < 3 ? slow : fine))).sent).toEqual([]);
  });

  it('reports an app that keeps crashing, and a problem beside one that comes and goes, once each', () => {
    const crashing = Array.from({ length: 240 }, (_, i) => (i % 13 < 12 ? undefined : fine));
    expect(run(crashing).sent.map(({ minute }) => minute)).toEqual([15]);
    const worker: Health = { ...fine, problems: ['worker'] };
    const both: Health = { ...fine, problems: ['worker', 'redis'] };
    const flapping = Array.from({ length: 240 }, (_, i) => (i % 6 < 3 ? worker : both));
    expect(run(flapping).sent).toHaveLength(2);
  });

  it('does not say all is well while the app is down, still broken, or was not asked', () => {
    const worker: Health = { ...fine, problems: ['worker'] };
    const subjects = (checks: (Health | undefined)[]) => run(checks).sent.map(({ minute, subject }) => [minute, subject]);
    // The worker stops, then the whole app, then all is well.
    expect(subjects([...minutes(10, worker), ...minutes(30, undefined), ...minutes(30, fine)])).toEqual([
      [5, 'Kanosena alert: something is not working'],
      [25, 'Kanosena alert: something is not working'],
      [44, 'Kanosena is working again'],
    ]);
    // The app comes back without its worker.
    expect(subjects([...minutes(20, undefined), ...minutes(20, worker), ...minutes(10, fine)])).toEqual([
      [15, 'Kanosena alert: something is not working'],
      [25, 'Kanosena alert: something is not working'],
      [44, 'Kanosena is working again'],
    ]);
    // The app goes down again while posts are still late from the first time.
    const late: Health = { ...fine, problems: ['overdue'], overdue: 1 };
    expect(subjects([...minutes(20, undefined), ...minutes(20, late), ...minutes(20, undefined), late, ...minutes(9, fine)])).toEqual([
      [15, 'Kanosena alert: something is not working'],
      [20, 'Kanosena alert: something is not working'],
      [55, 'Kanosena alert: something is not working'],
      [60, 'Kanosena alert: something is not working'],
      [65, 'Kanosena is working again'],
    ]);
    // No checks for 6 minutes, and still broken after that.
    const { state } = run(minutes(10, worker));
    expect(nextAlert(state, worker, start + 16 * 60_000).alert).toBeUndefined();
  });

  it('keeps its clock and the all-clear when an email could not go', () => {
    let state = firstState(start);
    const unsent = (minute: number, health: Health | undefined) => {
      const next = nextAlert(state, health, start + minute * 60_000);
      state = next.state;
      return next.alert?.subject;
    };
    for (let minute = 0; minute < 15; minute++) unsent(minute, undefined);
    for (let minute = 15; minute < 25; minute++) {
      expect(unsent(minute, undefined)).toBe('Kanosena alert: something is not working');
    }
    state = nextAlert(state, undefined, start + 25 * 60_000).sent!;
    for (let minute = 26; minute < 30; minute++) expect(unsent(minute, fine)).toBeUndefined();
    for (let minute = 30; minute < 40; minute++) expect(unsent(minute, fine)).toBe('Kanosena is working again');
  });

  it('reports failed posts at once, then at most hourly, counting from the last email', () => {
    const failing: Health = { ...fine, failed: { facebook: 2, x: 1 } };
    const { sent, state } = run([fine, ...minutes(70, failing)]);
    expect(sent.map(({ minute, subject }) => [minute, subject])).toEqual([
      [1, 'Kanosena alert: 3 posts failed'],
      [61, 'Kanosena alert: 3 posts failed'],
    ]);
    expect(sent[0].text).toContain('facebook: 2\nx: 1');
    expect(sent[0].text).toContain('22/12/2026, 09:00:00');
    expect(state.failedFrom).toBe(start + 61 * 60_000);
  });
});

describe('sending them', () => {
  const wait = vi.fn();
  beforeEach(() => { wait.mockReturnValue(new Promise(() => undefined)); vi.stubGlobal('scheduler', { wait }); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const app = (env: Record<string, unknown>) => {
    const stored = new Map<string, unknown>();
    const ctx = {
      container: undefined, // as on 20/11/2026: nothing can answer
      storage: {
        get: async (key: string) => stored.get(key),
        put: async (key: string, value: unknown) => { stored.set(key, value); },
      },
    };
    return new AppContainer(ctx as never, env as never);
  };
  const at = (minute: number) => vi.spyOn(Date, 'now').mockReturnValue(start + minute * 60_000);

  it('emails the operator, trying again if the email could not go', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const send = vi.fn().mockRejectedValueOnce(new Error('try later')).mockResolvedValue({});
    const instance = app({ OURS_ALERT_EMAIL: 'ops@example.test', ALERTS: { send } });
    for (let minute = 0; minute < 15; minute++) { at(minute); await instance.checkHealth(); }
    at(15);
    await expect(instance.checkHealth()).rejects.toThrow('try later');
    at(16);
    await instance.checkHealth();
    at(17);
    await instance.checkHealth();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({
      to: 'ops@example.test', subject: 'Kanosena alert: something is not working',
    }));
  });

  it('gives up on an email that hangs, and tries again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const send = vi.fn().mockReturnValueOnce(new Promise(() => undefined)).mockResolvedValue({});
    const instance = app({ OURS_ALERT_EMAIL: 'ops@example.test', ALERTS: { send } });
    for (let minute = 0; minute < 15; minute++) { at(minute); await instance.checkHealth(); }
    wait.mockResolvedValueOnce(undefined);
    at(15);
    await expect(instance.checkHealth()).rejects.toThrow('not accepted in 30 seconds');
    at(16);
    await instance.checkHealth();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sends one email when several checks arrive together', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const send = vi.fn().mockResolvedValue({});
    const instance = app({ OURS_ALERT_EMAIL: 'ops@example.test', ALERTS: { send } });
    for (let minute = 0; minute < 15; minute++) { at(minute); await instance.checkHealth(); }
    at(15);
    await Promise.all([1, 2, 3, 4].map(() => instance.checkHealth()));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('is off without an address', async () => {
    const send = vi.fn();
    const instance = app({ ALERTS: { send } });
    for (const minute of [0, 1, 30]) { at(minute); await instance.checkHealth(); }
    expect(send).not.toHaveBeenCalled();
  });
});
