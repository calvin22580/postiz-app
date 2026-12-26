// OURS (2026-12-25): how customers reach a person. The chat can be overridden
// with an environment variable, like the brand. Without one, only email shows.
// The email address and the privacy policy's live chat wording are in
// ours/legal/legal.ts. See ours/README.md ("Customer support").
import defaults from './support.defaults.json';

// The Website ID that Crisp gives a workspace. It is public, not a secret.
// Anything else counts as not set, so a typing mistake can't open a broken chat.
export const chatId = (value = '') =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value) ? value : '';

export const support = {
  chat: chatId(process.env.NEXT_PUBLIC_SUPPORT_CHAT || defaults.chat),
  // One person answers, so this must stay a promise one person can keep.
  // When kanosena.com or the chat's own messages give a time, it is this one.
  reply: 'A real person reads every message and replies within one working day.',
};

// Crisp's own page for the chat, shown in a frame. Its script never runs in
// our pages, so it can't read what the customer has on screen.
export const chatLink = (id: string) =>
  `https://go.crisp.chat/chat/embed/?website_id=${id}`;
