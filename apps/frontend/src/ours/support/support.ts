// OURS (2026-12-25): how customers reach a person. The number can be overridden
// with an environment variable, like the brand. Without one, only email shows.
// The email address and the privacy policy's WhatsApp wording are in
// ours/legal/legal.ts. See ours/README.md ("Customer support").
import defaults from './support.defaults.json';

// Digits only, with the country code and no leading zero, as WhatsApp's own
// links want it. Anything else counts as not set, so a typing mistake can't
// send customers to a stranger.
export const whatsappNumber = (value = '') =>
  /^[1-9]\d{9,14}$/.test(value) ? value : '';

export const support = {
  whatsapp: whatsappNumber(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || defaults.whatsapp
  ),
  // One person answers, so this must stay a promise one person can keep.
  // When kanosena.com or WhatsApp's own messages give a time, it is this one.
  reply: 'A real person reads every message and replies within one working day.',
};

export const whatsappLink = (number: string, text: string) =>
  `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
