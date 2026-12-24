// OURS (2026-12-24): upstream's sign-out question asked "Are you sure you
// want to logout?" with "Yes logout" and "No, cancel!" (QA R24-010). Use the
// verb of Sign In, and a neutral way to stay. The arguments of upstream's
// deleteDialog: message, confirm, title, cancel.
type Translate = (key: string, fallback: string) => string;
export const signOutQuestion = (t: Translate): [string, string, string, string] => [
  t('ours_sign_out_description', 'You can sign in again at any time.'),
  t('ours_sign_out_confirm', 'Sign out'),
  t('ours_sign_out_title', 'Sign out?'),
  t('ours_sign_out_keep', 'Stay signed in'),
];

// the link in Settings, followed by the product's name
export const signOutOf = (t: Translate) => t('ours_sign_out_of', 'Sign out of');
