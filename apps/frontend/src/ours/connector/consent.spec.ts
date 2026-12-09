// OURS: the consent screen names the place upstream really sends the owner
// back to, whatever the link says.
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@gitroom/frontend/components/new-layout/logo', () => ({ Logo: () => null }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => fetch }));

import { returnAddress, returnPlace } from '@gitroom/frontend/ours/connector/consent.page';

describe('consent screen return address', () => {
  it('uses the checked address of an app that registered itself', () => {
    expect(returnPlace(returnAddress('pcd_abc', 'https://claude.ai/api/mcp/auth_callback', null))).toEqual({
      host: 'claude.ai',
      loopback: false,
    });
  });

  it('uses the address saved on any other app, not the one in the link', () => {
    const back = returnPlace(
      returnAddress('pca_abc', 'https://claude.ai/api/mcp/auth_callback', 'https://evil.example/callback')
    );
    expect(back.host).toBe('evil.example');
  });

  it('says when it goes back to an app on this computer', () => {
    expect(returnPlace(returnAddress('pcd_abc', 'http://127.0.0.1:33418/callback', null))).toEqual({
      host: 'an app on this computer',
      loopback: true,
    });
  });

  it('names nothing when there is no address', () => {
    expect(returnPlace(returnAddress('pca_abc', 'https://claude.ai/x', null)).host).toBe('');
  });
});
