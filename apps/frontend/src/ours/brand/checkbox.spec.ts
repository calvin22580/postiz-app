// @vitest-environment jsdom
// OURS (2026-12-27): a tick box that is off looks off, in light and dark.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Checkbox } from '@gitroom/react/form/checkbox';

vi.mock('@gitroom/frontend/ours/brand/brand.fonts', () => ({ caveat: {}, delaGothic: {}, instrumentSans: {} }));
vi.mock('@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font', () => ({ jakartaSans: {} }));

import { checkboxCss, storyLightCss } from './brand.style';

const [selector, style] = checkboxCss().split(/ \{ | \}/);
afterEach(cleanup);

describe('checkboxCss', () => {
  it.each(['default', 'hollow'] as const)('reaches the %s box only while it is off', (variant) => {
    const box = (checked: boolean) =>
      createElement(Checkbox, { variant, checked, disableForm: true, label: 'Made with AI' });
    const { rerender } = render(box(false));
    expect(screen.getByRole('checkbox').matches(selector)).toBe(true);
    rerender(box(true));
    expect(screen.getByRole('checkbox').matches(selector)).toBe(false);
  });

  it('is hollow, and outlined at 3:1 or more on every panel it sits on', () => {
    expect(style).toContain('background: none;');
    const colour = style.match(/border: 2px solid var\((--[\w-]+)\)/)![1];
    const scss = readFileSync(join(__dirname, '../../app/colors.scss'), 'utf8');
    const token = (css: string, name: string) => css.match(new RegExp(`${name}: (#[\\da-f]{6})`, 'i'))?.[1];
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (light + 0.05) / (dark + 0.05);
    };
    const [dark, light] = [scss.slice(scss.indexOf('.dark {'), scss.indexOf('.light {')), scss.slice(scss.indexOf('.light {'))];
    for (const read of [(name: string) => token(dark, name), (name: string) => token(storyLightCss(), name) ?? token(light, name)]) {
      // settings, the channel list and its row under the mouse, a phone's sheet
      for (const panel of ['--new-settings', '--new-bgColorInner', '--new-bgColor', '--new-box-hover']) {
        expect(contrast(read(colour)!, read(panel)!), panel).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('is part of the brand style', () => {
    expect(readFileSync(join(__dirname, 'brand.style.tsx'), 'utf8')).toMatch(/__html: \[[^\]]*checkboxCss\(\),/);
  });
});
