import { describe, expect, it } from 'vitest';
import { OursDevToProvider } from '@gitroom/nestjs-libraries/ours/devto/dev.to.provider';
import { DevToProvider } from '@gitroom/nestjs-libraries/integrations/social/dev.to.provider';
import {
  IntegrationManager,
  socialIntegrationList,
} from '@gitroom/nestjs-libraries/integrations/integration.manager';

describe('DEV provider (connect form says where to get the key)', () => {
  const provider = new OursDevToProvider();

  it('replaces upstream devto in the provider list', () => {
    const list = socialIntegrationList.filter((p) => p.identifier === 'devto');
    expect(list).toHaveLength(1);
    expect(list[0]).toBeInstanceOf(OursDevToProvider);
    expect(list[0]).toBeInstanceOf(DevToProvider);
  });

  it('keeps the tag picker callable', () => {
    expect(new IntegrationManager().isDashboardCallable(provider, 'tags')).toBe(
      true
    );
  });

  it('adds only a hint to upstream field', async () => {
    const [ours, ...rest] = await provider.customFields();
    const [upstream] = await new DevToProvider().customFields();
    const { hint, ...field } = ours;
    expect(rest).toHaveLength(0);
    expect(field).toEqual(upstream);
    expect(hint).toContain('DEV Community API Keys');
  });
});
