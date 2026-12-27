// OURS (2026-12-27): the homepage's "photos in, posts scheduled" story, for
// trades and small services. Off until the photos feature is live and its words
// are approved: `node ours/site/build-pages.mjs --photos on --out <folder>`.
// The steps and button words are the app's own. Like the app, an example post
// says only what its picture shows, and the last photo is one it asks about.
const jobs = [
  { word: 'plumbers', business: 'Example Plumbing', held: 'kitchen-and-bathroom-showrooms-1', posts: [
    ['boiler', 'Gloved hands fitting a pipe to a radiator', 'New pipework going on to this radiator. Got one that won’t warm up? Send us a message.'],
    ['kitchen-and-bathroom-showrooms-3', 'A kitchen sink and tap in a wooden worktop', 'Sink in, tap on, worktop wiped down. That’s how we like to leave a kitchen.'],
    ['solar-and-heat-pump-installers-2', 'A heat pump outside a white wall', 'A heat pump in place outside. Thinking about one? Ask us what’s involved.'],
    ['tools', 'Spanners and pliers on a workbench', 'Every spanner has its day. Which one can’t you do without?'],
  ] },
  { word: 'builders', business: 'Example Builders', held: 'builders-2', posts: [
    ['frame', 'A new timber roof frame', 'The roof frame is up. You can finally see the shape of it.'],
    ['builders-1', 'A trench ready for foundations', 'The bit nobody sees once it’s finished: the trench, dug and shuttered.'],
    ['builders-3', 'A tape measure on a floor plan', 'Every job starts here. Planning some work? Send us your drawings.'],
    ['kitchen-and-bathroom-showrooms-1', 'An open kitchen drawer full of pans', 'Deep drawers for the pans. Small thing, big difference.'],
  ] },
  { word: 'gardeners', business: 'Example Gardens', held: 'solar-and-heat-pump-installers-1', posts: [
    ['hedge', 'Shears trimming a hedge', 'Hedge getting its trim. Straight lines, by hand.'],
    ['planting', 'Gloved hands planting seedlings', 'Seedlings going in. Now they need water and a bit of patience.'],
    ['lawn', 'A lawn and borders in front of a brick house', 'Lawn cut, borders tidy. Who’d like theirs to look like this?'],
    ['house', 'A brick terrace with a climber across the front', 'A climber trained right across the front. Is yours due a prune?'],
  ] },
  { word: 'cafés', business: 'Example Café', held: 'evening', posts: [
    ['buns', 'A plate of cinnamon buns', 'Cinnamon buns on the counter. First come, first served.'],
    ['eggs', 'Scrambled eggs on toast with salad leaves', 'Scrambled eggs on toast, piled high. What would you add?'],
    ['coffee', 'Two cups of coffee with latte art', 'Two coffees and a good catch-up. Who are you bringing?'],
    ['lunch', 'Two bowls of lunch on a café table', 'Lunch for two, by the look of it. See you at the table.'],
  ] },
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu'];
const src = photo => `/photos/${photo}.webp`;
const icons = ['facebook', 'instagram'].map(name => `<img src="/platforms/large/${name}.png" width="22" height="22" alt="">`).join('');
const TICK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const photosOf = ({ posts, held }) => [...posts.map(([photo]) => photo), held];

export const storyWords = esc => jobs.map(({ word, posts }) => `<em class="job"><img src="${src(posts[0][0])}" width="840" height="600" alt="">${esc(word)}</em>`).join('');

export const storyStage = esc => `<div class="stage story">
      <fieldset class="picks"><legend>Your work</legend>
        ${jobs.map(({ word }, i) => `<label><input type="radio" name="job"${i ? '' : ' checked'}><span>${esc(word[0].toUpperCase() + word.slice(1))}</span></label>`).join('\n        ')}
      </fieldset>
      ${jobs.map(job => `<div class="desk job">
        <div class="pile">
          <h2>5 photos from today</h2>
          <div>${photosOf(job).map(photo => `<p><img src="${src(photo)}" width="840" height="600" alt=""><i>${TICK}</i></p>`).join('')}</div>
          <span class="btn" aria-hidden="true">Create and schedule</span>
        </div>
        <div class="lined">
          <h2>4 posts are scheduled</h2>
          <ol>${job.posts.map(([photo, alt, words], i) => `
            <li><img src="${src(photo)}" width="840" height="600" alt="${esc(alt)}"><p class="slot"><b>${DAYS[i]}</b> 09:00<span>${icons}</span></p><p>${esc(words)}</p></li>`).join('')}
          </ol>
          <p class="held"><img src="${src(job.held)}" width="840" height="600" alt=""><span><b>One needs you.</b> Is this your work? We weren’t sure what to say.</span> <u aria-hidden="true">Add a few words</u></p>
        </div>
      </div>`).join('\n      ')}
      <p class="note">Made-up businesses and posts.</p>
    </div>`;

const handset = inside => `<div class="handset" aria-hidden="true"><div>${inside}</div></div>`;
export const storySteps = esc => {
  const [job] = jobs;
  const photos = photosOf(job);
  const album = [...photos, 'sink', 'solar-and-heat-pump-installers-1', 'kitchen-and-bathroom-showrooms-2', 'builders-3', 'garages-1', 'house', 'builders-1', 'hedge', 'milling', 'frame'];
  return `<ol class="taps" role="list" tabindex="0" aria-label="How it works">
        <li>
          <div><h3>Choose the photos</h3><p>Pick them from your phone, the same way you’d send them to a friend.</p></div>
          ${handset(`<p class="top"><span>Cancel</span><b>5 selected</b><span>Add</span></p><div class="album">${album.map((photo, i) => `<p${i < 5 ? ' class="on"' : ''}><img src="${src(photo)}" width="840" height="600" alt="" loading="lazy">${i < 5 ? `<i>${i + 1}</i>` : ''}</p>`).join('')}</div>`)}
        </li>
        <li>
          <div><h3>Press one button</h3><p>Add a few words if you want to. Kanosena writes the posts and finds each one a day.</p></div>
          ${handset(`<div class="sheet"><h4>5 photos</h4><div class="strip">${photos.map(photo => `<img src="${src(photo)}" width="840" height="600" alt="" loading="lazy">`).join('')}</div><p class="box">Anything to add? You can leave this empty.</p><p class="to">${icons}<span>Daily, from tomorrow</span><u>Change</u></p><span class="btn">Create and schedule</span><p class="undo">You can undo it before they go out.</p></div>`)}
        </li>
        <li>
          <div><h3>See what’s going out</h3><p>Every post, with its day, time and accounts. Change one, or undo the lot.</p></div>
          ${handset(`<h4>4 posts are scheduled</h4><p class="on-both">On Facebook and Instagram</p><ul>${job.posts.map(([photo, , words], i) => `<li><img src="${src(photo)}" width="840" height="600" alt="" loading="lazy"><p><b>${DAYS[i]} 09:00</b>${esc(words)}</p></li>`).join('')}</ul><p class="all">Undo all</p>`)}
        </li>
      </ol>`;
};
