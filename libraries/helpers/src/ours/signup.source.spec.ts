// @vitest-environment jsdom
// OURS: the sign-up source labels, the order they are switched on in, and
// upstream's marketing storage staying empty.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import legal from '@gitroom/frontend/ours/legal/legal.defaults.json';
import UtmSaver from '@gitroom/helpers/utils/utm.saver';
import { SIGNUP_SOURCES } from './signup.source';

const mock = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(mock.query) }));
vi.mock('@gitroom/helpers/utils/use.fire.events', () => ({ useFireEvents: () => vi.fn() }));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('sign-up source', () => {
  it('names pages and adverts only, once each', () => {
    expect(new Set(SIGNUP_SOURCES).size).toBe(SIGNUP_SOURCES.length);
    for (const source of SIGNUP_SOURCES) expect(source).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  // The policy says what we save before we save it.
  it('stays off on the live app until the privacy policy describes it', () => {
    const config = readFileSync('ours/deploy/cloudflare/wrangler.jsonc', 'utf8');
    if (!legal.signupSource) expect(config).not.toMatch(/"OURS_SIGNUP_SOURCE"\s*:\s*"true"/);
  });

  it('keeps no first page, referrer or campaign tag, and clears old ones', () => {
    for (const key of ['landingUrl', 'referrer', 'utm']) localStorage.setItem(key, '"old"');
    localStorage.setItem('theme', 'light');
    mock.query = 'utm_source=meta&from=home';
    render(createElement(UtmSaver));
    for (const key of ['landingUrl', 'referrer', 'utm']) expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem('theme')).toBe('light');
  });
});
