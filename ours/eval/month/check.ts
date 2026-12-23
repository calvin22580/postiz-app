// OURS: the month's own checks as one small program. run.sh bundles it, and
// the Managed Agents version runs it inside its sandbox, next to rules.json
// (the facts, channels and first day): node check.cjs month.json
// It also lays out the drawings, and the cards they go on, because an agent
// that never sees its drawings gets about half of them wrong.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { artShapes, monthProblems, readMonth, undrawn } from '@gitroom/nestjs-libraries/ours/month/month.check';
import { accentFor, DARK_TEXT, DEFAULT_BRAND_COLOUR, PAPER } from '@gitroom/nestjs-libraries/ours/graphics/graphic.content';
import { ART_SIZE, cardsOf, MONTH_HELD } from '@gitroom/nestjs-libraries/ours/month/month.plan';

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
const held: unknown = (raw as { held?: unknown })?.held;
const missing = [
  ...month.ideas.filter((idea) => !idea.posts.length).map((idea) => `${idea.id}: has no posts we can read (must be put right)`),
  ...undrawn(month).map((shows) => `drawing "${shows}": named on a card, but not there or nothing in it can be drawn (must be put right)`),
  ...(Array.isArray(held) && held.length > month.held.length
    ? [`held: only ${month.held.length} of ${held.length} will reach the owner; each needs "what" and "needs", and there is room for ${MONTH_HELD} (must be put right)`]
    : []),
];

const brand: string = rules.colour || DEFAULT_BRAND_COLOUR;
// near enough to what the app draws (month.card.ts), without its image tools
const COLOURS = { ink: DARK_TEXT, brand, soft: `color-mix(in srgb, ${brand} 28%, ${PAPER})`, white: '#FFFFFF', accent: accentFor(brand) };
// where Anthropic's cloud sandboxes keep it: https://platform.claude.com/docs/en/managed-agents/cloud-sandboxes-reference
const CHROMIUM = '/opt/pw-browsers/chromium';
// it only opens our own file, so it gets no way out: left alone it looks for updates
const OFFLINE = `--no-proxy-server --host-resolver-rules='MAP * ~NOTFOUND'`;
const folder = path.join(tmpdir(), 'month-drawings', __dirname.replace(/[^\w-]+/g, '_'));
const look: string[] = [];
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const drawing = (svg: string, size: number) =>
  `<svg width="${size}" height="${size}" viewBox="-40 -40 ${ART_SIZE + 80} ${ART_SIZE + 80}"><circle cx="200" cy="200" r="240" fill="#E9F1F4"/>${artShapes(svg, COLOURS) || ''}</svg>`;
// one page of tiles, and the command that turns it into a picture
const page = (name: string, tiles: string[], across: number, width: number, height: number) => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    path.join(folder, `${name}.html`),
    `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;display:grid;grid-template-columns:repeat(${across},${width}px);font:18px sans-serif;text-align:center}body>div{height:${height}px;padding:8px}p{margin:4px 0}` +
      `.card{height:${height - 50}px;padding:16px;border:1px solid #bbb;background:${PAPER};color:${DARK_TEXT};text-align:left;overflow:hidden;display:flex;flex-direction:column}.card b{font-size:25px;line-height:1.1;display:block}.card ol,.card ul{padding-left:22px;margin:12px 0}.card .long{font-size:14px}.card svg{min-height:0;margin:10px auto 0}</style>${tiles.join('')}`
  );
  look.push(
    `${CHROMIUM} --headless --no-sandbox ${OFFLINE} --hide-scrollbars --window-size=${across * width},${Math.ceil(tiles.length / across) * height} --screenshot=${folder}/${name}.png file://${folder}/${name}.html`
  );
};
if (month.drawings.length) {
  look.push(`To see the ${month.drawings.length} drawings, numbered in the order of your file, run this and then read ${folder}/drawings.png:`);
  page('drawings', month.drawings.map((d, i) => `<div>${drawing(d.svg, 240)}<p>${i + 1}</p></div>`), 4, 270, 285);
}
const tiles = month.ideas.flatMap((idea) =>
  cardsOf(idea).map((card, i) => {
    const art = month.drawings.find((d) => d.shows === card.art);
    const list = card.ordered ? 'ol' : 'ul';
    return (
      `<div><div class="card"><b>${html(card.words)}</b>${card.points.length ? `<${list}${card.points.length > 3 ? ' class="long"' : ''}>${card.points.map((p) => `<li>${html(p)}</li>`).join('')}</${list}>` : ''}` +
      `${card.photoId ? `<p>[photo ${html(card.photoId)}]</p>` : art ? drawing(art.svg, card.points.length ? 100 : 170) : ''}</div><p>${html(idea.id)}${idea.scenes.length ? `, scene ${i + 1}` : ''}</p></div>`
    );
  })
);
const A_PAGE = 18;
if (tiles.length) look.push(`To see the cards and video scenes in order, roughly as people will, run these and then read ${folder}/cards-1.png and so on:`);
for (let i = 0; i < tiles.length; i += A_PAGE) page(`cards-${i / A_PAGE + 1}`, tiles.slice(i, i + A_PAGE), 6, 230, 400);
console.log(
  [
    `${month.ideas.length} ideas, ${month.ideas.reduce((n, i) => n + i.posts.length, 0)} posts, ${month.drawings.length} drawings, for a business people follow for ${month.followedFor}.`,
    ...missing,
    ...problems.map((p) => `${p.key}: ${p.problem}${p.hard ? ' (must be put right)' : ''}`),
    ...(problems.length || missing.length ? [] : ['Nothing to put right.']),
    ...look,
  ].join('\n')
);
