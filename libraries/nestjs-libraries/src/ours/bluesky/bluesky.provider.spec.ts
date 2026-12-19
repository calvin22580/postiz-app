import { describe, expect, it } from 'vitest';
import { OursBlueskyProvider } from '@gitroom/nestjs-libraries/ours/bluesky/bluesky.provider';
import { BlueskyProvider } from '@gitroom/nestjs-libraries/integrations/social/bluesky.provider';
import { socialIntegrationList } from '@gitroom/nestjs-libraries/integrations/integration.manager';

describe('Bluesky provider (app password connect form)', () => {
  it('replaces upstream bluesky in the provider list', () => {
    const list = socialIntegrationList.filter((p) => p.identifier === 'bluesky');
    expect(list).toHaveLength(1);
    expect(list[0]).toBeInstanceOf(OursBlueskyProvider);
    expect(list[0]).toBeInstanceOf(BlueskyProvider);
  });

  it('keeps upstream keys, types, defaults and checks', async () => {
    const ours = await new OursBlueskyProvider().customFields();
    const upstream = await new BlueskyProvider().customFields();
    type Field = {
      key: string;
      type: string;
      validation: string;
      defaultValue?: string;
    };
    const shape = (fields: Field[]) =>
      fields.map(({ key, type, validation, defaultValue }) => ({
        key,
        type,
        validation,
        defaultValue,
      }));
    expect(shape(ours)).toEqual(shape(upstream));
  });

  it('asks for an app password, with a hint on every field', async () => {
    const fields = await new OursBlueskyProvider().customFields();
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
    expect(byKey.password.label).toBe('App password');
    expect(byKey.password.type).toBe('password');
    expect(byKey.password.hint).toContain('App passwords');
    expect(byKey.identifier.label).toBe('Bluesky handle');
    expect(byKey.service.label).toBe('Bluesky server');
    expect(byKey.service.defaultValue).toBe('https://bsky.social');
    expect(fields.every((f) => !!f.hint)).toBe(true);
  });

  it('tells the owner not to use their main password', () => {
    const provider = new OursBlueskyProvider();
    expect(provider.toolTip).toContain('app password');
    expect(provider.toolTip).toContain('not your main password');
    expect(provider.toolTip).not.toContain('two-factor');
  });
});
