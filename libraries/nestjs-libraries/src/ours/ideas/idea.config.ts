// OURS (2026-12-27): ideas and saved words. The switch, the limits and the one
// rule for hashtags, shared by the server and the screens.
export const ideasOn = () => process.env.OURS_IDEAS === 'true';

// as long as the longest caption most channels take
export const WORDS_MAX = 5000;
export const NAME_MAX = 60;
export const IDEA_MEDIA_MAX = 10;
// enough for years of jotting, and small enough to list in one go
export const MAX_IDEAS = 300;
export const MAX_SAVED_WORDS = 200;

// Hashtags as every channel takes them, from however they were typed:
// "roofing, #Ely slate-repairs" is "#roofing #Ely #slaterepairs". Anything a
// hashtag can't hold is left out, and one typed twice is kept once.
export const readHashtags = (text: string) => {
  const seen = new Map<string, string>();
  for (const word of text.normalize('NFC').split(/[\s,;#]+/)) {
    const tag = word.replace(/[^\p{L}\p{M}\p{N}_]/gu, '');
    // a number alone isn't a hashtag anywhere
    if (!/[^\p{N}_]/u.test(tag)) continue;
    const key = tag.toLowerCase();
    if (!seen.has(key)) seen.set(key, `#${tag}`);
  }
  return [...seen.values()];
};
