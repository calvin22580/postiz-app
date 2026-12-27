// OURS (2026-12-27): what an owner is told when a channel stops working, in
// the app and by email. Upstream said "Could not refresh your facebook
// channel" and to "go back to the system"; this names the channel, says what
// it means for their posts, and links to where it is put right.
import { escapeHtml } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { platformName, sentence } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

// A platform's reason that only says to connect again, in words about tokens.
const TELLS_NOTHING = /authenticat|token|unknown error/i;

export const connectAgain = (channel: { name: string; providerIdentifier: string }, reason = '') => {
  const platform = platformName(channel.providerIdentifier);
  const why = reason && !TELLS_NOTHING.test(reason) ? ` ${sentence(reason)}` : '';
  const text = `Your ${platform} channel ${channel.name} needs connecting again.${why} Posts to it won’t go out until you do.`;
  const calendar = `${process.env.FRONTEND_URL}/launches`;
  return {
    subject: `Connect ${platform} again (${channel.name})`,
    message: `${text} Connect it again here: ${calendar}`,
    email: `<p>${escapeHtml(text)}</p><p>Connect it again here: <a href="${calendar}">${calendar}</a></p>`,
  };
};
