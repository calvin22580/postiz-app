// OURS (2026-12-27): the homepage's "photos in, posts scheduled" story, for
// trades and small services. Off until the photos feature is live and its words
// are approved: `node ours/site/build-pages.mjs --photos on --out <folder>`.
// The steps and button words are the app's own. Like the app, an example post
// says only what its picture shows, and the last photo is one it asks about.
export const PHOTO_CHANNELS = 'Facebook, Instagram, X, Bluesky, Telegram and Tumblr';
export const PHOTO_LIMIT = 'Up to 20 at a time, and about eight piles that size in any four weeks. Photos of the same job can share a post, and we leave out blurred ones and near copies, so you’ll often get fewer posts than photos. You can always post more photos from the calendar, with your own words.';
// On the updates page. Set it to the day the feature goes live.
export const storyUpdate = {
  date: '31/12/2026',
  iso: '2026-12-31',
  anchor: 'photos',
  title: 'Choose your photos, and Kanosena writes the posts',
  bodyHtml:
    `Choose up to 20 photos of your work and press Create and schedule. Kanosena writes the posts and puts them in your calendar, a post a day. Photos of the same job can share one. Nothing goes out before the next day, and anything it isn’t sure about waits for you. It works with ${PHOTO_CHANNELS}.`,
};

const jobs = [
  { word: 'plumbers', business: 'Example Plumbing', held: 'kitchen-and-bathroom-showrooms-1', posts: [
    ['boiler', 'Gloved hands fitting a pipe to a radiator', 'New pipework going on to this radiator. Got one that won’t warm up? Give us a shout.'],
    ['kitchen-and-bathroom-showrooms-3', 'A kitchen sink and tap in a wooden worktop', 'Sink in, tap on, worktop wiped down. What’s next on your kitchen list?'],
    ['sink', 'Hands tightening a pipe under a sink', 'Under the sink, where the real work happens. Got a drip? Send us a message.'],
    ['tools', 'Spanners and pliers on a workbench', 'Every spanner has its day. Which one can’t you do without?'],
  ] },
  { word: 'salons', business: 'Example Salon', held: 'voucher', posts: [
    ['hair', 'Long, straight red hair seen from behind', 'Long, straight and red all the way down. Who’s tempted?'],
    ['rinse', 'Hair being washed at a salon basin', 'Best seat in the salon? We think it’s this one, at the basin.'],
    ['aesthetic-clinics-3', 'White towels beside plain pots and bottles', 'Clean towels, everything lined up. When did you last treat yourself?'],
    ['aesthetic-clinics-1', 'A treatment room with a couch and a desk', 'The treatment room, clean and quiet. Fancy an hour off your feet?'],
  ] },
  { word: 'cafés', business: 'Example Café', held: 'evening', posts: [
    ['buns', 'A plate of cinnamon buns', 'Cinnamon buns, piled on the plate. First come, first served.'],
    ['eggs', 'Scrambled eggs on toast with salad leaves', 'Scrambled eggs on toast, piled high. What would you add?'],
    ['coffee', 'Two cups of coffee with latte art', 'Two coffees and a good catch-up. Who’s overdue one?'],
    ['lunch', 'Two bowls of lunch on a café table', 'Lunch for two. Who are you bringing?'],
  ] },
  { word: 'gardeners', business: 'Example Gardens', held: 'solar-and-heat-pump-installers-1', posts: [
    ['hedge', 'Shears trimming a hedge', 'Hedge getting its trim, by hand. How’s yours looking?'],
    ['planting', 'Gloved hands planting seedlings', 'Seedlings going in. Now they need water and a bit of patience.'],
    ['lawn', 'A lawn and borders in front of a brick house', 'Green lawn, borders in full colour. Who’d like theirs to look like this?'],
    ['house', 'A brick terrace with a climber across the front', 'A climber trained right across the front. Is yours due a prune?'],
  ] },
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu'];
const src = photo => `/photos/${photo}.webp`;
const icons = ['facebook', 'instagram'].map(name => `<img src="/platforms/large/${name}.png" width="22" height="22" alt="">`).join('');
const TICK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
// Only the first trade's photos load at once.
const wait = i => i ? ' loading="lazy"' : '';
const photosOf = ({ posts, held }) => [...posts.map(([photo]) => photo), held];

// The heading is for everyone until they pick another trade in the picture below it.
export const storyWords = esc => jobs.map(({ word, posts }, i) => `<em class="job"><img src="${src(posts[0][0])}" width="840" height="600" alt=""${wait(i)}>${esc(word)}</em>`).join(' ') + ' <em class="everyone">small businesses</em>';

export const storyStage = esc => `<div class="stage story">
      <fieldset class="picks"><legend>Your work</legend>
        ${jobs.map(({ word }, i) => `<label><input type="radio" name="job"${i ? '' : ' checked'}><span>${esc(word[0].toUpperCase() + word.slice(1))}</span></label>`).join('\n        ')}
      </fieldset>
      ${jobs.map((job, i) => `<div class="desk job">
        <div class="pile">
          <h2>5 photos from your phone</h2>
          <div>${photosOf(job).map(photo => `<p><img src="${src(photo)}" width="840" height="600" alt=""${wait(i)}><i>${TICK}</i></p>`).join('')}</div>
          <a class="btn" href="#posts-${i + 1}" aria-label="Create and schedule, an example">Create and schedule</a>
        </div>
        <div class="lined" id="posts-${i + 1}">
          <h2>4 posts are scheduled</h2>
          <p class="where">${icons} On Facebook and Instagram</p>
          <ol>${job.posts.map(([photo, alt, words], day) => `
            <li><img src="${src(photo)}" width="840" height="600" alt="${esc(alt)}"${wait(i)}><p class="slot"><b>${DAYS[day]}</b> 12:30</p><p>${esc(words)}</p></li>`).join('')}
          </ol>
          <p class="held"><img src="${src(job.held)}" width="840" height="600" alt=""${wait(i)}><span><b>Needs you</b> What does this photo show?</span> <u aria-hidden="true">Add a few words</u></p>
        </div>
      </div>`).join('\n      ')}
      <p class="note">Made-up businesses and posts.</p>
    </div>`;

const handset = inside => `<div class="handset" aria-hidden="true"><div>${inside}</div></div>`;
export const storySteps = esc => {
  const [job] = jobs;
  const photos = photosOf(job);
  const album = [...photos, 'solar-and-heat-pump-installers-2', 'solar-and-heat-pump-installers-1', 'kitchen-and-bathroom-showrooms-2', 'builders-3', 'garages-1', 'house', 'builders-1', 'hedge', 'milling', 'frame'];
  return `<ol class="taps" role="list">
        <li>
          <div><h3>Choose the photos</h3><p>Pick them from your phone, the same way you’d send them to a friend.</p></div>
          ${handset(`<p class="top"><span>Cancel</span><b>5 selected</b><span>Add</span></p><div class="album">${album.map((photo, i) => `<p${i < 5 ? ' class="on"' : ''}><img src="${src(photo)}" width="840" height="600" alt="" loading="lazy">${i < 5 ? `<i>${i + 1}</i>` : ''}</p>`).join('')}</div>`)}
        </li>
        <li>
          <div><h3>Press one button</h3><p>Add a few words if you want to. Kanosena writes the posts and spreads them out: every day, every other day or once a week.</p></div>
          ${handset(`<div class="sheet"><h4>5 photos</h4><div class="strip">${photos.map(photo => `<img src="${src(photo)}" width="840" height="600" alt="" loading="lazy">`).join('')}</div><p class="box">Anything to add? You can leave this empty.</p><p class="to">${icons}<span>A post a day, from your next free day</span><u>Change</u></p><span class="btn">Create and schedule</span><p class="undo">Nothing goes out before tomorrow, and you can undo it before then.</p></div>`)}
        </li>
        <li>
          <div><h3>See what’s going out</h3><p>Every post, with its day and time. Read one in full, change it in your calendar, or undo the lot.</p></div>
          ${handset(`<h4>4 posts are scheduled</h4><p class="on-both">On Facebook and Instagram</p><ul>${job.posts.map(([photo, , words], i) => `<li><img src="${src(photo)}" width="840" height="600" alt="" loading="lazy"><p><b>${DAYS[i]} 12:30</b>${esc(words)}</p></li>`).join('')}</ul><p class="all">Undo all</p>`)}
        </li>
      </ol>`;
};

// The two of our four promises that change once Kanosena can write the posts.
export const storyFacts = ([, , ...rest]) => [
  ['You press the button', 'Nothing is scheduled until you do. You can change or cancel a post any time before it goes out.'],
  ['Read it through', 'AI writes the posts from your photos and the words you add. Check them before they go out, above all any prices, dates and offers.'],
  ...rest,
];
