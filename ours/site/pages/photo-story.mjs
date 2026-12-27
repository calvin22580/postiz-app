// OURS (2026-12-27): the homepage's "photos in, posts scheduled" story, for
// trades and small services. Off until the photos feature is live and its words
// are approved: `node ours/site/build-pages.mjs --photos on --out <folder>`.
// The steps and button words are the app's own. Like the app, an example post
// says only what its picture shows, in the plain voice the app writes in, and
// the last photo is one it asks about.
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

const WHAT = ['What does this photo show?', 'Add a few words'];
const jobs = [
  { word: 'plumbers', business: 'Example Plumbing', held: 'kitchen-and-bathroom-showrooms-1', ask: WHAT, posts: [
    ['boiler', 'Gloved hands fitting a pipe to a radiator', 'We’re fitting the pipe to this radiator on the bench. Need one swapping? Send us a message.'],
    ['kitchen-and-bathroom-showrooms-3', 'A kitchen sink and tap in a wooden worktop', 'We fitted this sink and tap. The tall spout leaves room for a big pan underneath.'],
    ['sink', 'Hands tightening a pipe under a sink', 'The bend under your sink holds water on purpose. It keeps the smell of the drain out.'],
    ['tools', 'Spanners and pliers on a workbench', 'A ratchet tightens a nut without coming off it at each turn. Handy where a hand barely fits.'],
  ] },
  { word: 'salons', business: 'Example Salon', held: 'voucher', ask: WHAT, posts: [
    ['hair', 'Long, straight red hair seen from behind', 'Red at the top, copper by the ends. We cut this one straight across.'],
    ['rinse', 'Hair being washed at a salon basin', 'The ends are the oldest hair on your head. Here they are getting some care at the basin.'],
    ['aesthetic-clinics-3', 'White towels beside plain pots and bottles', 'Towels folded, creams lined up. Do you like a chat in the chair, or a bit of quiet?'],
    ['aesthetic-clinics-1', 'A treatment room with a couch and a desk', 'This is our treatment room: a couch, a desk and blinds that close. Message us to book.'],
  ] },
  { word: 'cafés', business: 'Example Café', held: 'evening', ask: WHAT, posts: [
    ['buns', 'A plate of cinnamon buns', 'Cinnamon buns. The swirl in the middle stays the softest, so save it for last.'],
    ['eggs', 'Scrambled eggs on toast with salad leaves', 'Scrambled eggs, right to the edge of the toast. Avocado on the side, or on top?'],
    ['coffee', 'Two cups of coffee with latte art', 'Two coffees, each with a leaf poured on top. Do you stir yours in or drink round it?'],
    ['lunch', 'Two bowls of lunch on a café table', 'Lunch for two, with something cold to drink. Who are you bringing?'],
  ] },
  { word: 'gardeners', business: 'Example Gardens', held: 'house', ask: ['A house number or address can be read in this photo. Are you happy to show it?', 'Schedule'], posts: [
    ['hedge', 'Shears trimming a hedge', 'We’re trimming this hedge with hand shears. A clean cut means fewer brown edges.'],
    ['planting', 'Gloved hands planting seedlings', 'Young plants going in, roots and all. They want a good water straight after.'],
    ['lawn', 'A lawn and borders in front of a brick house', 'Lawn cut, borders full. If you could only keep one, would it be the grass or the flowers?'],
    ['solar-and-heat-pump-installers-2', 'Two small conifers beside a white wall', 'Evergreens by the wall, so it’s green here in January too. Want some? Send us a message.'],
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
          <p class="held"><img src="${src(job.held)}" width="840" height="600" alt=""${wait(i)}><span><b>Needs you</b> ${esc(job.ask[0])}</span> <u aria-hidden="true">${esc(job.ask[1])}</u></p>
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
