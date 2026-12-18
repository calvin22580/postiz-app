// OURS (2026-12-15): a blocked font import rejects the whole sign-in stylesheet.
const wallet = '/node_modules/@solana/wallet-adapter-react-ui/styles.css';
const font = "url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&display=swap')";

/** @type {import('postcss').PluginCreator<void>} */
module.exports = () => ({
  postcssPlugin: 'ours-wallet-styles',
  Once(root) {
    if (!root.source?.input.file?.replaceAll('\\', '/').endsWith(wallet)) return;
    root.each((node) => {
      if (node.type === 'atrule' && node.name === 'import' && node.params === font) {
        node.remove();
      }
    });
  },
});
module.exports.postcss = true;
