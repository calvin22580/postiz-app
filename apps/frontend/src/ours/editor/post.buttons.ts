// OURS (2026-12-27): the editor's Schedule and Post Now act only when they are
// meant to, and a post that can't go out yet opens where it can be put right.
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';

// The second half of a double-click. The media library's "Add selected media"
// sits over Schedule: the first click closed the library and the second one
// queued an unfinished post. The browser counts clicks made at one place in
// quick succession (detail); a key press counts 0 and a click of its own 1.
export const secondClick = (event?: { detail: number }) => !!event && event.detail > 1;

// A channel without words of its own follows the shared post. Its tab is locked
// and the way in ("Edit content") gives it a copy, so a photo added there would
// reach that channel alone. Shows the shared post instead, where one photo
// serves them all. False when the channel has its own words, for its own tab.
export const showSharedPost = (id: string) => {
  const { internal, setCurrent, setHide } = useLaunchStore.getState();
  if (internal.some((p) => p.integration.id === id)) return false;
  setCurrent('global');
  setHide(true); // draws the editor again, as a channel's own tab does
  return true;
};
