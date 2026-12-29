// OURS (2026-12-27): the notice and email about a channel that stopped working.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { connectAgain } from './connect.again';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';

const channel = { name: 'Ferry Lane Bakery', providerIdentifier: 'facebook' };
const plain =
  'Your Facebook channel Ferry Lane Bakery needs connecting again. Posts to it may not go out until you do. Connect it again here: https://app.example/launches';

beforeEach(() => vi.stubEnv('FRONTEND_URL', 'https://app.example'));
afterEach(() => vi.unstubAllEnvs());

it('names the channel, what it means and where to go', () => {
  expect(connectAgain(channel)).toEqual({
    subject: 'Connect Facebook again (Ferry Lane Bakery)',
    message: plain,
    email:
      '<p>Your Facebook channel Ferry Lane Bakery needs connecting again. Posts to it may not go out until you do.</p>' +
      '<p>Connect it again here: <a href="https://app.example/launches">https://app.example/launches</a></p>',
  });
});

it.each([
  'Please re-authenticate your Facebook account',
  'Access token has been revoked, please re-authenticate',
  'Threads access token expired',
  'X authentication has expired, please reconnect your account',
  'Unknown Error',
  'invalid_auth',
  'Unexpected end of JSON input',
  'Request failed with status code 400',
  'read ECONNRESET',
  "Cannot read properties of undefined (reading 'name')",
])('leaves out a reason that says nothing more: %s', (reason) => {
  expect(connectAgain(channel, reason).message).toBe(plain);
});

it('keeps a reason the owner can act on', () => {
  const reason = 'Instagram requires you to log in at instagram.com and follow its instructions before posting can resume. After that, please reconnect this channel.';
  expect(connectAgain({ ...channel, providerIdentifier: 'instagram-standalone' }, reason).message).toBe(
    `Your Instagram channel Ferry Lane Bakery needs connecting again. ${reason} Posts to it may not go out until you do. Connect it again here: https://app.example/launches`
  );
  expect(connectAgain(channel, 'Page publishing authorization required, please re-authenticate').message).toContain(
    'needs connecting again. Page publishing authorization required. Posts'
  );
  expect(connectAgain(channel, 'Your login is currently disabled').message).toContain('Your login is currently disabled. Posts');
});

it('keeps a channel’s name out of the email’s HTML', () => {
  expect(connectAgain({ ...channel, name: '<b>Ferry</b> & Co' }).email).toContain('channel &lt;b&gt;Ferry&lt;/b&gt; &amp; Co needs');
});

it('is what the app sends, as a notice and an email', async () => {
  const inAppNotification = vi.fn();
  const sendEmailsToOrg = vi.fn();
  const service = Object.assign(Object.create(IntegrationService.prototype), { _notificationService: { inAppNotification, sendEmailsToOrg } });
  await service.informAboutRefreshError('org', channel, 'Please re-authenticate your Facebook account');
  expect(inAppNotification).toHaveBeenCalledWith('org', 'Connect Facebook again (Ferry Lane Bakery)', plain, false, false, 'info');
  expect(sendEmailsToOrg).toHaveBeenCalledWith('org', 'Connect Facebook again (Ferry Lane Bakery)', connectAgain(channel).email, 'info');
});
