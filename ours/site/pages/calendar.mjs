// OURS (2026-12-16): the default week also works as a static illustration.
import { examples } from './channels.mjs';
import { trades } from './trades.mjs';
import { roofers } from './roofers.mjs';
import { showcase } from './showcase.mjs';

export function calendar(platforms, esc) {
  const weeks = {};
  for (const { icon } of platforms) {
    const { business, post } = examples[icon];
    weeks[icon] = {
      name: business,
      posts: [{ day: 1, time: '12:30', channel: icon, copy: post, art: '/channels/' + icon + '/example.svg' }],
    };
  }
  for (const { slug, example } of trades) {
    weeks[slug] = {
      name: example.label,
      posts: example.cards.map(({ day, time, channel, cp }, i) => ({
        day, time, channel, copy: cp, art: '/photos/' + showcase[slug].posts[i].photo + '.webp',
      })),
    };
  }
  weeks.roofers = {
    name: 'Example roofer',
    posts: roofers.examples.map(({ post }, day) => ({ day, time: '08:00', channel: 'facebook', copy: post })),
  };
  const channels = platforms.map(({ icon }) => [icon, examples[icon].name]);
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const pencil = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-5L17 3q1-1 2 0l2 2q1 1 0 2L9 19zM14 6l4 4"/></svg>';
  const first = weeks[trades[0].slug];
  return `<div class="planner" id="try" tabindex="-1" role="region" aria-labelledby="demo-title">
        <div class="demo-top"><h3 id="demo-title">Weekly calendar</h3><p><strong id="business">${esc(first.name)}</strong> · Made-up business · UK time</p></div>
        <div id="week" hidden role="group" aria-label="Add a post to a day">
          ${days.map(day => `<button><span>${day.slice(0, 3)}</span><b></b></button>`).join('\n          ')}
        </div>
        <div id="calendar">
          ${first.posts.map(({ day, time, channel, copy, art }) => `<article style="--day:${day + 1}">
            <img class="thumbnail" width="840" height="600" loading="lazy" src="${art}" alt="">
            <div><h4><span>${days[day].slice(0, 3)} · ${time}</span><img width="18" height="18" alt="" src="/platforms/${channel}.png"><span>${examples[channel].name}</span></h4>
              <p>${esc(copy)}</p></div>
            <button hidden>${pencil}</button>
          </article>`).join('\n          ')}
        </div>
        <div class="demo-actions">
          <button class="btn" id="add" hidden>Add a post</button>
          <button id="reset" hidden>Reset week</button>
          <p id="feedback" role="status"></p>
          <p class="cap">Simulation only. Nothing is sent or published.<span id="instructions" hidden> Reload to clear your edits.</span></p>
        </div>
        <noscript><p class="cap">Turn on JavaScript to edit this example week.</p></noscript>
        <dialog id="writer" aria-labelledby="edit-title" aria-describedby="local">
          <div class="demo-top"><h3 id="edit-title">Edit post</h3><button id="cancel" aria-label="Cancel">×</button></div>
          <p class="cap" id="local">Demo only. Use made-up details. Nothing leaves this page.</p>
          <label for="caption">Post text</label>
          <textarea id="caption" rows="4" maxlength="500" autocomplete="off" autocorrect="off" spellcheck="false" aria-describedby="error" required></textarea>
          <p id="error" role="alert"></p>
          <label for="channel">Channel</label>
          <select id="channel">${channels.map(([key, name]) => `<option value="${key}">${esc(name)}</option>`).join('')}</select>
          <p class="cap" id="media" hidden>For a real Instagram feed post, attach your own picture.</p>
          <div class="timing">
            <label>Day<select id="day">${days.map((day, i) => `<option value="${i}">${day}</option>`).join('')}</select></label>
            <label>UK time<input id="time" type="time" required></label>
          </div>
          <div class="demo-actions">
            <button class="btn" id="schedule">Schedule in demo</button>
            <button id="remove">Remove from week</button>
          </div>
        </dialog>
        <template id="examples">${esc(JSON.stringify(weeks))}</template>
      </div>`;
}
