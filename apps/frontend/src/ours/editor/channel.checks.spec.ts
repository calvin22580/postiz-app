// OURS (2026-12-21): composer warnings name a renamed channel by its current name.
import { expect, it } from 'vitest';
import { withCurrentNames } from './channel.checks';

const selected = [
  { integration: { id: 'a', name: 'Spindle' } },
  { integration: { id: 'b', name: 'Fog Blue' } },
];

it('names each check after the channel as the composer shows it', () => {
  const checks = withCurrentNames(
    [
      { id: 'a', identifier: 'sandbox', name: 'Sandbox · Display', tooLong: true },
      { id: 'b', identifier: 'sandbox', name: 'Sandbox · Spool', emptyContent: true },
    ],
    selected
  );
  expect(checks.map((c) => `${c.name} (${c.identifier})`)).toEqual(['Spindle (sandbox)', 'Fog Blue (sandbox)']);
  expect(checks[0].tooLong).toBe(true);
  expect(checks[1].emptyContent).toBe(true);
});

it('keeps the server name for a channel the composer does not know', () => {
  expect(withCurrentNames([{ id: 'c', name: 'Sandbox · Kiln' }], selected)[0].name).toBe('Sandbox · Kiln');
});

it('passes an answer that is not a list straight through', () => {
  const answer = { message: 'nope' } as unknown as { id: string }[];
  expect(withCurrentNames(answer, selected)).toBe(answer);
});
