// OURS (2026-12-22): the app's own editor and calendar cards send the version
// of the post they loaded. A save or a move made from a stale copy is refused,
// so it can't undo a teammate's newer save (QA R12-001, R12-005, R01-008).
// Callers that send no version (public API, MCP, agent tools, orchestrator)
// keep upstream's last-write-wins behaviour.
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Post } from '@prisma/client';
import type { Post as Edit } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import type { CalendarCardDto } from './dtos/calendar.card.dto';

type Row = Pick<Post, 'id' | 'group' | 'parentPostId' | 'deletedAt' | 'updatedAt'>;
type Card = Pick<Post, 'group' | 'publishDate' | 'state'>;

const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

// `refused`: thrown before any write of the request, so the editor can say
// nothing was saved even for several channels (calendar.save.ts).
export function calendarStale(refused: boolean) {
  return new ConflictException({
    statusCode: 409,
    calendarStale: true,
    ...(refused ? { calendarRefused: true } : {}),
    message: 'Someone changed or withdrew this post after you opened it, so your changes weren’t saved.',
  });
}

// The newest `updatedAt` of the posts the editor loaded for this channel.
export function editorVersion(post: Edit) {
  if (!('calendarVersion' in post) || post.calendarVersion === undefined) return undefined;
  const version = post.calendarVersion;
  if (typeof version !== 'string' || !iso.test(version) || Number.isNaN(Date.parse(version))) {
    throw new BadRequestException('Expected the version of the post the editor opened.');
  }
  return Date.parse(version);
}

// Every save from the editor rotates the post's group, and every write moves
// `updatedAt` on. So the opened group must still hold its main post, every
// submitted post must still be live in it, and none may be newer than the
// version the editor loaded. `rows` is CalendarRepository.existing().
export function checkEditorVersion(post: Edit, rows: Map<string, Row>, refused: boolean) {
  const version = editorVersion(post);
  if (version === undefined) return;
  const group = [...rows.values()].filter(row => row.group === post.group && !row.deletedAt);
  const submitted = post.value.map(part => rows.get(part.id)).filter(Boolean);
  if (!post.group || !group.some(row => !row.parentPostId) ||
      submitted.some(row => row.deletedAt || row.group !== post.group) ||
      [...group, ...submitted].some(row => +row.updatedAt > version)) {
    throw calendarStale(refused);
  }
}

// A calendar card shows the post's group (a new one after every editor save),
// its date and its status. A drop made from an older card is refused.
// CalendarRepository.save then checks the row is unchanged through the write.
export function checkCardVersion(post: Card, card?: CalendarCardDto) {
  if (!card) return;
  if (post.group !== card.group || post.state !== card.state ||
      post.publishDate?.getTime() !== Date.parse(card.publishDate)) {
    throw calendarStale(true);
  }
}
