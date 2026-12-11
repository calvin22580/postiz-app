import { describe, expect, it } from 'vitest';
import {
  appUserAgent,
  brandName,
  rebrandText,
} from '@gitroom/nestjs-libraries/ours/brand/brand';

describe('backend rebrand', () => {
  it('uses the env brand name, with a default', () => {
    expect(brandName({})).toBe('Kanosena');
    expect(brandName({ NEXT_PUBLIC_BRAND_NAME: 'Acme' })).toBe('Acme');
  });

  it('replaces the product name but not URLs or package names', () => {
    const env = { NEXT_PUBLIC_BRAND_NAME: 'Acme' };
    expect(rebrandText('[Postiz] Your latest notifications', env)).toBe(
      '[Acme] Your latest notifications'
    );
    expect(rebrandText('see https://postiz.com and @postiz/cli', env)).toBe(
      'see https://postiz.com and @postiz/cli'
    );
    expect(rebrandText('PostizApi', env)).toBe('PostizApi');
  });

  it('introduces our server by our name, never Postiz', () => {
    expect(appUserAgent({})).toBe(
      'Kanosena/1.0 (+https://github.com/calvin22580/postiz-app)'
    );
    expect(
      appUserAgent({
        NEXT_PUBLIC_BRAND_NAME: 'Acme Social',
        NEXT_PUBLIC_SOURCE_CODE_URL: 'https://example.com/source',
      })
    ).toBe('AcmeSocial/1.0 (+https://example.com/source)');
    expect(appUserAgent({})).not.toContain('Postiz');
    // a name with no plain letters or digits still gives a valid product name
    expect(appUserAgent({ NEXT_PUBLIC_BRAND_NAME: 'Ünë' })).toBe(
      'n/1.0 (+https://github.com/calvin22580/postiz-app)'
    );
    expect(appUserAgent({ NEXT_PUBLIC_BRAND_NAME: 'ÜÉ' })).toBe(
      'Kanosena/1.0 (+https://github.com/calvin22580/postiz-app)'
    );
  });
});
