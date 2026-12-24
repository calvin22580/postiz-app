// OURS (2026-12-22): the layout of every guide by trade or profession, and of the
// page that lists them. The words come from trades.mjs, industries.mjs and
// professions.mjs: a new guide is a new entry there. Only roofers, a page of its
// own, is named here.
import { CALENDAR_PATH, SCHEDULE_PATH, basics } from './basics.mjs';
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
const capital = (text) => text[0].toUpperCase() + text.slice(1);

export function guideMain(t, { crumbs, closing, more, checked, esc }) {
  const page = industries[t.slug];
  const { posts } = exampleWeeks.find(({ slug }) => slug === t.slug);
  const plural = t.h1Html.replace(/^.* for /, '');
  // Five others: the two its reader would look at next (`related`), then the same kind of work. Starting after this one gives every guide its share of links.
  const rest = [...trades.slice(trades.indexOf(t) + 1), ...trades.slice(0, trades.indexOf(t))];
  const related = t.related.map(slug => trades.find(other => other.slug === slug));
  const near = [...new Set([...related, ...rest.filter(({ group }) => group === t.group), ...rest])].slice(0, 5);
  const contents = [
    ['In short', '#short'], [`How people choose`, '#customers'], ['What to post', '#ideas'], ['Posts to copy', '#fill-in'],
    ['When to start', '#start'], ['Your year', '#year'], ['Advertising rules', '#rules'], ['Questions', '#questions'],
  ];
  return `<main id="main">
  <div class="hero">
    <div class="wrap">
      ${crumbs}
      <h1>Social media for <em>${plural}</em></h1>
      <p class="lede">${esc(t.lede)}</p>
      <p class="start"><a class="btn" href="/?example=${t.slug}#try">Try these posts in the calendar</a> <a href="#fill-in">Copy a post</a></p>
    </div>
    <div class="posts" id="example">
      ${posts.map(({ day, time, channel, photo, alt, words }) => `<article>
        <img class="photo" src="/photos/${photo}.webp" width="840" height="600" loading="lazy" alt="${esc(alt)}">
        <div><p class="when"><span class="slot">${DAYS[day]} ${time}</span><img src="/platforms/${channel}.png" width="22" height="22" alt="${capital(channel)}"></p><p class="copy">${esc(words)}</p></div>
      </article>`).join('\n      ')}
    </div>
    <p class="note">${esc(t.example.label)}: a made-up business. Simulation only, nothing is scheduled.</p>
  </div>

  <div class="wrap guide">
    <nav class="jump" aria-label="In this guide"><p>In this guide</p>
      ${contents.map(([label, href]) => `<a href="${href}">${label}</a>`).join('\n      ')}
    </nav>
    <div>
      <section id="short">
        <h2>In short</h2>
        <p>${esc(page.lead)}</p>
        <dl>
          ${linked(rows(esc, page.plan))}
          <div><dt>What you can connect</dt><dd>${works}</dd></div>
        </dl>
      </section>

      <section id="customers">
        <h2>How do people choose ${esc(t.one)}?</h2>
        <ul class="findings">
          ${page.facts.map(([h, p, from]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p>${source(esc, from)}</li>`).join('\n          ')}
        </ul>
        <p class="fine">Sources checked on ${INDUSTRIES_CHECKED}. Where and how often to post are our suggestions. Facebook, counted with Messenger, reaches 94% of UK adults online (<a href="${ofcom[1]}">${esc(ofcom[0])}</a>).</p>
      </section>

      <section id="ideas">
        <h2>What should ${esc(t.one)} post?</h2>
        <p class="intro">${esc(t.ideasIntro)}</p>
        <ul class="ideas">
          ${t.ideas.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n          ')}
        </ul>${t.slug === 'tradespeople' ? `
        <p class="more"><a href="${ROOFERS_PATH}">5 Facebook posts for roofers</a> to invite quote requests, with a reply you can adapt for private messages.</p>` : ''}
      </section>

      <section id="fill-in">
        <h2>Posts to copy and fill in</h2>
        <p class="intro">Replace each highlighted part with your own facts. If you can’t fill a gap truthfully, leave that line out.</p>
        <ul class="drafts">
          ${page.drafts.map(([h, text, photo, when, check], i) => `<li>
            <h3>${esc(h)}</h3>
            <blockquote class="example-post"><p id="post-${i + 1}" tabindex="-1">${blanks(esc, text)}</p></blockquote>
            <div class="copy-row"><button data-copy="post-${i + 1}" aria-label="Copy “${esc(h)}”" hidden>Copy</button><p role="status"></p></div>
            <dl><dt>Photo</dt><dd>${esc(photo)}</dd><dt>When</dt><dd>${esc(when)}</dd><dt>Check</dt><dd>${esc(check)}</dd></dl>
          </li>`).join('\n          ')}
        </ul>
      </section>
      <p class="more">Kanosena sends the posts you’ve written at the times you pick. <a href="/#pricing">${more}</a></p>

      <section id="start">
        <h2>When should ${esc(t.one)} start posting?</h2>
        <p class="intro">Start a few weeks ahead of each busy time, while people are still deciding.</p>
        <table class="dates" role="table"><caption>When to start posting in 2027</caption>
          <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Busy time</th><th role="columnheader" scope="col">Start posting</th><th role="columnheader" scope="col">What to say</th></tr></thead>
          <tbody role="rowgroup">
            ${page.dates.map(([busy, when, start, say]) => `<tr role="row"><th role="rowheader" scope="row">${esc(busy)} <span>${esc(when)}</span></th><td role="cell" data-label="Start posting">${esc(start)}</td><td role="cell" data-label="What to say">${esc(say)}</td></tr>`).join('\n            ')}
          </tbody>
        </table>
        <p class="fine">Our suggestions for 2027, guided by how UK Google searches rose and fell from 2022 to 2025. Your own diary is the better guide.</p>
      </section>

      <section id="year">
        <h2>Your year at a glance</h2>${t.yearIntro ? `
        <p class="intro">${esc(t.yearIntro)}</p>` : ''}
        <dl class="rows">
          ${rows(esc, t.year)}
        </dl>${t.yearSrc ? `
        <p class="fine">Sources: ${t.yearSrc.map(from => `<a href="${from[1]}">${esc(from[0])}</a>`).join(', ')}.</p>` : ''}
        <p class="more"><a href="${CALENDAR_PATH}">Download the UK social media calendar for 2027</a></p>
      </section>

      <section id="rules">
        <h2>Advertising rules for ${plural}</h2>
        <p class="intro">A social media post is an advert, so the usual rules apply. These come up most in your line of work.</p>
        <ul class="rows">
          ${t.rules.map(({ h, p, src, src2, src3 }) => `<li><h3>${esc(h)}</h3><div><p>${esc(p)}</p>${[src, src2, src3].filter(Boolean).map(from => source(esc, from)).join(' ')}</div></li>`).join('\n          ')}
        </ul>
        <p class="fine">General information, checked on ${t.checked ?? checked}. It isn’t legal advice: check with the body named for your own situation.</p>
      </section>

      <section id="questions">
        <h2>Questions</h2>
        <div class="faq">
          ${t.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n          ')}
        </div>
        <p class="more">New to scheduling? See <a href="/#how">how Kanosena works</a>, or <a href="${SCHEDULE_PATH}">schedule with Meta’s free tools</a>.</p>
      </section>

      <section id="other-trades">
        <h2>More guides</h2>
        <ul class="guides">
          ${near.map(other => `<li><a href="${HUB_PATH}${other.slug}/">${esc(other.name)}</a></li>`).join('\n          ')}
          <li><a href="${HUB_PATH}">All guides</a></li>
        </ul>
      </section>
    </div>
  </div>

  ${closing}
</main>`;
}

export function hubMain(hub, { crumbs, closing, compared, accountsPath, email, esc }) {
  const photoOf = slug => exampleWeeks.find(week => week.slug === slug)?.posts.at(-1).photo;
  const picture = photo => photo ? `<img src="/photos/${photo}.webp" width="84" height="84" loading="lazy" alt="">` : '';
  const guide = ({ slug, name, short, also = [], photo = photoOf(slug) }) =>
    `<li data-find="${esc([name, short, ...also].join(' ').toLowerCase())}"><a href="${HUB_PATH}${slug}/">${picture(photo)}<div><h3>${esc(name)}</h3><p>${esc(short)}</p></div></a></li>`;
  const page = ({ path, name, short }) => `<li data-find="${esc(`${name} ${short}`.toLowerCase())}"><a href="${path}"><div><h3>${esc(name)}</h3><p>${esc(short)}</p></div></a></li>`;
  const roofing = { slug: 'roofers', photo: 'solar-and-heat-pump-installers-1', name: 'Roofers', short: 'Five Facebook posts that invite quotes, and a reply to adapt.', also: ['roofing', 'roof repairs', 'guttering'] };
  return `<main id="main">
  <div class="hero">
    <div class="wrap">
      ${crumbs}
      <h1>${hub.h1Html}</h1>
      <p class="lede">${esc(hub.lede)}</p>
      <div class="find" hidden>
        <label for="find">What do you do?</label>
        <input id="find" type="search" autocomplete="off" placeholder="Try “plumber” or “dentist”">
        <p id="found" role="status"></p>
      </div>
    </div>
  </div>

  <div class="wrap" id="guides">
    ${groups.map(group => {
      const list = trades.filter(t => t.group === group);
      return list.length ? `<section class="group">
      <h2>${esc(group)}</h2>
      <ul class="tiles">
        ${[...list, ...(group === 'Home and property' ? [roofing] : [])].map(guide).join('\n        ')}
      </ul>
    </section>` : '';
    }).join('\n    ')}

    <section class="group" id="any-trade">
      <h2>For any business</h2>
      <ul class="tiles">
        ${basics.map(page).join('\n        ')}
      </ul>
    </section>

    ${compared.length ? `<section class="group" id="compare">
      <h2>Tools and costs</h2>
      <ul class="tiles">
        ${compared.map(page).join('\n        ')}
      </ul>
    </section>
` : ''}
    <section class="group" id="not-listed">
      <h2>Can’t find yours?</h2>
      <p class="intro">You can still plan your own posts. In Calendar, choose Add Channel to connect a <a href="${accountsPath}">supported account</a>. Choose Create Post to add your text. Check the account and time, then select Schedule. Email <a href="mailto:${email}">${esc(email)}</a> and tell us what you do: it helps us choose the next guide.</p>
    </section>
  </div>

  ${closing}
</main>`;
}
