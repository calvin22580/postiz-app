// OURS (2026-12-15): a blocked Google Fonts import rejects the whole sign-in
// stylesheet. Keep the adapter's rules intact and the form's self-hosted fonts.
module.exports = function walletStyles(css) {
  return css.replace(
    "@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&display=swap');",
    ''
  );
};
