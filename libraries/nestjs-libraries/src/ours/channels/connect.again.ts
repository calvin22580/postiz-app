// OURS (2026-12-27): what an owner is told when a channel stops working, in
// the app and by email. Upstream said "Could not refresh your facebook
// channel" and to "go back to the system"; this names the channel, says what
// it means for their posts, and links to where it is put right.
import { platformName, sentence } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

// A platform's reason that only says to connect again, in words about tokens.
const TELLS_NOTHING = /authenticat|token|unknown error/i;

export const connectAgain = (channel: { name: string; providerIdentifier: string }, reason = '') => {
  const platform = platformName(channel.providerIdentifier);
  // the message is also the email's HTML
  const name = channel.name.replace(/[<>]/g, '');
  const why = reason && !TELLS_NOTHING.test(reason) ? ` ${sentence(reason)}` : '';
  return {
    subject: `Connect ${platform} again (${name})`,
    message: `Your ${platform} channel ${name} needs connecting again.${why} Posts to it won’t go out until you do. Connect it again here: ${process.env.FRONTEND_URL}/launches`,
  };
};
