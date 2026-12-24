// OURS (2026-12-24): the question upstream's modals ask before closing one
// that can lose work (askClose: the post and set editors, onboarding and
// others, on Escape or the close button). Upstream asked "Are you sure? Are
// you sure you want to close this modal?" with Yes and No (QA R24-008). Say
// what closing does instead, as the editor's own close button does
// (ours/editor/leave.guard.ts). The fields of upstream's useDecisionModal().open.
type Translate = (key: string, fallback: string) => string;
export const closeWindowQuestion = (t: Translate) => ({
  title: t('ours_close_window_title', 'Close without saving?'),
  description: t(
    'ours_close_window_description',
    'Anything you haven’t saved here will be discarded.'
  ),
  approveLabel: t('ours_close_window_discard', 'Discard changes'),
  cancelLabel: t('ours_close_window_keep', 'Keep editing'),
});
