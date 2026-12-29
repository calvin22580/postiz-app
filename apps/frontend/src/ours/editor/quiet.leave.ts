// OURS (2026-12-27): closing the editor always asked "Are you sure you want to
// close this modal? (all data will be lost)", also after only looking at a post
// that has gone out. An open editor can say here that it holds nothing to lose;
// upstream's two questions (its own close button, and the modal's for Escape
// and Back) are asked only when it doesn't.
const EDITOR = 'add-edit-modal';
let untouched: (() => Promise<boolean>) | undefined;

// returns how to take it back, for when that editor closes
export const quietLeave = (check: () => Promise<boolean>) => {
  untouched = check;
  return () => {
    if (untouched === check) untouched = undefined;
  };
};

export const nothingToLose = async (modal = EDITOR) =>
  modal === EDITOR && !!untouched && (await untouched().catch(() => false));
