// OURS: fills a private local copy of Kanosena with a made-up farm shop, so
// that every screen of the phone apps has something to show. It only ever
// talks to this machine. Never use it for a customer.
//
// Run from the repo root, with the backend running and DATABASE_URL set:
//   node ours/mobile/seed.mjs               adds the account and its posts
//   node ours/mobile/seed.mjs --plumber     adds a plumber instead, with channels and no posts yet, for
//                                          "Turn your photos into posts" (ours/e2e/stand-in-ai.mjs knows them)
//   node ours/mobile/seed.mjs --fixtures    also saves the server's answers in ours/mobile/fixtures (with
//                                          --plumber, those about photos)
// Safe to run again: it clears that business's own posts and channels first, so
// the dates are always around today.
// Sign in with shop@example.test, or plumber@example.test, and the password below.
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const API = process.env.APP_API || 'http://localhost:3000';
const plumber = process.argv.includes('--plumber');
const EMAIL = plumber ? 'plumber@example.test' : 'shop@example.test';
const PASSWORD = 'Farm-shop-2026!';
const COMPANY = plumber ? 'Harbour Plumbing (example)' : 'Brook Lane Farm Shop (example)';
const CHANNEL = COMPANY.replace(' (example)', '');
const DAY = 24 * 60 * 60 * 1000;

const local = (address) => ['localhost', '127.0.0.1'].includes(new URL(address).hostname);
if (!local(API) || !local(process.env.DATABASE_URL || 'http://nowhere')) throw new Error('This only runs against a server and a database on this machine.');

const headers = {};
const call = async (method, path, body) => {
  const form = body instanceof FormData;
  const response = await fetch(API + path, {
    method,
    headers: { ...headers, ...(body && !form ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 300)}`);
  headers.auth ||= response.headers.getSetCookie().find((cookie) => cookie.startsWith('auth='))?.slice(5).split(';')[0];
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const db = new PrismaClient();
const known = await db.user.findFirst({ where: { email: EMAIL }, select: { id: true } });
await (known
  ? call('POST', '/auth/login', { provider: 'LOCAL', email: EMAIL, password: PASSWORD })
  : call('POST', '/auth/register', { provider: 'LOCAL', email: EMAIL, password: PASSWORD, company: COMPANY }));
const [{ id: organizationId, name }] = await call('GET', '/user/organizations');
if (name !== COMPANY) throw new Error('This is not the example business. Nothing changed.');
const org = { organizationId };

await db.oursPostPerformance.deleteMany({ where: org });
await db.oursCaptionDraft.deleteMany({ where: org });
await db.oursCaptionWeek.deleteMany({ where: org });
await db.notifications.deleteMany({ where: org });
await db.errors.deleteMany({ where: org });
await db.tagsPosts.deleteMany({ where: { post: org } });
await db.post.deleteMany({ where: org });
await db.integration.deleteMany({ where: org });

const files = await call('GET', '/media?page=1');
const photos = files.results.filter(({ path }) => !path.endsWith('.mp4')).slice(0, 3);
for (let i = photos.length; i < 3; i++) {
  const jpeg = await sharp(fileURLToPath(new URL(`../site/public/photos/butchers-and-farm-shops-${i + 1}.webp`, import.meta.url))).jpeg({ quality: 85 }).toBuffer();
  const form = new FormData();
  form.append('file', new Blob([jpeg], { type: 'image/jpeg' }), `farm-shop-${i + 1}.jpg`);
  photos.push(await call('POST', '/media/upload-simple', form));
}
const image = (...which) => JSON.stringify(which.map((i) => ({ id: photos[i].id, path: photos[i].path })));

const channel = (providerIdentifier, extra = {}) => db.integration.create({
  data: {
    ...org, providerIdentifier, type: 'social', name: CHANNEL, internalId: `10000${providerIdentifier.length}`,
    token: 'not-a-real-token', refreshToken: 'not-a-real-token', tokenExpiration: new Date(Date.now() + 60 * DAY),
    profile: CHANNEL.toLowerCase().replaceAll(' ', ''), postingTimes: '[{"time":540},{"time":750},{"time":1110}]', ...extra,
  },
  select: { id: true, providerIdentifier: true },
});
const { url: state } = await call('GET', '/integrations/social/sandbox');
await call('POST', '/integrations/social-connect/sandbox', {
  state, code: Buffer.from(JSON.stringify({ name: 'Practice' })).toString('base64'), timezone: '0', confirmed: true,
});
const sandbox = await db.integration.findFirst({ where: { ...org, providerIdentifier: 'sandbox' }, select: { id: true, providerIdentifier: true } });
const facebook = await channel('facebook');
const instagram = await channel('instagram');
if (plumber) {
  const claim = (value) => ({ claims: [{ value, origin: 'owner', sources: [] }] });
  const profile = { websiteUrl: 'https://example.test', status: 'READY', fields: { businessName: claim(CHANNEL), whatTheyDo: claim('Plumbing, kitchens and bathrooms') } };
  await db.oursBusinessProfile.upsert({ where: org, create: { ...org, ...profile }, update: profile });
  await db.oursPhotoBatch.deleteMany({ where: org });
  await db.oursUsageCounter.deleteMany({ where: org });
  await db.$disconnect();
  console.log(`Ready. Sign in as ${EMAIL} with ${PASSWORD}`);
  if (process.argv.includes('--fixtures')) {
    // the stand-in writer sees a face in the first and asks about the last
    const media = [];
    for (const file of ['kitchen-and-bathroom-showrooms-1', 'tools', 'kitchen-and-bathroom-showrooms-3', 'sink', 'boiler']) {
      const form = new FormData();
      const jpeg = await sharp(fileURLToPath(new URL(`../site/public/photos/${file}.webp`, import.meta.url))).jpeg({ quality: 85 }).toBuffer();
      form.append('file', new Blob([jpeg], { type: 'image/jpeg' }), `${file}.jpg`);
      media.push(await call('POST', '/media/upload-simple', form));
    }
    const send = async (id, body) => {
      const writing = await call('POST', '/ours/photo-posts', { id, timezone: 'Europe/London', ...body });
      let answer;
      do {
        await new Promise((done) => setTimeout(done, 1000));
        answer = await call('GET', `/ours/photo-posts/${id}`);
      } while (answer.state === 'writing');
      return { writing, answer };
    };
    const id = randomUUID(), batch = `/ours/photo-posts/${id}`;
    const save = (name, data) => writeFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), JSON.stringify(data, null, 2) + '\n');
    const { writing, answer } = await send(id, { media: media.map(({ id, path }) => ({ id, path })), note: 'face' });
    save('photo-writing', writing);
    save('photo-done', answer);
    // the owner says what the last one is: a batch of its own, shown with the first
    const asked = answer.posts.find((post) => post.held?.question);
    save('photo-answer', (await send(randomUUID(), { media: asked.photos, note: 'New stopcock under the sink', replaces: { batch: id, post: asked.key } })).answer);
    save('photo-again', await call('GET', batch));
    save('photo-setup', await call('GET', '/ours/photo-posts'));
    save('photo-undone', await call('POST', `${batch}/undo`));
    console.log('Saved the photo fixtures.');
  }
  process.exit();
}
const x = await channel('x');
const linkedin = await channel('linkedin-page', { refreshNeeded: true });

// days from today, at a UK time
const at = (days, time) => {
  const [hours, minutes] = time.split(':').map(Number);
  const date = new Date(Date.now() + days * DAY);
  date.setUTCHours(hours, minutes, 0, 0);
  return date;
};
const settings = {
  facebook: { post_type: 'post' }, instagram: { post_type: 'post', collaborators: [] }, x: { who_can_reply_post: 'everyone' },
  'linkedin-page': { post_as_images_carousel: false }, sandbox: {},
};
const post = async (channels, state, date, text, extra = {}) => {
  // each channel's post is a group of its own; the batch says they were written together
  const batchId = randomUUID();
  const rows = [];
  for (const { id, providerIdentifier } of channels) {
    rows.push(await db.post.create({
      data: {
        ...org, integrationId: id, state, publishDate: date, group: randomUUID(), batchId, content: text.split('\n').map((line) => `<p>${line}</p>`).join(''),
        settings: JSON.stringify({ __type: providerIdentifier, ...settings[providerIdentifier] }), image: '[]', creationMethod: 'WEB', ...extra,
      },
      select: { id: true },
    }));
  }
  return rows;
};
const live = (n) => ({ releaseId: `example-${n}`, releaseURL: `https://example.com/post/${n}`, publishedAt: new Date() });

await post([facebook], 'PUBLISHED', at(-6, '12:30'), 'Leeks, carrots and the last of the squash are in. We’re open until 5 today.', { image: image(0), ...live(1) });
await post([instagram], 'PUBLISHED', at(-4, '18:30'), 'Sausages made this morning.\nPork and apple, or plain pork.', { image: image(1), ...live(2) });
await post([sandbox], 'PUBLISHED', at(-2, '10:00'), 'A practice post, to see how it works.', live(3));
// the server only shows owners reasons it knows, so this is one of them
await post([linkedin], 'ERROR', at(-1, '12:00'), 'Fresh eggs back on the shelf from tomorrow morning.', { error: 'Refresh channel needed' });
await post([facebook, instagram], 'QUEUE', at(1, '12:30'), 'Pies for the weekend? Order by Thursday and collect on Saturday morning.', { image: image(2, 0) });
await post([facebook], 'QUEUE', at(2, '09:00'), 'Mud on the boots is fine by us. The kettle’s on in the shop from 9.');
await post([x], 'QUEUE', at(2, '12:00'), 'New season’s honey is in, from the hives behind the barn.');
await post([instagram], 'QUEUE', at(4, '18:30'), 'What’s in the veg box this week: leeks, beetroot, kale, carrots and a swede.', { image: image(0, 1, 2) });
await post([sandbox], 'QUEUE', at(9, '10:00'), 'Another practice post.');
await post([facebook], 'DRAFT', at(6, '12:30'), 'Pancake day ideas');
await post([instagram, facebook], 'DRAFT', at(3, '12:30'), 'The shop is closed on Monday for stocktaking. Back on Tuesday from 9.', { creationMethod: 'MCP', image: image(1) });
await post([facebook], 'DRAFT', at(5, '12:30'), 'Did you know? Our beetroot is pulled the same morning it’s sold.', { creationMethod: 'MCP' });

for (const [i, content] of [
  'Your post has been published on Facebook at https://example.com/post/1',
  'Your post has been published on Instagram at https://example.com/post/2',
  'Your post didn’t go out. The channel needs to be reconnected. The post: “Fresh eggs back on the shelf from tomorrow morning.”',
  `Your LinkedIn channel Brook Lane Farm Shop needs connecting again. Posts to it won’t go out until you do. Connect it again here: ${process.env.FRONTEND_URL || 'http://localhost:4200'}/launches`,
].entries()) await db.notifications.create({ data: { ...org, content, createdAt: new Date(Date.now() - (4 - i) * DAY) } });

await db.oursCaptionWeek.create({ data: { ...org, weekStart: at(7, '00:00').toISOString().slice(0, 10), timezone: 'Europe/London', status: 'READY', writer: 'demo' } });
await db.$disconnect();
console.log(`Ready. Sign in as ${EMAIL} with ${PASSWORD}`);

if (process.argv.includes('--fixtures')) {
  const folder = new URL('./fixtures/', import.meta.url);
  mkdirSync(folder, { recursive: true });
  // an API key and links with a secret in them
  const hidden = new Set(['publicApi', 'apiKey', 'token', 'refreshToken']);
  const save = (file, data) => writeFileSync(new URL(`${file}.json`, folder),
    JSON.stringify(data, (key, value) => (hidden.has(key) && value ? 'removed' : value), 2) + '\n');
  const range = `startDate=${at(-14, '00:00').toISOString()}&endDate=${at(28, '00:00').toISOString()}`;
  const list = await call('GET', '/posts/list?page=0&limit=20&state=scheduled');
  const answers = {
    user: '/user/self', organizations: '/user/organizations', phone: '/ours/phone', channels: '/integrations/list', calendar: `/posts?${range}`,
    'list-draft': '/posts/list?page=0&limit=20&state=draft', 'list-published': '/posts/list?page=0&limit=20&state=published',
    'list-all': '/posts/list?page=0&limit=20&state=all',
    'find-slot': '/posts/find-slot', media: '/media?page=1', notifications: '/notifications', 'notifications-list': '/notifications/list',
    waiting: '/ours/connector', captions: '/ours/captions', performance: '/ours/performance', plan: '/ours/plan',
  };
  save('list-scheduled', list);
  save('group', await call('GET', `/posts/group/${list.p[0].g}`));
  for (const [file, path] of Object.entries(answers)) save(file, await call('GET', path));
  console.log('Saved the fixtures.');
}
