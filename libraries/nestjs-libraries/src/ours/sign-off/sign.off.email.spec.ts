// OURS (2026-12-27): what the emails about waiting posts say, with typed names
// and notes in them.
import { beforeEach, expect, it, vi } from 'vitest';
import { dueSoonEmail, noteEmail, waitingEmail } from './sign.off.email';

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_BRAND_NAME', 'Kanosena');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
});

it('escape everything typed by someone', () => {
  const typed = '<b>"x"</b>';
  for (const { html } of [
    waitingEmail({ business: typed, from: [typed], count: 1 }), dueSoonEmail({ business: typed, count: 1 }),
    noteEmail({ business: typed, from: typed, notes: [typed] }),
  ]) {
    expect(html).not.toContain('<b>');
    expect(html).toContain('https://app.example.test/approvals');
  }
});

it('count one post and several', () => {
  const several = { business: 'Fictional Bakery', from: ['a@example.test', 'b@example.test'], count: 3 };
  expect(waitingEmail(several)).toMatchObject({ subject: '3 posts waiting for your yes', html: expect.stringContaining('a@example.test and b@example.test sent you 3 posts') });
  expect(waitingEmail({ ...several, count: 1 }).subject).toBe('1 post waiting for your yes');
  expect(dueSoonEmail(several).subject).toBe('3 posts due soon still need your yes');
  expect(dueSoonEmail({ ...several, count: 1 }).subject).toBe('1 post due soon still needs your yes');
  expect(noteEmail({ business: '', from: 'a@example.test', notes: ['One', 'Two'] }).subject).toBe('a@example.test left you 2 notes about a post');
});

it('shorten a long note, and keep its lines', () => {
  const { html } = noteEmail({ business: 'Fictional Bakery', from: 'a@example.test', notes: ['One\nTwo', 'y'.repeat(900)] });
  expect(html).toContain('One<br>Two');
  expect(html).toContain('y'.repeat(499) + '…');
  expect(html).not.toContain('y'.repeat(500));
});
