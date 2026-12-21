import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const rebrandLoader = require('./rebrand.cjs');
const { rebrand, UK_COPY, UK_COPY_PATH } = rebrandLoader;

const repoRoot = path.resolve(__dirname, '../../../../..');
const translation = 'libraries/react-shared-libraries/src/translation/locales/en/translation.json';
// The loader as the bundler calls it: options from with-ours.mjs, absolute path.
const load = (file: string) =>
  rebrandLoader.call(
    { getOptions: () => ({ name: 'Kanosena' }), resourcePath: path.join(repoRoot, file) },
    readFileSync(path.join(repoRoot, file), 'utf8')
  );

describe('frontend build-time rebrand', () => {
  it('replaces the product name as a whole word', () => {
    expect(rebrand("title: 'Postiz Calendar'", '/x/page.tsx', 'Kanosena')).toBe(
      "title: 'Kanosena Calendar'"
    );
    expect(rebrand('"Welcome to Postiz"', '/x/en/translation.json', 'Kanosena')).toBe(
      '"Welcome to Kanosena"'
    );
  });

  it('leaves code, URLs and package names alone', () => {
    for (const s of ['PostizApi', 'MyPostizAgent', 'postiz.com', '@postiz/node', 'gitroomhq/postiz-app']) {
      expect(rebrand(s, '/x/a.tsx', 'Kanosena')).toBe(s);
    }
  });

  it('never rewrites third-party testimonials', () => {
    const src = 'I just found out about Postiz';
    expect(
      rebrand(src, '/r/libraries/react-shared-libraries/src/helpers/testomonials.tsx', 'Kanosena')
    ).toBe(src);
  });

  it('points upstream legal links at ours', () => {
    const src = "href={`https://postiz.com/terms`} href={`https://postiz.com/privacy`}";
    expect(rebrand(src, '/x/register.tsx', 'Kanosena')).toBe(
      'href={`/terms.html`} href={`/privacy.html`}'
    );
    expect(
      rebrand('https://postiz.com/terms', '/x/a.tsx', 'Kanosena', {
        'https://postiz.com/terms': 'https://example.co.uk/terms',
      })
    ).toBe('https://example.co.uk/terms');
  });

  it('corrects upstream English only in the file the table names', () => {
    const tableFile = '/r/apps/frontend/src/components/launches/tags.component.tsx';
    expect(rebrand("'Tag Color'", '/r/' + translation, 'Kanosena')).toBe("'Tag Colour'");
    expect(rebrand("'Tag Color'", tableFile, 'Kanosena')).toBe("'Tag Color'");
    expect(rebrand("'Tag Color'", undefined, 'Kanosena')).toBe("'Tag Color'");
    // Windows paths from the bundler
    expect(rebrand('Tag Color', 'C:\\r\\' + translation.split('/').join('\\'), 'K')).toBe('Tag Colour');
  });

  it('matches upstream wording before swapping the name', () => {
    const file = '/r/apps/frontend/src/components/approved-apps/approved-apps.component.tsx';
    expect(
      rebrand("'Applications you have authorized to access your Postiz account.'", file, 'Kanosena')
    ).toBe("'Applications you have authorised to access your Kanosena account.'");
  });

  describe.each(Object.keys(UK_COPY))('on the real %s', (file: string) => {
    const source = readFileSync(path.join(repoRoot, file), 'utf8');
    const out = load(file);

    it.each(UK_COPY[file] as [string, string][])('replaces %j', (from, to) => {
      // a stale entry after an upstream merge fails here instead of silently doing nothing
      expect(source).toContain(from);
      expect(out).not.toContain(from);
      expect(out).toContain(to.replace(/Postiz/g, 'Kanosena'));
    });

    it('changes nothing else', () => {
      let expected = source;
      for (const [from, to] of UK_COPY[file] as [string, string][]) {
        expected = expected.split(from).join(to);
      }
      expect(out).toBe(rebrand(expected, '/elsewhere.tsx', 'Kanosena'));
    });
  });

  it('leaves the real locale file valid, with the same keys', () => {
    const before = JSON.parse(readFileSync(path.join(repoRoot, translation), 'utf8'));
    const after = JSON.parse(load(translation));
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(after.connect_your_accounts).toBe(
      'Connect your social accounts to start scheduling, publishing, and analysing — all in one place.'
    );
    expect(after.we_have_send_you_an_email_with_a_link_to_reset_your_password).toBe(
      'We have sent you an email with a link to reset your password.'
    );
    expect(after.we_successfully_reset_your_password_you_can_now_login_with_your).toBe(
      'Your password has been changed. You can now log in with your new password.'
    );
    const changed = Object.keys(before).filter((key) => before[key] !== after[key]);
    const named = changed.filter((key) => before[key].includes('Postiz'));
    expect(changed.length - named.length).toBe(UK_COPY[translation].length);
  });

  const locales = readdirSync(path.join(repoRoot, path.dirname(path.dirname(translation))));

  it.each(locales.filter((locale) => locale !== 'en'))('never rewrites the %s locale', (locale) => {
    const file = translation.replace('/en/', `/${locale}/`);
    expect(load(file)).toBe(rebrand(readFileSync(path.join(repoRoot, file), 'utf8'), '/x.json', 'Kanosena'));
  });

  it('keeps the keys the English text is found under in every locale', () => {
    const after = JSON.parse(load(translation));
    expect(after.label_select_organization).toBe('Select organisation');
    expect(after.organization).toBe('Organisation');
    for (const locale of locales) {
      const file = translation.replace('/en/', `/${locale}/`);
      const keys = Object.keys(JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8')));
      expect(Object.keys(JSON.parse(load(file)))).toEqual(keys);
      expect(keys).toContain('label_select_organization');
    }
  });

  // Form labels with no translationKey are looked up under a key derived from
  // the English label (TranslatedLabel in react-shared-libraries), so a new
  // spelling must keep upstream's key or other languages lose the translation.
  const labelKeys = (code: string) =>
    [...code.matchAll(/(?:translationKey="([^"]+)"\s+)?label="([^"]+)"/g)].map(
      ([, key, label]) =>
        key || `label_${label.toLowerCase().replace(/\s+/g, '_').replace(/[^\w]/g, '')}`
    );

  it.each(Object.keys(UK_COPY).filter((file) => file.endsWith('.tsx')))(
    'keeps every form label translation key in %s',
    (file) => {
      const source = readFileSync(path.join(repoRoot, file), 'utf8');
      expect(labelKeys(load(file))).toEqual(labelKeys(source));
    }
  );

  it('respells the Pinterest and Twitch labels under their upstream keys', () => {
    expect(load('apps/frontend/src/components/new-launch/providers/pinterest/pinterest.provider.tsx')).toContain(
      'translationKey="label_select_pin_color" label="Select Pin Colour"'
    );
    expect(load('apps/frontend/src/components/new-launch/providers/twitch/twitch.provider.tsx')).toContain(
      'translationKey="label_announcement_color" label="Announcement Colour"'
    );
  });

  it('tells the bundler every module depends on the table', () => {
    const deps: string[] = [];
    rebrandLoader.call(
      { getOptions: () => ({}), resourcePath: '/r/x.tsx', addDependency: (dep: string) => deps.push(dep) },
      'x'
    );
    expect(deps).toEqual([UK_COPY_PATH]);
    expect(readFileSync(UK_COPY_PATH, 'utf8')).toContain(translation);
  });

  it('accepts a path from the repo root', () => {
    expect(rebrand('Tag Color', translation, 'K')).toBe('Tag Colour');
  });
});
