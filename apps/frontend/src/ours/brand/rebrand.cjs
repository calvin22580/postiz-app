// OURS: build-time rebrand of upstream's customer-facing text.
//
// Upstream hard-codes its product name in ~45 frontend files and 16 locale
// files. Editing each one would conflict on every upstream merge, so instead
// this loader swaps the name while the frontend is compiled. Upstream source
// stays untouched on disk. Wired up by ours/next/with-ours.mjs.
//
// Only the capitalised product name is replaced, as a whole word. Lower-case
// "postiz" (package names, domains, CLI commands, imports) is left alone.
//
// It also corrects upstream's customer-facing English for UK owners (US
// spellings, typos, an unfinished sentence), from the table in uk.copy.json:
// for each upstream file (path from the repo root), exact text and its
// replacement. Plain text only, never a pattern, and only in the file named,
// so keys, identifiers and code elsewhere are never touched. Upstream's own
// wording (with its product name) is matched, before the name swap below.

const fs = require('node:fs');
const path = require('node:path');

const NAME_PATTERN = /(?<![@/.\w-])Postiz(?![\w-])/g;

// Files whose text must never be rebranded:
// - testimonials are quotes from real people about upstream; renaming them
//   would invent testimonials for us (FORK_RULES: never invent facts).
const EXCLUDE = [/[\\/]helpers[\\/]testomonials\.tsx$/];

const isExcluded = (file) => EXCLUDE.some((re) => re.test(file || ''));

// Read from disk, not require(), and re-read when it changes, so an edit to the
// table reaches a running dev server as well as a fresh build.
const UK_COPY_PATH = path.join(__dirname, 'uk.copy.json');
let ukCopy = { mtimeMs: -1, table: {} };
const ukCopyTable = () => {
  const { mtimeMs } = fs.statSync(UK_COPY_PATH);
  if (mtimeMs !== ukCopy.mtimeMs) {
    ukCopy = { mtimeMs, table: JSON.parse(fs.readFileSync(UK_COPY_PATH, 'utf8')) };
  }
  return ukCopy.table;
};

const copyFixesFor = (file) => {
  const normalised = String(file || '').replace(/\\/g, '/');
  return Object.entries(ukCopyTable())
    .filter(([target]) => normalised === target || normalised.endsWith('/' + target))
    .flatMap(([, pairs]) => pairs);
};

// Upstream links that would send customers to upstream's own legal pages.
const LINK_DEFAULTS = {
  'https://postiz.com/terms': '/terms.html',
  'https://postiz.com/privacy': '/privacy.html',
};

const rebrand = (source, file, name, links = {}) => {
  if (isExcluded(file)) {
    return source;
  }
  let out = source;
  for (const [from, to] of copyFixesFor(file)) {
    if (out.indexOf(from) !== -1) {
      out = out.split(from).join(to);
    }
  }
  for (const [from, fallback] of Object.entries(LINK_DEFAULTS)) {
    if (out.indexOf(from) !== -1) {
      out = out.split(from).join(links[from] || fallback);
    }
  }
  if (name && out.indexOf('Postiz') !== -1) {
    out = out.replace(NAME_PATTERN, name);
  }
  return out;
};

module.exports = function rebrandLoader(source) {
  const options = (this.getOptions && this.getOptions()) || {};
  // Every module's output depends on the table, so the bundler's cache must
  // be invalidated when it changes (webpack and Turbopack both support this).
  if (this.addDependency) {
    this.addDependency(UK_COPY_PATH);
  }
  return rebrand(source, this.resourcePath, options.name, options.links);
};

module.exports.rebrand = rebrand;
module.exports.NAME_PATTERN = NAME_PATTERN;
module.exports.UK_COPY = ukCopyTable();
module.exports.UK_COPY_PATH = UK_COPY_PATH;
