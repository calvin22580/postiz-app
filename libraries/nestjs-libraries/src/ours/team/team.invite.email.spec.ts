// OURS (2026-12-24): what the invitation emails say, with typed names in them.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { businessLabel, inviteEmail, joinedEmail } from './team.invite.email';

const invite = (business: string, extra = {}) =>
  inviteEmail({ business, inviter: 'owner@example.test', email: 'new@example.test', role: 'USER', url: 'https://app.example.test/join-team#secret', ...extra });

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_BRAND_NAME', 'Kanosena');
  vi.stubEnv('FRONTEND_URL', 'https://app.example.test');
});

describe('the business name', () => {
  it('reads as it was typed, on one line and not too long', () => {
    expect(businessLabel('Corner Café & Sons')).toBe('Corner Café & Sons');
    expect(businessLabel('  Two\r\n\tLines\u0000\u202e ')).toBe('Two Lines');
    expect([...businessLabel('x'.repeat(200))]).toHaveLength(60);
    expect(businessLabel('St. Mary’s Ltd.')).toBe('St. Mary’s Ltd.');
  });

  it('is left out when it is empty or carries a web address', () => {
    for (const name of ['', '   ', null, undefined, 'Pay at https://x.example', 'WWW.example.test', 'see x.example/pay now', 'Prizes at x.example now', 'x.example?a']) {
      expect(businessLabel(name)).toBe('a business');
    }
  });
});

describe('the emails', () => {
  it('escape everything typed by someone', () => {
    const { subject, html } = invite('<b>Shop</b> & "Co"', { inviter: '"<i>"@example.test' });
    expect(subject).toBe('Join <b>Shop</b> & "Co" on Kanosena');
    expect(html).not.toMatch(/<b>|<i>/);
    expect(html).toContain('&lt;b&gt;Shop&lt;/b&gt;');
    expect(joinedEmail({ business: '<b>Shop</b>', email: 'new@example.test', role: 'ADMIN' }).html).not.toContain('<b>');
  });

  it('say who asked, for what, and that nothing happens by itself', () => {
    const { html, footer } = invite('Corner Café', { role: 'ADMIN' });
    expect(html).toContain('owner@example.test has invited you to help with Corner Café on Kanosena, as an admin.');
    expect(html).toContain('href="https://app.example.test/join-team#secret"');
    expect(html).toContain('only for new@example.test, works once and runs out after 7 days');
    expect(footer).toContain('you won’t be added');
  });

  it('never carry the link to the person who invited them', () => {
    const { html } = joinedEmail({ business: 'Corner Café', email: 'new@example.test', role: 'USER' });
    expect(html).not.toContain('join-team');
    expect(html).toContain('/settings?tab=teams');
  });
});
