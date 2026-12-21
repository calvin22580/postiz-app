// OURS: the channel limit guard on the page picker's save, where upstream's
// multiAdd turns several picked pages into several channels at once.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { HttpException } from '@nestjs/common';

const redis = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));

import { ChannelLimitGuard } from './channel.limit.guard';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';


const makeGuard = () => {
  const planService = { assertCanAddChannel: vi.fn().mockResolvedValue(undefined) };
  const reflector = { get: vi.fn().mockReturnValue([]) };
  const guard = new ChannelLimitGuard(reflector as any, planService as any, {} as any);
  return { guard, planService };
};

const context = (request: any) =>
  ({
    getType: () => 'http',
    getHandler: () => () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  }) as any;

describe('ChannelLimitGuard page picker save', () => {
  beforeEach(() => redis.get.mockReset());

  it('counts every page after the first as a new channel', async () => {
    const { guard, planService } = makeGuard();
    const request = {
      method: 'POST',
      path: '/integrations/provider/int-1/connect',
      org: { id: 'org-1' },
      // a duplicate counts once, like upstream's save
      body: { pages: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'b' }] },
    };
    await expect(guard.canActivate(context(request))).resolves.toBe(true);
    expect(planService.assertCanAddChannel).toHaveBeenCalledWith('org-1', undefined, 2);
  });

  it('leaves a single page to the check made when the connection started', async () => {
    const { guard, planService } = makeGuard();
    for (const body of [{ pages: [{ id: 'a' }] }, { id: 'a' }]) {
      await guard.canActivate(
        context({ method: 'POST', path: '/integrations/provider/int-1/connect', org: { id: 'org-1' }, body })
      );
    }
    expect(planService.assertCanAddChannel).not.toHaveBeenCalled();
  });

  it('finds the organisation of a connection link save by its state', async () => {
    const { guard, planService } = makeGuard();
    redis.get.mockResolvedValue('org-2');
    await guard.canActivate(
      context({
        method: 'POST',
        path: '/integrations/public/provider/int-1/connect',
        body: { state: 'st-1', pages: [{ id: 'a' }, { id: 'b' }] },
      })
    );
    expect(redis.get).toHaveBeenCalledWith('organization:st-1');
    expect(planService.assertCanAddChannel).toHaveBeenCalledWith('org-2', undefined, 1);
  });

  it('passes the plan refusal on to the app', async () => {
    const { guard, planService } = makeGuard();
    planService.assertCanAddChannel.mockRejectedValue(new HttpException({ planLimit: 'channels' }, 403));
    await expect(
      guard.canActivate(
        context({
          method: 'POST',
          path: '/integrations/provider/int-1/connect',
          org: { id: 'org-1' },
          body: { pages: [{ id: 'a' }, { id: 'b' }] },
        })
      )
    ).rejects.toBeInstanceOf(HttpException);
  });

  // Express routes ignore letter case and a trailing slash, and so does the guard.
  it('checks the page save and the connection link whatever the URL casing', async () => {
    for (const path of ['/integrations/PROVIDER/int-1/Connect', '/integrations/provider/int-1/connect/', '/integrations/PUBLIC/PROVIDER/int-1/Connect/']) {
      const { guard, planService } = makeGuard();
      await guard.canActivate(
        context({ method: 'POST', path, org: { id: 'org-1' }, body: { pages: [{ id: 'a' }, { id: 'b' }] } })
      );
      expect(planService.assertCanAddChannel, path).toHaveBeenCalledWith('org-1', undefined, 1);
    }
    for (const path of ['/integrations/public/CONNECT/tok-1', '/integrations/public/connect/tok-1/']) {
      const planService = { assertCanAddChannel: vi.fn().mockResolvedValue(undefined) };
      const integrations = { getConnectLinkOrganization: vi.fn().mockResolvedValue('org-3') };
      const guard = new ChannelLimitGuard({ get: vi.fn().mockReturnValue([]) } as any, planService as any, integrations as any);
      await guard.canActivate(context({ method: 'POST', path, body: {} }));
      expect(integrations.getConnectLinkOrganization, path).toHaveBeenCalledWith('tok-1');
      expect(planService.assertCanAddChannel, path).toHaveBeenCalledWith('org-3');
    }
  });

  // Finishing a connection is checked when it starts, whatever the URL casing.
  it('lets the connection finish whatever the URL casing', async () => {
    const planService = { assertCanAddChannel: vi.fn().mockResolvedValue(undefined) };
    const reflector = { get: vi.fn().mockReturnValue([[AuthorizationActions.Create, Sections.CHANNEL]]) };
    const guard = new ChannelLimitGuard(reflector as any, planService as any, {} as any);
    for (const path of ['/INTEGRATIONS/SOCIAL-CONNECT/x', '/integrations/Social-Connect/x', '/Integrations/PROVIDER/x']) {
      await expect(guard.canActivate(context({ method: 'GET', path, org: { id: 'org-1' } })), path).resolves.toBe(true);
    }
    expect(planService.assertCanAddChannel).not.toHaveBeenCalled();
    await guard.canActivate(context({ method: 'GET', path: '/integrations/social/x', org: { id: 'org-1' } }));
    expect(planService.assertCanAddChannel).toHaveBeenCalledWith('org-1', undefined);
  });
});
