// OURS (2026-12-22): a time picked in the hour the clocks going back repeat
// keeps the offset the post already had (QA R10-004).
//
// Upstream's date picker rebuilds the post's date from the wall clock it
// shows (the day, then the hour and minutes) in the user's time zone. On
// 31/10/2027 in London 01:00 to 01:59 happens twice, first in BST and then in
// GMT, and a wall clock is read like `new Date(y, m, d, ...)`: the earlier,
// BST one. So a post at 01:35 GMT whose minutes were changed to 40 was saved
// at 01:40 BST, an hour early. Here, when the new wall clock is one of two
// instants, the one with the post's own offset is taken; any other time (and
// a repeated time the post's offset doesn't match) is read as before.
import type { Dayjs } from 'dayjs';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';

const MINUTE = 60000;
const WALL = 'YYYY-MM-DD HH:mm:ss';

export const keepOffset = (previous: Dayjs, wall: string) => {
  const date = newDayjs(wall);
  const shift = previous.utcOffset() - date.utcOffset();
  if (!shift || !date.isValid()) {
    return date;
  }
  // the same wall clock at the previous offset, if that instant shows it
  const other = newDayjs(date.valueOf() - shift * MINUTE);
  return other.format(WALL) === date.format(WALL) ? other : date;
};
