// OURS (2026-12-27): what an owner is told when a channel stops working, in
// the app and by email. Upstream said "Could not refresh your facebook
// channel" and to "go back to the system"; this names the channel, says what
// it means for their posts, and links to where it is put right. "May not":
// a sign-in can be renewed by itself before the next post.
import { escapeHtml } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { platformName, sentence } from '@gitroom/nestjs-libraries/ours/publishing/send.outcome';

// A reason that says no more than "connect again" (tokens), or is meant for
// programmers: a one-word code, or a fault in the request.
const TELLS_NOTHING = /token|authenticat|unknown error|undefined|null|not a function|fetch failed|JSON|status code|ECONN[RA]|ETIMEDOUT|^\S*$/i;
const usefulPart = (reason: string) => {
  const said = reason.replace(/[,.]?\s*please re-?authenticate.*$/i, '');
  return TELLS_NOTHING.test(said) ? '' : ` ${sentence(said.charAt(0).toUpperCase() + said.slice(1))}`;
};

export const connectAgain = (channel: { name: string; providerIdentifier: string }, reason = '') => {
  const platform = platformName(channel.providerIdentifier);
  const text = `Your ${platform} channel ${channel.name} needs connecting again.${usefulPart(reason)} Posts to it may not go out until you do.`;
  const calendar = `${process.env.FRONTEND_URL}/launches`;
  return {
    subject: `Connect ${platform} again (${channel.name})`,
    message: `${text} Connect it again here: ${calendar}`,
    email: `<p>${escapeHtml(text)}</p><p>Connect it again here: <a href="${calendar}">${calendar}</a></p>`,
  };
};
