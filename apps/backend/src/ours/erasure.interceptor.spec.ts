// OURS: our erasure starts straight after each upstream route that deletes an
// account or a channel succeeds, and only then (19/12/2026: upstream's
// admin-sent deletion link closes an account too).
import { describe, expect, it, vi } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { ErasureInterceptor } from './erasure.interceptor';
import { ErasureService } from '@gitroom/nestjs-libraries/ours/erasure/erasure.service';

const run = async (method: string, path: string, fails = false) => {
  const sweep = vi.fn();
  const interceptor = new ErasureInterceptor({ sweep } as unknown as ErasureService);
  const request = { method, path, org: { id: 'org-1' } };
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const handler = { handle: () => (fails ? throwError(() => new Error('refused')) : of({})) };
  await lastValueFrom(interceptor.intercept(context, handler)).catch(() => undefined);
  return sweep;
};

describe('erasure after deletion routes', () => {
  it('sweeps every organisation once the account is deleted from Settings or from a deletion link', async () => {
    for (const path of ['/user/delete-account', '/user/delete-account-link', '/api/user/delete-account-link/']) {
      const sweep = await run('POST', path);
      expect(sweep).toHaveBeenCalledWith(undefined);
    }
  });

  it('sweeps the signed-in organisation after a channel is disconnected', async () => {
    expect(await run('DELETE', '/integrations')).toHaveBeenCalledWith('org-1');
    expect(await run('DELETE', '/public/v1/integrations/abc')).toHaveBeenCalledWith('org-1');
  });

  it('does not sweep for a link check, another method, or a refused deletion', async () => {
    expect(await run('POST', '/user/delete-account-link/check')).not.toHaveBeenCalled();
    expect(await run('POST', '/user/delete-account-links')).not.toHaveBeenCalled();
    expect(await run('GET', '/user/delete-account-link')).not.toHaveBeenCalled();
    expect(await run('POST', '/user/delete-account-link', true)).not.toHaveBeenCalled();
  });

  it('sweeps whatever the URL casing, as Express routes it', async () => {
    expect(await run('POST', '/User/Delete-Account')).toHaveBeenCalledWith(undefined);
    expect(await run('DELETE', '/INTEGRATIONS')).toHaveBeenCalledWith('org-1');
    expect(await run('DELETE', '/Public/V1/Integrations/abc/')).toHaveBeenCalledWith('org-1');
  });
});
