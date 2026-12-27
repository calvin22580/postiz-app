// OURS (2026-12-27): settings and rules of the link page, one public page a
// business puts in its social media bio. Everything on it is what the owner
// typed or chose; nothing is written or guessed for them.
// The browser reads this file too, so nothing here may need the server.

export const linkPageOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_LINK_PAGE === 'true';

// Where the pages live, without a slash at the end.
export const linkPageBase = (env: NodeJS.ProcessEnv = process.env) => `${(env.FRONTEND_URL || '').replace(/\/+$/, '')}/l`;

export const NAME_MIN = 3;
export const NAME_MAX = 40;
export const TITLE_MAX = 60;
export const INTRO_MAX = 160;
export const LINKS_MAX = 10;
export const LABEL_MAX = 40;
export const URL_MAX = 1000;
export const POSTS_SHOWN = 6;

// Channels whose posts anyone can open. Left out are those whose posts can be
// private, unlisted or inside a closed group, such as TikTok and YouTube, and
// LinkedIn, which doesn't allow a feed of its posts on a website ("No Social
// Feeds", its Marketing API restricted uses). Owners can add a button instead.
export const PUBLIC_CHANNELS = [
  'facebook',
  'instagram',
  'instagram-standalone',
  'threads',
  'bluesky',
  'x',
];

// small letters, numbers and single dashes
export const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Names that would look like a page of ours.
const OURS = /kanosena|steady-?lamp|^(admin|api|app|account|billing|help|login|official|password|payments?|security|signin|sign-in|support|verify)$/;

export const isReservedName = (name: string) => OURS.test(name);

// "Fernlea Plumbing & Heating" as the end of an address
export const nameFrom = (business: string) =>
  business
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, NAME_MAX)
    .replace(/^-+|-+$/g, '');

// A number people can tap: what was typed, without spaces and brackets.
// "+44 (0)1632 960123" and "+44 01632 960123" are dialled without the 0.
export const dialled = (phone: string) =>
  phone.replace(/\(0\)/g, '').replace(/[^\d+]/g, '').replace(/^\+440/, '+44');

export const isPhone = (phone: string) => /^[+\d(][\d\s().-]*$/.test(phone) && /^\+?\d{6,15}$/.test(dialled(phone));

// WhatsApp opens a chat only by the full number with its country code.
export const isWhatsApp = (phone: string) => isPhone(phone) && /^\+[1-9]\d{7,14}$/.test(dialled(phone));

export interface PageLink {
  label: string;
  url: string;
}

// Without the post's id, which would open its preview and the team's comments.
export interface PagePost {
  image: string;
  url: string;
  text: string;
}

// What a visitor gets. Nothing else about the business leaves the server.
export interface PublicLinkPage {
  name: string;
  title: string;
  intro: string;
  phone: string;
  whatsapp: string;
  email: string;
  links: PageLink[];
  posts: PagePost[];
  colour: string;
  // changes with the logo; null when there is none
  logo: string | null;
}
