// OURS (2026-12-23): the keyboard's focus ring beats global.scss, which removes
// every outline with !important, and gives way to a screen's own ring.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/frontend/ours/brand/brand.fonts', () => ({ caveat: {}, delaGothic: {}, instrumentSans: {} }));
vi.mock('@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font', () => ({ jakartaSans: {} }));

import { focusRingCss } from './brand.style';

describe('focusRingCss', () => {
  it('is still needed: upstream removes every outline', () => {
    const scss = readFileSync(join(__dirname, '../../app/global.scss'), 'utf8');
    expect(scss).toMatch(/body \* \{\s*outline: none !important;/);
  });

  it('shows only for the keyboard, on native controls without a ring of their own', () => {
    const css = focusRingCss();
    expect(css).toContain(':focus-visible {');
    expect(css).toContain('outline: 2px solid var(--new-btn-text) !important');
    expect(css).toContain('button, a[href], summary, select');
    expect(css).toContain(':not([class*="focus-visible:"])');
    // everything but body and :focus-visible sits in :where(), so weighs nothing
    expect(css.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '').trim()).toMatch(/^body :focus-visible|^body\s*:focus-visible/);
  });
});
