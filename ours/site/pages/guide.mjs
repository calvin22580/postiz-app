// OURS (2026-12-22): the layout of every guide by trade or profession, and of the
// page that lists them. The words come from trades.mjs, industries.mjs and
// professions.mjs: a new guide is a new entry there. Only roofers, a page of its
// own, and the electricians it sits beside are named here.
import { AWARENESS_PATH, CALENDAR_PATH, SCHEDULE_PATH, basics } from './basics.mjs';
import { facebookGuides } from './facebook.mjs';
import { reviewGuides } from './reviews.mjs';
import { awarenessGuides } from './awareness.mjs';
import { freeTools } from './tools.mjs';
import { SEARCHES_PATH, howtos } from './howtos.mjs';
import { platforms } from './company.mjs';
import { INDUSTRIES_CHECKED, industries, ofcom } from './industries.mjs';
import { exampleWeeks } from './showcase.mjs';
import { groups, trades } from './trades.mjs';

export const HUB_PATH = '/social-media-for/';
export const ROOFERS_PATH = HUB_PATH + 'roofers/';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const source = (esc, [label, url]) => url ? `<a class="src" href="${url}">${esc(label)}</a>` : `<span class="src">${esc(label)}</span>`;
const rows = (esc, items) => items.map(([h, p]) => `<div><dt>${esc(h)}</dt><dd>${esc(p)}</dd></div>`).join('\n          ');
// The first mention of each platform links to its guide.
const linked = (html) => ['Facebook', 'Instagram'].reduce((out, name) => out.replace(name, `<a href="/channels/${name.toLowerCase()}/">${name}</a>`), html);
// What a reader can connect today, beside the advice on where to post.
const waiting = platforms.some(({ name, status }) => name === 'LinkedIn Pages' && status === 'next') ? ' LinkedIn isn’t ready yet.' : '';
const works = `Facebook Pages and Instagram professional accounts work with Kanosena today.${waiting} <a href="/connected-accounts/">See the full list</a>.`;
const blanks = (esc, text) => esc(text).replace(/\[[^\]]+\]/g, '<mark>$&</mark>');
// The example post whose photo says most about the work, counted from 0. The rest use their first.
const COVERS = {
  'restaurants-and-cafes': 2, 'law-firms': 1, banks: 2, architects: 1, 'gyms-and-studios': 1, 'pet-businesses': 2, 'bnbs-and-holiday-lets': 1,
  builders: 2, electricians: 2, vets: 1, opticians: 1, tutors: 1, 'car-dealers': 1, 'driving-instructors': 1, 'aesthetic-clinics': 2, audiologists: 1, 'solar-and-heat-pump-installers': 1,
  'visitor-attractions': 1, 'childrens-classes': 2, 'travel-agents': 2, 'kitchen-and-bathroom-showrooms': 2, 'bed-and-furniture-shops': 1, 'hauliers-and-couriers': 1,
};
const photoOf = (slug) => exampleWeeks.find(week => week.slug === slug)?.posts[COVERS[slug] ?? 0].photo;
const tile = (photo) => photo ? `<img src="/photos/${photo}.webp" width="840" height="600" loading="lazy" alt="">` : '';

// The big word above a finding: the one its research gives, the month in its
// heading, or the first percentage in the text.
const MONTH = /January|February|March|April|May|June|July|August|September|October|November|December/;
export const figure = ([h, p, , said]) => said ?? h.match(MONTH)?.[0] ?? p.match(/\d+%/)?.[0];

// Their photos are often of children, residents or clients, and our nursery guide
// says to keep those out of AI tools, so these never suggest sending us photos.
export const NO_PHOTOS = ['nurseries-and-childminders', 'childrens-classes', 'tutors', 'care-homes', 'therapists-and-counsellors'];

export function guideMain(t, { crumbs, closing, more, checked, post, photos: live, tryLink, esc }) {
  const photos = live && !NO_PHOTOS.includes(t.slug);
  const page = industries[t.slug];
  const { posts } = exampleWeeks.find(({ slug }) => slug === t.slug);
  const example = ({ day, time, ...rest }, wait) => post({ business: t.example.label, when: `${DAYS[day]} ${time}`, ...rest }, wait);
  const plural = t.h1Html.replace(/^.* for /, '');
  // Five others: the two its reader would look at next (`related`), then the same kind of work. Starting after this one gives every guide its share of links.
  const rest = [...trades.slice(trades.indexOf(t) + 1), ...trades.slice(0, trades.indexOf(t))];
  const related = t.related.map(slug => trades.find(other => other.slug === slug));
  const near = [...new Set([...related, ...rest.filter(({ group }) => group === t.group), ...rest])].slice(0, 5);
  const contents = [
    ['In short', '#short'], ['Posts to copy', '#fill-in'], ['How people choose', '#customers'], ['What to post', '#ideas'],
    ['When to start', '#start'], ['Your year', '#year'], ['Advertising rules', '#rules'], ['Questions', '#questions'],
  ];
  return `<main id="main">
  <div class="hero side">
    <div class="top">
      ${crumbs}
      <h1>Social media for <em>${plural}</em></h1>
      <p class="lede">${esc(t.lede)}</p>
      <p class="start"><a class="btn" href="/?example=${t.slug}#try">Try these posts in the calendar</a> <a href="#fill-in">Copy a post</a></p>
      <p class="small">A free guide from Kanosena, ${photos ? 'which can turn your photos into scheduled posts' : 'the calendar that posts for you at the times you pick'}.</p>
    </div>
    <div class="panel posts" id="example">
      ${posts.slice(0, 2).map(one => example(one)).join('\n      ')}
      <p class="note">${esc(t.example.label)}: a made-up business. Simulation only, nothing is scheduled.</p>
    </div>
  </div>

  <nav class="jump" aria-label="In this guide"><div class="wrap">
    ${contents.map(([label, href]) => `<a href="${href}">${label}</a>`).join('\n    ')}
  </div></nav>

  <div class="guide">
    <section id="short">
      <div class="wrap">
        <h2>In short</h2>
        <p>${esc(page.lead)}</p>
        <dl>
          ${linked(rows(esc, page.plan))}
          <div><dt>What you can connect</dt><dd>${works}</dd></div>
        </dl>
      </div>
    </section>

    <section id="fill-in">
      <div class="wrap">
        <div class="section-head"><h2>Posts to copy and fill in</h2>
          <p>Replace each highlighted part with your own facts. If you can’t fill a gap truthfully, leave that line out.</p></div>
        <ul class="drafts">
          ${page.drafts.map(([h, text, photo, when, check], i) => `<li>
            <h3>${esc(h)}</h3>
            <blockquote><p id="post-${i + 1}" tabindex="-1">${blanks(esc, text)}</p></blockquote>
            <div class="copy-row"><button data-copy="post-${i + 1}" aria-label="Copy “${esc(h)}”" hidden>Copy</button><p role="status"></p></div>
            <dl><dt>Photo</dt><dd>${esc(photo)}</dd><dt>When</dt><dd>${esc(when)}</dd><dt>Check</dt><dd>${esc(check)}</dd></dl>
          </li>`).join('\n          ')}
        </ul>
        <button class="btn-line" id="every">Show all ${page.drafts.length} posts</button>
      </div>
    </section>
    <p class="wrap more">${photos ? 'Kanosena can write posts from your photos and schedule them, or send the ones you’ve written.' : 'Kanosena sends the posts you’ve written at the times you pick.'} ${photos && tryLink ? `${tryLink}, free and with no sign-up, or <a href="/#pricing">see the price and free trial</a>.` : `<a href="/#pricing">${more}</a>`}</p>

    <section id="customers">
      <div class="wrap">
        <h2>How do people choose ${esc(t.one)}?</h2>
        <ul class="findings">
          ${page.facts.map((fact) => `<li><b aria-hidden="true">${esc(figure(fact))}</b><h3>${esc(fact[0])}</h3><p>${esc(fact[1])}</p>${source(esc, fact[2])}</li>`).join('\n          ')}
        </ul>
        <p class="fine">Sources checked on ${t.checked ?? INDUSTRIES_CHECKED}. Where and how often to post are our suggestions. Facebook, counted with Messenger, reaches 94% of UK adults online (<a href="${ofcom[1]}">${esc(ofcom[0])}</a>).</p>
      </div>
    </section>

    <section id="ideas">
      <div class="wrap">
        <div>
          <h2>What should ${esc(t.one)} post?</h2>
          <p class="intro">${esc(t.ideasIntro)}</p>
          <ul>
            ${t.ideas.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n            ')}
          </ul>${t.slug === 'tradespeople' ? `
          <p class="more"><a href="${HUB_PATH}electricians/">Social media posts for electricians</a>, with their own rules and busy months.</p>
          <p class="more"><a href="${ROOFERS_PATH}">5 Facebook posts for roofers</a> to invite quote requests, with a reply you can adapt for private messages.</p>` : ''}
        </div>
        ${example(posts[2], true)}
      </div>
    </section>

    <section id="start">
      <div class="wrap">
        <div class="section-head"><h2>When should ${esc(t.one)} start posting?</h2>
          <p>Start a few weeks ahead of each busy time, while people are still deciding.</p></div>
        <table class="dates" role="table"><caption>When to start posting in 2027</caption>
          <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Busy time</th><th role="columnheader" scope="col">Start posting</th><th role="columnheader" scope="col">What to say</th></tr></thead>
          <tbody role="rowgroup">
            ${page.dates.map(([busy, when, start, say]) => `<tr role="row"><th role="rowheader" scope="row">${esc(busy)} <span>${esc(when)}</span></th><td role="cell" data-label="Start posting"><span>${esc(start)}</span></td><td role="cell" data-label="What to say">${esc(say)}</td></tr>`).join('\n            ')}
          </tbody>
        </table>
        <p class="fine">Our suggestions for 2027, guided by how UK Google searches rose and fell from 2022 to 2025. Your own diary is the better guide.</p>
      </div>
    </section>

    <section id="year">
      <div class="wrap">
        <div class="section-head"><h2>Your year at a glance</h2>${t.yearIntro ? `
          <p>${esc(t.yearIntro)}</p>` : ''}</div>
        <dl>
          ${rows(esc, t.year)}
        </dl>${t.yearSrc ? `
        <p class="fine">Sources: ${t.yearSrc.map(from => `<a href="${from[1]}">${esc(from[0])}</a>`).join(', ')}.</p>` : ''}
        <p class="more"><a href="${CALENDAR_PATH}">Download the UK social media calendar for 2027</a>, find <a href="${AWARENESS_PATH}">UK awareness days</a> that suit you, or <a href="${SEARCHES_PATH}">compare busy months trade by trade</a>.</p>
      </div>
    </section>

    <section id="rules">
      <div class="wrap split">
        <div><h2>Advertising rules for ${plural}</h2>
          <p>A social media post is an advert, so the usual rules apply. These come up most in your line of work.</p></div>
        <div><ul>
            ${t.rules.map(({ h, p, src, src2, src3 }) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p>${[src, src2, src3].filter(Boolean).map(from => source(esc, from)).join(' ')}</li>`).join('\n            ')}
          </ul>
          <p class="fine">General information, checked on ${t.checked ?? checked}. It isn’t legal advice: check with the body named for your own situation.</p></div>
      </div>
    </section>

    <section id="questions">
      <div class="wrap split">
        <div><h2>Questions</h2>
          <p>New to scheduling? See <a href="/#how">how Kanosena works</a>, or read our <a href="${SCHEDULE_PATH}">free guide to scheduling</a>.</p></div>
        <div class="faq">
          ${t.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n          ')}
        </div>
      </div>
    </section>

    <section id="other-trades">
      <div class="wrap">
        <h2>More guides</h2>
        <ul class="tiles">
          ${near.map(other => `<li><a href="${HUB_PATH}${other.slug}/">${tile(photoOf(other.slug))}<h3>${esc(other.name)}</h3></a></li>`).join('\n          ')}
          <li class="all"><a href="${HUB_PATH}"><h3>All guides</h3><p>${trades.length + 1} trades and professions</p></a></li>
        </ul>
      </div>
    </section>
  </div>

  ${closing}
</main>`;
}

export function hubMain(hub, { crumbs, closing, compared, accountsPath, email, photos, tryLink, esc }) {
  const guide = ({ slug, name, short, also = [], photo = photoOf(slug) }) =>
    `<li data-find="${esc([name, short, ...also].join(' ').toLowerCase())}"><a href="${HUB_PATH}${slug}/">${tile(photo)}<h3>${esc(name)}</h3><p>${esc(short)}</p></a></li>`;
  const page = ({ path, name, short }) => `<li data-find="${esc(`${name} ${short}`.toLowerCase())}"><a href="${path}"><h3>${esc(name)}</h3><p>${esc(short)}</p></a></li>`;
  const roofing = { slug: 'roofers', photo: 'surveyors-2', name: 'Roofers', short: 'Five Facebook posts that invite quotes, and a reply to adapt.', also: ['roofing', 'roof repairs', 'guttering'] };
  // What the bar under the header has room for.
  const brief = { 'Food, shops and beauty': 'Food and shops', 'Home and property': 'Property', 'Professional services and industry': 'Professional', 'Health, care and pets': 'Health and pets', 'Leisure and events': 'Leisure', 'Cars and driving': 'Cars', 'Childcare, education and charities': 'Children and charities' };
  const id = (group) => group.toLowerCase().replace(/[^a-z]+/g, '-');
  // The top shows what is inside a guide: a post to copy, a time to start and a rule.
  const shown = trades.find(({ slug }) => slug === 'restaurants-and-cafes');
  const [title, words] = industries[shown.slug].drafts[0];
  const [busy, , start] = industries[shown.slug].dates[0];
  const [rule] = shown.rules;
  return `<main id="main">
  <div class="hero side">
    <div class="top">
      ${crumbs}
      <h1>${hub.h1Html}</h1>
      <p class="lede">${esc(hub.lede)}</p>
      <div class="find" hidden>
        <label for="find">What do you do?</label>
        <input id="find" type="search" autocomplete="off" placeholder="Try “plumber” or “dentist”">
        <p id="found" role="status"></p>
        <a id="best" class="btn" hidden></a>
      </div>
    </div>
    <div class="panel inside">
      <div class="card">
        <p class="from">${tile(photoOf(shown.slug)).replace(' loading="lazy"', '')}<span>From the guide for<b>${esc(shown.name)}</b></span></p>
        <h2>${esc(title)}</h2>
        <blockquote>${blanks(esc, words)}</blockquote>
        <dl>
          <div><dt>Start posting for ${esc(busy)}</dt><dd><mark>${esc(start)}</mark></dd></div>
          <div><dt>The rule to know</dt><dd>${esc(rule.h)}</dd></div>
        </dl>
        <a href="${HUB_PATH}${shown.slug}/">Open this guide</a>
      </div>
    </div>
  </div>

  <nav class="jump" aria-label="Kinds of work"><div class="wrap">
    ${groups.map(group => `<a href="#${id(group)}">${esc(brief[group] ?? group)}</a>`).join('\n    ')}
    <a href="#any-trade">For any business</a>${compared.length ? '\n    <a href="#tools-and-prices">Tools and prices</a>' : ''}
  </div></nav>

  <div class="wrap" id="guides">
    ${groups.map(group => {
      const list = trades.filter(t => t.group === group);
      return list.length ? `<section class="group" id="${id(group)}">
      <h2>${esc(group)}</h2>
      <ul class="tiles">
        ${[...list, ...(group === 'Home and property' ? [roofing] : [])].map(guide).join('\n        ')}
      </ul>
    </section>` : '';
    }).join('\n    ')}

    <section class="group" id="any-trade">
      <h2>For any business</h2>
      <ul class="tiles plain">
        ${[...freeTools, ...basics, ...howtos, ...facebookGuides, ...reviewGuides, ...awarenessGuides].map(page).join('\n        ')}
      </ul>
    </section>${compared.length ? `

    <section class="group" id="tools-and-prices">
      <h2>Tools and prices</h2>
      <ul class="tiles plain">
        ${compared.map(page).join('\n        ')}
      </ul>
    </section>` : ''}
  </div>

  <section class="group" id="not-listed">
    <div class="wrap split">
      <h2>Can’t find yours?</h2>
      <div><p>${photos ? 'You can still use Kanosena' : 'You can still plan your own posts'}. In Calendar, choose Add Channel to connect a <a href="${accountsPath}">supported account</a>. ${photos ? 'Then choose photos of your work and press Create and schedule, or choose Create Post to write your own' : 'Choose Create Post to add your text. Check the account and time, then select Schedule'}.${tryLink ? ` ${tryLink} first: it’s free, with no sign-up.` : ''}</p>
        <p>Email <a href="mailto:${email}">${esc(email)}</a> and tell us what you do: it helps us choose the next guide.</p></div>
    </div>
  </section>

  ${closing}
</main>`;
}
