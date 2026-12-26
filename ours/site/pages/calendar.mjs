// OURS (2026-12-16): the default week also works as a static illustration.
import { examples } from './channels.mjs';
import { months } from './months.mjs';
import { roofers } from './roofers.mjs';
import { businesses, exampleWeeks } from './showcase.mjs';

// Weeks 2 to 4 of the example month: day, time and, for a guide with no month of
// its own in months.mjs, the network its six ideas and three that suit anyone go to.
const later = [
  [1, 0, '12:00', 'facebook'], [1, 2, '17:00', 'instagram'], [1, 4, '09:00', 'instagram'],
  [2, 1, '08:30', 'facebook'], [2, 3, '12:30', 'instagram'], [2, 4, '16:00', 'facebook'],
  [3, 0, '09:00', 'instagram'], [3, 2, '12:00', 'facebook'], [3, 5, '10:00', 'instagram'],
];
const laterPosts = (slug, [a, b, c, d, e, f]) =>
  (months[slug] ?? [a, b, 'Photo of the week', c, d, 'A question we often get', e, f, 'What’s on next month'].map(copy => [copy]))
    .map(([copy, photo], i) => {
      const [week, day, time, network] = later[i];
      const channel = !months[slug] ? network : photo ? 'instagram' : 'facebook';
      return { week, day, time, channel, copy, art: photo && '/photos/' + photo + '.webp' };
    });

// Where a post's first thought ends: a day in the calendar has room for no more.
const SHORTEN = [/^.{8,44}?(?:[?!](?=\s|$)|(?=[.:](?:\s|$)))/, /^.{14,40}?(?=,\s)/, /^.{16,40}(?<! is)(?= (?:and|but|so|for|to|before|after|when|that|which|is|on|in|at|from) )/];
const cut = (copy) => SHORTEN.map(end => end.exec(copy)?.[0].length).find(Boolean) ?? copy.length;

function exampleMonths(platforms) {
  const weeks = {};
  for (const { icon } of platforms) {
    const { business, post, photo } = examples[icon];
    weeks[icon] = {
      name: business,
      posts: [{ day: 1, time: '12:30', channel: icon, copy: post, art: photo && '/photos/' + photo + '.webp' }],
    };
  }
  for (const { slug, business, ideas, posts } of exampleWeeks) {
    weeks[slug] = {
      name: business,
      posts: [
        ...posts.map(({ day, time, channel, words, photo }) => ({ day, time, channel, copy: words, art: photo && '/photos/' + photo + '.webp' })),
        ...laterPosts(slug, ideas),
      ],
    };
  }
  weeks.roofers = {
    name: 'Example roofer',
    posts: roofers.examples.map(({ post }, day) => ({ day, time: '08:00', channel: 'facebook', copy: post })),
  };
  for (const { posts } of Object.values(weeks)) for (const post of posts) post.cut = cut(post.copy);
  return weeks;
}

const onHomepage = new Set(businesses.map(({ slug }) => slug));
// The month the last block of a page has on its phone.
export const monthOf = (platforms, slug) => exampleMonths(platforms)[slug] ?? exampleMonths(platforms)[businesses[0].slug];
// The months the homepage never shows by itself, fetched when a guide links to one.
export const otherMonths = platforms => Object.fromEntries(Object.entries(exampleMonths(platforms)).filter(([slug]) => !onHomepage.has(slug)));

export function calendar(platforms, esc) {
  const weeks = Object.fromEntries(Object.entries(exampleMonths(platforms)).filter(([slug]) => onHomepage.has(slug)));
  const channels = platforms.map(({ icon }) => [icon, examples[icon].name]);
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const pencil = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-5L17 3q1-1 2 0l2 2q1 1 0 2L9 19zM14 6l4 4"/></svg>';
  const first = weeks[businesses[0].slug];
  const card = ({ day, time, channel, copy, cut, art }) => `<article${art ? '' : ' class="words"'} style="--day:${day + 1}">${art ? `
            <img class="thumbnail" width="840" height="600" loading="lazy" src="${art}" alt="">` : ''}
            <div><h3><span><i>${days[day].slice(0, 3)} · </i>${time}</span><img width="18" height="18" alt="" src="/platforms/large/${channel}.png"><span>${examples[channel].name}</span></h3>
              <p>${esc(copy.slice(0, cut))}<span>${esc(copy.slice(cut))}</span></p></div>
            <button hidden>${pencil}</button>
          </article>`;
  return `<div class="planner" id="try" tabindex="-1" role="region" aria-labelledby="demo-title">
        <div class="demo-top"><h2 id="demo-title">Your month</h2><p><strong id="business">${esc(first.name)}</strong> · Made-up business · UK time</p>
          <button id="reset" hidden>Reset month</button>
          <button class="btn-line" id="add" hidden>Add a post</button></div>
        <div id="week" hidden role="group" aria-label="Add a post to a day">
          ${days.map(day => `<button><span>${day.slice(0, 3)}</span> <b></b></button>`).join('\n          ')}
        </div>
        <div class="weeks">
          <h3 class="week-no">Week 1</h3>
          <div id="calendar">
          ${first.posts.filter(({ week }) => !week).map(card).join('\n          ')}
          </div>
        </div>
        <div id="later" class="weeks">
          ${[1, 2, 3].map(at => `<h3 class="week-no">Week ${at + 1}</h3>
          <div>${first.posts.filter(({ week }) => week === at).map(card).join('')}</div>`).join('\n          ')}
        </div>
        <button id="whole" hidden>Show the whole month</button>
        <div class="demo-actions">
          <p id="feedback" role="status"></p>
          <p class="cap">Example posts for a made-up business. Simulation only. Nothing is sent or published.<span id="instructions" hidden> Reload to clear your edits.</span></p>
        </div>
        <noscript><p class="cap">Turn on JavaScript to edit this example month.</p></noscript>
        <dialog id="writer" aria-labelledby="edit-title" aria-describedby="local">
          <div class="demo-top"><h3 id="edit-title">Edit post</h3><button id="cancel" aria-label="Cancel">×</button></div>
          <p class="cap" id="local">Demo only. Use made-up details. Nothing leaves this page.</p>
          <label for="caption">Post text</label>
          <textarea id="caption" rows="4" maxlength="500" autocomplete="off" autocorrect="off" spellcheck="false" aria-describedby="no-text" required></textarea>
          <p id="no-text" role="alert"></p>
          <fieldset id="channels"><legend>Accounts</legend>
            ${channels.map(([key, name]) => `<label><input type="checkbox" value="${key}" aria-describedby="error"><img width="20" height="20" loading="lazy" alt="" src="/platforms/large/${key}.png"><span>${esc(name)}</span></label>`).join('\n            ')}
          </fieldset>
          <p class="cap" id="media" hidden>For a real Instagram feed post, attach your own picture.</p>
          <p id="error" role="alert"></p>
          <div class="timing">
            <label>Day<select id="day">${days.map((day, i) => `<option value="${i}">${day}</option>`).join('')}</select></label>
            <label>Week<select id="in-week">${[1, 2, 3, 4].map((week, i) => `<option value="${i}">${week}</option>`).join('')}</select></label>
            <label>UK time<input id="time" type="time" required></label>
          </div>
          <div class="demo-actions">
            <button class="btn" id="schedule">Schedule in demo</button>
            <button id="remove">Remove post</button>
          </div>
        </dialog>
        <template id="examples">${esc(JSON.stringify(weeks))}</template>
      </div>`;
}
