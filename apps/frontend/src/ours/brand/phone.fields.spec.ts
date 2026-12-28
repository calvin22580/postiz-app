// OURS (2026-12-27): fields on an iPhone are 16px, or tapping one zooms the page.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/frontend/ours/brand/brand.fonts', () => ({ caveat: {}, delaGothic: {}, instrumentSans: {} }));
vi.mock('@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font', () => ({ jakartaSans: {} }));

import { phoneFieldsCss } from './brand.style';

describe('phoneFieldsCss', () => {
  it('is still needed: upstream writes posts in 14px on phones', () => {
    const scss = readFileSync(join(__dirname, '../../app/global.scss'), 'utf8');
    expect(scss).toMatch(/\.flat-editor \.ProseMirror \{[^}]*font-size: 14px;/);
  });

  it('leaves out the design tool, whose text box still has that name', () => {
    const polotno = join(__dirname, '../../../../../node_modules/polotno/canvas/text-element.js');
    expect(readFileSync(polotno, 'utf8')).toContain('polotno-input');
  });

  it('covers every kind of field, on iPhones and iPads only', () => {
    const css = phoneFieldsCss();
    expect(css).toMatch(/^@supports \(-webkit-touch-callout: none\) \{/);
    expect(css).toContain('input, select, textarea:not(.polotno-input), .ProseMirror');
    expect(css).toContain('font-size: 16px !important');
  });
});
