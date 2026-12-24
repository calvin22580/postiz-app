// OURS (2026-12-24): which channels count as unfinished. The write itself is in
// unfinished.channel.db.spec.ts. Offline only.
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/erasure/erasure.service', () => ({ ErasureService: class {} }));

import { UnfinishedChannelService } from './unfinished.channel.service';

const providers: Record<string, object> = {
  facebook: { pageRequiredToPost: true },
  'linkedin-page': { pageRequiredToPost: true, isPageId: (id: string) => /^\d+$/.test(id) },
  bluesky: {},
};
const repository = { find: vi.fn(), remove: vi.fn(async () => true) };
const erasure = { sweep: vi.fn() };
const service = new UnfinishedChannelService(
  repository as never, { getSocialIntegration: (id: string) => providers[id] } as never, erasure as never
);
const remove = (channel: object | null) => {
  repository.find.mockResolvedValueOnce(channel && { providerIdentifier: 'facebook', internalId: 'login', rootInternalId: 'login', ...channel });
  return service.remove('org', 'c1');
};

afterEach(() => vi.clearAllMocks());

it('removes a login with no Page chosen, and erases it', async () => {
  expect(await remove({})).toEqual({ removed: true });
  expect(repository.remove).toHaveBeenCalledWith('org', 'c1', expect.objectContaining({ providerIdentifier: 'facebook', internalId: 'login' }));
  expect(erasure.sweep).toHaveBeenCalledWith('org');
  expect(await remove({ providerIdentifier: 'linkedin-page', internalId: 'linkedin-page_x', rootInternalId: 'linkedin-page_x' })).toEqual({ removed: true });
});

it('touches nothing else', async () => {
  for (const channel of [
    null, // deleted, or another business's
    { internalId: 'page' }, // a Page was chosen
    { rootInternalId: null },
    { providerIdentifier: 'bluesky' }, // works without choosing anything
    { providerIdentifier: 'gone' },
    { providerIdentifier: 'linkedin-page', internalId: '123', rootInternalId: '123' }, // already a Page
  ]) expect(await remove(channel)).toEqual({ removed: false });
  expect(repository.remove).not.toHaveBeenCalled();
  expect(erasure.sweep).not.toHaveBeenCalled();
});

it('says so when a Page was chosen in the meantime', async () => {
  repository.remove.mockResolvedValueOnce(false);
  expect(await remove({})).toEqual({ removed: false });
  expect(erasure.sweep).not.toHaveBeenCalled();
});
