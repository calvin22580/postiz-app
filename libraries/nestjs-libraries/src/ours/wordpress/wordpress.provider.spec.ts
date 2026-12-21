import { describe, expect, it } from 'vitest';
import { OursWordpressProvider } from '@gitroom/nestjs-libraries/ours/wordpress/wordpress.provider';
import { WordpressProvider } from '@gitroom/nestjs-libraries/integrations/social/wordpress.provider';
import {
  IntegrationManager,
  socialIntegrationList,
} from '@gitroom/nestjs-libraries/integrations/integration.manager';

describe('WordPress provider (application password connect form)', () => {
  const provider = new OursWordpressProvider();

  it('replaces upstream wordpress in the provider list', () => {
    const list = socialIntegrationList.filter(
      (p) => p.identifier === 'wordpress'
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toBeInstanceOf(OursWordpressProvider);
    expect(list[0]).toBeInstanceOf(WordpressProvider);
  });

  it('keeps the post type, category and tag pickers callable', () => {
    const manager = new IntegrationManager();
    for (const name of ['postTypes', 'categoriesList', 'tagsList']) {
      expect(manager.isDashboardCallable(provider, name)).toBe(true);
    }
  });

  it('keeps upstream keys, types and checks', async () => {
    const ours = await provider.customFields();
    const upstream = await new WordpressProvider().customFields();
    expect(ours.map(({ label, hint, ...field }) => field)).toEqual(
      upstream.map(({ label, hint, ...field }) => field)
    );
  });

  it('asks for an application password, with a hint on every field', async () => {
    const fields = await provider.customFields();
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
    expect(byKey.password.label).toBe('Application password');
    expect(byKey.password.type).toBe('password');
    expect(byKey.password.hint).toContain('Application Passwords');
    expect(fields.every((f) => !!f.hint)).toBe(true);
    expect(provider.toolTip).toContain('not the password you sign in with');
  });
});
