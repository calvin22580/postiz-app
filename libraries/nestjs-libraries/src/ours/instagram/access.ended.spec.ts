// OURS (2026-12-24): Instagram access that is over asks the owner to reconnect,
// through the real providers and the answers in Meta's documentation.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Integration } from '@prisma/client';
import { InstagramProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.provider';
import { InstagramStandaloneProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.standalone.provider';
import { BadBody, RefreshToken } from '@gitroom/nestjs-libraries/integrations/social.abstract';

vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

const account = { internalId: 'account', profile: 'owner' } as Integration;
const single = { type: 'graph.facebook.com', postType: 'single' as const, containers: ['container'] };
const refusal = (message: string, error_subcode?: number, code = 190) =>
  ({ error: { message, type: 'OAuthException', code, error_subcode, fbtrace_id: 'EJplcsCHuLu' } });
const EXPIRED = 'Error validating access token: Session has expired on Thursday, 24-Dec-26 10:00:00 PST.';

describe.each([['Facebook login', new InstagramProvider()], ['Instagram login', new InstagramStandaloneProvider()]])('%s', (_, provider) => {
  const type = (body: object, status = 400) => provider.handleErrors(JSON.stringify(body), status)?.type;

  it.each([
    ['expired', EXPIRED, 463],
    ['removed by the owner', 'Error validating access token: The user has not authorized application 1.', 458],
    ['password changed', 'Error validating access token', 460],
    ['no longer valid', 'Invalid OAuth access token', 467],
    ['without a subcode', EXPIRED, undefined],
  ])('asks to reconnect: %s', (_name, message, subcode) => {
    expect(type(refusal(message, subcode))).toBe('refresh-token');
    // as an error that was written out as text again
    expect(type({ message: JSON.stringify(refusal(message, subcode)) }, 200)).toBe('refresh-token');
  });

  it('leaves every other answer as it was', () => {
    // to be put right with Facebook first
    for (const subcode of [459, 464, 492]) expect(type(refusal('Error validating access token', subcode))).toBe('bad-body');
    expect(type(refusal('You cannot access the app till you log in to www.instagram.com', undefined))).toBe('disconnect');
    expect(type(refusal('Invalid parameter', 2207003, 100))).toBe('bad-body');
    expect(type({ id: '17890463190', error: { message: 'Other', code: 1901 } })).toBeUndefined();
  });
});

it('stops a post as "sign in again" and asks once', async () => {
  const request = vi.fn(async () => Response.json(refusal(EXPIRED, 463), { status: 400 }));
  vi.stubGlobal('fetch', request);
  const error = await new InstagramProvider().finalizePost('test', single, account).catch((err) => err);
  expect(error).toBeInstanceOf(RefreshToken);
  expect(error).not.toBeInstanceOf(BadBody);
  expect(request).toHaveBeenCalledTimes(1);
});
