// OURS (2026-12-24): app.look.ts dresses upstream's screens through the classes
// they already have. When an upstream release renames one, the look it carried
// is lost without a word, so this fails and names the file to look at.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appLookCss } from './app.look';

const read = (path: string) => readFileSync(join(__dirname, '../../', path), 'utf8');
// the class as Tailwind writes it in a stylesheet
const selector = (name: string) => '.' + name.replace(/[[\]:.#/]/g, '\\$&');

const hooks: Record<string, string[]> = {
  'components/new-layout/layout.component.tsx': ['id="left-menu"', 'blurMe'],
  'components/new-layout/menu-item.tsx': ['truncate'],
  'components/launches/calendar.tsx': [
    'k-card k-card-${display}', 'grid-rows-[62px_auto]', 'repeated-strip', 'bg-newColColor', 'min-h-[40px]', 'line-clamp-1',
    'ring-green-500', 'ring-red-500', 'bg-green-500', 'bg-red-500', 'px-[5px] bg-btnPrimary', 'text-shadow-tags', 'text-red-500',
    'bg-newTableHeader', 'bg-newTableTextFocused text-black', 'whitespace-nowrap', 'sr-only group-hover:not-sr-only',
  ],
  'components/launches/new.post.tsx': ['pt-[12px] pb-[14px]', 'text-start'],
  'components/launches/add.provider.component.tsx': ['pt-[12px] pb-[14px]', 'text-start'],
  'components/settings/metric.component.tsx': ['bg-sixth border-fifth border rounded-[4px]', 'mt-[4px]'],
  'components/settings/global.settings.tsx': ['h3 className="text-[20px]"'],
  'components/media/media.component.tsx': ['truncate', 'bg-black/60'],
};

describe('appLookCss', () => {
  it.each(Object.entries(hooks))('still finds its classes in %s', (file, names) => {
    const source = read(file);
    for (const name of names) expect(source, name).toContain(name);
  });

  it('names those classes the way Tailwind does', () => {
    const css = appLookCss();
    for (const name of ['grid-rows-[62px_auto]', 'min-h-[40px]', 'pt-[12px]', 'rounded-[4px]', 'bg-black/60']) {
      expect(css).toContain(selector(name));
    }
  });

  it('closes every block it opens', () => {
    const css = appLookCss();
    expect(css.split('{').length).toBe(css.split('}').length);
    expect(css).not.toContain('undefined');
  });
});
