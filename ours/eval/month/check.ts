// OURS: the month's own checks as one small program. run.sh bundles it, and
// the Managed Agents version runs it inside its sandbox, next to rules.json
// (the facts, channels and first day): node check.cjs month.json
// It also puts the drawings on one page, because an agent that never sees its
// drawings gets about half of them wrong.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { artShapes, monthProblems, readMonth, undrawn } from '@gitroom/nestjs-libraries/ours/month/month.check';
import { ART_SIZE } from '@gitroom/nestjs-libraries/ours/month/month.plan';

const rules = JSON.parse(readFileSync(path.join(__dirname, 'rules.json'), 'utf8'));
let raw: unknown;
try {
  raw = JSON.parse(readFileSync(process.argv[2], 'utf8'));
} catch (e) {
  console.log(`${process.argv[2]} can't be read as JSON: ${(e as Error).message}`);
  process.exit(1);
}
const month = readMonth(raw, rules);
const problems = monthProblems(month, rules);
const missing = [
  ...month.ideas.filter((idea) => !idea.posts.length).map((idea) => `${idea.id}: has no posts we can read (must be put right)`),
  ...undrawn(month).map((shows) => `drawing "${shows}": named on a card, but not there or nothing in it can be drawn (must be put right)`),
];

// the same colours for every business: only the shapes are being looked at
const COLOURS = { ink: '#1C1C1C', brand: '#1F6F8B', soft: '#C9DEE5', white: '#FFFFFF', accent: '#F2B544' };
const ACROSS = 4;
const folder = path.join('/tmp', 'month-drawings', path.basename(__dirname));
const look: string[] = [];
if (month.drawings.length) {
  mkdirSync(folder, { recursive: true });
  const cells = month.drawings.map(
    (d, i) =>
      `<div><svg width="240" height="240" viewBox="-40 -40 ${ART_SIZE + 80} ${ART_SIZE + 80}"><circle cx="200" cy="200" r="240" fill="#E9F1F4"/>${artShapes(d.svg, COLOURS) || ''}</svg><p>${i + 1}</p></div>`
  );
  writeFileSync(
    path.join(folder, 'drawings.html'),
    `<!doctype html><meta charset="utf-8"><style>body{margin:0;display:grid;grid-template-columns:repeat(${ACROSS},270px);font:20px sans-serif;text-align:center}p{margin:0 0 14px}</style>${cells.join('')}`
  );
  look.push(
    `To see the ${month.drawings.length} drawings (numbered in the order of your file), run this and then read ${folder}/drawings.png:`,
    `/opt/pw-browsers/chromium --headless --no-sandbox --hide-scrollbars --window-size=${ACROSS * 270},${Math.ceil(month.drawings.length / ACROSS) * 285} --screenshot=${folder}/drawings.png file://${folder}/drawings.html`
  );
}
console.log(
  [
    `${month.ideas.length} ideas, ${month.ideas.reduce((n, i) => n + i.posts.length, 0)} posts, ${month.drawings.length} drawings.`,
    ...missing,
    ...problems.map((p) => `${p.key}: ${p.problem}${p.hard ? ' (must be put right)' : ''}`),
    ...(problems.length || missing.length ? [] : ['Nothing to put right.']),
    ...look,
  ].join('\n')
);
