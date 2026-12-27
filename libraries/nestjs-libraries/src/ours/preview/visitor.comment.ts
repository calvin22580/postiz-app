// OURS (2026-12-27): what people without an account may write on a post's
// preview page (/p/<post id>), how much, and who reads it: the business's own
// team, signed in. Everyone else sees only what the team wrote.
import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { parse } from 'tldts';

// A reply is as private as the comment it answers.
export const TEAM_COMMENTS = {
  userId: { not: null },
  OR: [{ parentId: null }, { parent: { userId: { not: null }, deletedAt: null } }],
} satisfies Prisma.CommentsWhereInput;

// One visitor's comments in an hour (public.controller.ts), and everyone's on
// one post in a day.
export const VISITOR_HOURLY_COMMENTS = 10;
export const POST_DAILY_COMMENTS = 50;

export async function checkCommentRoom(db: Pick<Prisma.TransactionClient, 'comments'>, organizationId: string, postIds: string[]) {
  const sent = await db.comments.count({
    where: { organizationId, postId: { in: postIds }, userId: null, createdAt: { gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
  if (sent >= POST_DAILY_COMMENTS) {
    throw new HttpException('Too many comments have been sent. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
  }
}

export const WEB_ADDRESS_MESSAGE =
  'Please leave out web and email addresses. If you didn’t add one, check there’s a space after each full stop.';

// Letters of other alphabets that look like ours.
const LOOKALIKES: Record<string, string> = {
  а: 'a', в: 'b', с: 'c', е: 'e', н: 'h', і: 'i', к: 'k', м: 'm', о: 'o', р: 'p', ѕ: 's', т: 't', у: 'y', х: 'x',
  ο: 'o', α: 'a', ε: 'e', ι: 'i', κ: 'k', ρ: 'p', τ: 't', υ: 'u', ν: 'v',
};
const END = '(?![\\p{L}\\p{N}])';
// The usual endings, for the looser ways to write one, and those that nobody
// starts a sentence with.
const ENDING = `(?:c[o0]m|n[e3]t|[o0]rg|co|uk|i[o0]|info|biz|xyz|ru|cn|de|fr|eu|nl|pl|ly|gg|cc|ai|app|dev|site|shop|store|online|link|club|tv)${END}`;
const NO_WORD = `(?:c[o0]m|[o0]rg|xyz|biz|ru|co\\s*\\.?\\s*uk)${END}`;
const MAIL = '(?:gmail|googlemail|hotmail|yahoo|icloud)';
const MARKS = [
  /\bh(?:tt|xx)ps?\b|:\/\/|\bwww\d?\b/u,
  // 192.0.2.1
  /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?!\.?\d)/u,
  // name (dot) com, name[.]com
  /[([{<]\s*(?:d[o0]t|\.)\s*[)\]}>]/u,
  // name dot com, name d-o-t com, name "dot" com, namedotcom
  new RegExp(`(?<![\\p{L}\\p{N}])d-?[o0]-?t[\\s_"'“”‘’*-]*${ENDING}`, 'u'),
  new RegExp(`d[o0]t(?:c[o0]m|n[e3]t|[o0]rg|c[o0]uk)${END}`, 'u'),
  // name .com, name. com, name . com, name,com, name.c.o.m
  new RegExp(`(?:^|\\s)\\.${ENDING}`, 'u'),
  new RegExp(`(?:^|\\s|[\\p{L}\\p{N}])\\.+\\s*${NO_WORD}`, 'u'),
  new RegExp(`[\\p{L}\\p{N}][,;*_|~]+(?:c[o0]m|[o0]rg|xyz)${END}`, 'u'),
  new RegExp(`\\.(?:c\\.[o0]\\.m|n\\.[e3]\\.t|[o0]\\.r\\.g)${END}`, 'u'),
  // me@gmail, me at gmail
  new RegExp(`(?:@|(?<![\\p{L}\\p{N}])at)\\s*${MAIL}${END}`, 'u'),
];

// Everyday words that are also endings: "from 9.am", "£20.No".
const AFTER_NUMBER = /^(?:am|pm|no|is|it|to|in|so|as|at|be|by|my|us|we|or|an|one|you|now|free|sale|open)$/;
// name.com, name.co.uk/page, me@name.com
const hasDomain = (text: string) =>
  (text.match(/[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu) || []).some((run) => {
    const parts = run.split('.').map((part) => part.replace(/^-+|-+$/g, ''));
    return parts.some((part, i) =>
      i > 0 && !(AFTER_NUMBER.test(part) && parts.slice(0, i).every((before) => /^\d+$/.test(before))) && !!parse(parts.slice(0, i + 1).join('.')).isIcann);
  });

export function hasWebAddress(value: string) {
  const text = value.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').toLowerCase()
    // the other full stops, and dots that stand in for one
    .replace(/[。•·‧∙⋅・]/gu, '.')
    // n a m e . c o m
    .replace(/(?<![^\s])(?:[\p{L}\p{N}.]\s+){2,}[\p{L}\p{N}.](?![^\s])/gu, (letters) => letters.replace(/\s+/g, ''));
  const plain = text.replace(/[^\x00-\x7f]/gu, (letter) => LOOKALIKES[letter] || letter);
  return hasDomain(text) || hasDomain(plain) || MARKS.some((mark) => mark.test(plain));
}

export function refuseWebAddress({ content, displayName }: { content: string; displayName?: string }) {
  // together too, so an address can't be split over the two boxes
  if ([content, displayName || '', `${displayName || ''} ${content}`].some(hasWebAddress)) {
    throw new BadRequestException(WEB_ADDRESS_MESSAGE);
  }
}
