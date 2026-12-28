// OURS: the made-up business that the Claude and ChatGPT directory reviewers
// sign in to. It makes exactly one local account and its own workspace, with
// no card, payment or trial. Never use it for a customer or for Meta's review login.
// Steps and checks: ours/docs/assistant-directories.md, "Reviewer account".
//
// Run from the repo root, with the values already in the environment from a
// password manager or `read -rs`, so that no secret is typed on the command
// line. Nothing here prints one.
//   node ours/scripts/directory-reviewer.mjs account
//     needs DATABASE_URL, REVIEWER_EMAIL, REVIEWER_PASSWORD
//   node ours/scripts/directory-reviewer.mjs fill
//     needs APP_API (https://app.kanosena.com/api), REVIEWER_EMAIL, REVIEWER_PASSWORD
//
// account  the sign-in, the workspace and a Standard plan set by hand, which
//          needs no payment and has no end date (LOCAL_PAYMENT_PROVIDERS)
// fill     signs in to the app like anyone else and adds the profile, the
//          Sandbox channel, porch.jpg and the waiting drafts. Safe to run
//          again once the last run has finished: it only adds what is
//          missing. Two runs at once would double the drafts
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import { isEmail } from 'class-validator';
import { readFileSync } from 'node:fs';

const BUSINESS = 'Sample Porch Roofs (test business)';
const SERVICE = 'We repair porch roofs.';
const CHANNEL = 'Sample week';
const PICTURE = 'porch.jpg';
const DAY = 24 * 60 * 60 * 1000;
// One a week for half a year, so that a slow review still finds one
const DRAFTS = [
  'Porch repair: is yours letting the rain in? We repair porch roofs.',
  'Planning a porch repair? Send us a message with a photo of the roof.',
  'A porch repair starts with a look at the roof. Ask us about yours.',
];
const DRAFT_COUNT = 26;
const GAP = 7 * DAY;

const need = (name) => {
  const value = (process.env[name] || '').trim();
  if (!value) throw new Error(`Set ${name} first.`);
  return value;
};

async function account() {
  const address = need('DATABASE_URL');
  // new URL's own error would print the address, password included
  if (!URL.canParse(address)) throw new Error('DATABASE_URL is not a valid address.');
  const database = new URL(address);
  console.log(`Database: ${database.pathname.slice(1)} on ${database.hostname}`);
  const email = need('REVIEWER_EMAIL').toLowerCase();
  const password = need('REVIEWER_PASSWORD');
  // the same check as signing in, so that the account can be used and deleted
  if (!isEmail(email)) throw new Error('REVIEWER_EMAIL is not an email address.');
  if (password.length < 16 || password.length > 64) throw new Error('Use a password of 16 to 64 characters.');
  const prisma = new PrismaClient();
  try {
    const made = await prisma.$transaction(async (tx) => {
      if (await tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } })) return false;
      const { id } = await tx.organization.create({
        data: {
          name: BUSINESS,
          users: {
            create: {
              role: 'SUPERADMIN', // owner of this workspace only
              user: {
                create: {
                  email, password: bcrypt.hashSync(password, 10), providerName: 'LOCAL', providerId: '',
                  activated: true, timezone: 0,
                },
              },
            },
          },
        },
        select: { id: true },
      });
      await tx.oursPlanSubscription.create({
        data: { organizationId: id, plan: 'scheduler_standard', paymentProvider: 'manual' },
        select: { id: true },
      });
      return true;
    });
    console.log(made ? 'Made the reviewer account and its workspace.' : 'That address already has an account. Nothing changed.');
  } catch (e) {
    // Prisma's own message can repeat the values it was given
    throw new Error(`The account may not have been made (${e.code || e.name}). Run this step again with the same address to check.`);
  } finally {
    await prisma.$disconnect();
  }
}

async function fill() {
  const api = need('APP_API').replace(/\/+$/, '');
  const { protocol, hostname, host } = new URL(api);
  if (protocol !== 'https:' && hostname !== 'localhost') throw new Error('Use an https address for APP_API.');
  console.log(`App: ${host}`);
  const email = need('REVIEWER_EMAIL').toLowerCase();
  const headers = { origin: new URL(process.env.APP_URL || api).origin };
  const call = async (method, path, body) => {
    const form = body instanceof FormData;
    const response = await fetch(api + path, {
      method,
      headers: { ...headers, ...(body && !form ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`${method} ${path.split('?')[0]} answered ${response.status}`);
    const text = await response.text();
    try {
      return { response, data: JSON.parse(text) };
    } catch {
      return { response, data: text };
    }
  };

  const login = await call('POST', '/auth/login', { provider: 'LOCAL', email, password: need('REVIEWER_PASSWORD') });
  const auth = login.response.headers.getSetCookie().find((cookie) => cookie.startsWith('auth='));
  if (!auth) throw new Error('Signing in gave no session.');
  headers.auth = auth.slice('auth='.length).split(';')[0];

  // Never fill anyone else's workspace, whatever address was given
  const orgs = (await call('GET', '/user/organizations')).data;
  if (orgs.length !== 1 || orgs[0].name !== BUSINESS) throw new Error('This is not the reviewer workspace. Nothing changed.');

  const profile = (await call('GET', '/ours/business-profile')).data;
  if (!profile?.profile) {
    await call('POST', '/ours/business-profile/manual', { businessName: BUSINESS, service: SERVICE, context: profile.context });
    console.log('Added the business profile.');
  }

  const channels = async () => (await call('GET', '/integrations/list')).data.integrations;
  if (!(await channels()).length) {
    const { url } = (await call('GET', '/integrations/social/sandbox')).data;
    await call('POST', '/integrations/social-connect/sandbox', {
      state: url, code: Buffer.from(JSON.stringify({ name: CHANNEL })).toString('base64'), timezone: '0', confirmed: true,
    });
    console.log('Connected the Sandbox channel.');
  }
  const [channel, ...others] = await channels();
  if (!channel || others.length || channel.identifier !== 'sandbox') throw new Error('Expected one Sandbox channel and nothing else.');

  const media = (await call('GET', '/media?page=1&search=' + PICTURE)).data.results;
  if (!media.some((file) => file.originalName === PICTURE || file.name === PICTURE)) {
    const form = new FormData();
    const picture = readFileSync(new URL('../assistant-distribution/reviewer/' + PICTURE, import.meta.url));
    form.append('file', new Blob([picture], { type: 'image/jpeg' }), PICTURE);
    await call('POST', '/media/upload-simple', form);
    console.log('Added porch.jpg.');
  }

  // From two days on, at 9 am UTC
  const first = new Date(Date.now() + 2 * DAY);
  first.setUTCHours(9, 0, 0, 0);
  const until = new Date(+first + DRAFT_COUNT * GAP);
  const range = `startDate=${new Date(Date.now() - DAY).toISOString()}&endDate=${until.toISOString()}`;
  // the calendar's short keys: p for posts, s for state, c for content and d
  // for the date (posts.list.minify.ts). Only our own waiting drafts count.
  const taken = (await call('GET', `/posts?${range}`)).data.p
    .filter((post) => post.s === 'DRAFT' && DRAFTS.some((draft) => post.c.includes(draft)))
    .map((post) => +new Date(post.d));
  let added = 0;
  for (let i = 0; i < DRAFT_COUNT; i++) {
    const date = new Date(+first + i * GAP);
    // one already sits in this week
    if (taken.some((time) => time >= +date - DAY && time < +date + GAP - DAY)) continue;
    await call('POST', '/posts', {
      type: 'draft', shortLink: false, date: date.toISOString(), tags: [],
      posts: [{
        integration: { id: channel.id }, group: '', settings: { __type: 'sandbox' },
        value: [{ content: `<p>${DRAFTS[i % DRAFTS.length]}</p>`, image: [] }],
      }],
    });
    added++;
  }
  console.log(`Added ${added} waiting drafts. The reviewer workspace is ready.`);
}

const step = { account, fill }[process.argv[2]];
if (!step) throw new Error('Say which step: account or fill.');
await step();
