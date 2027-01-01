// OURS (2026-12-27): the homepage's "photos in, posts scheduled" story, for
// trades and small services. Off until the photos feature is live and its words
// are approved: `node ours/site/build-pages.mjs --photos on --out <folder>`.
// The steps and button words are the app's own. Like the app, an example post
// says only what its picture shows, in the plain voice the app writes in, and
// the last photo is one it asks about.
export const PHOTO_CHANNELS = 'Facebook, Instagram, Threads, X, Bluesky, Telegram and Tumblr';
export const PHOTO_LIMIT = 'Up to 20 at a time, and about eight piles that size in any four weeks. Photos of the same job can share a post, and we leave out blurred ones and near copies, so you’ll often get fewer posts than photos. You can always post more photos from the calendar, with your own words.';
// On the updates page, dated the day the feature goes live.
export const storyUpdate = {
  date: '29/12/2026',
  iso: '2026-12-29',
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
// More for the pages our adverts open. Their visitors come from any trade.
// Photos and words only. A new one also needs its line in public/start.css.
export const moreJobs = [
  { word: 'builders', business: 'Example Builders', held: 'house', ask: ['A house number or address can be read in this photo. Are you happy to show it?', 'Schedule'], posts: [
    ['frame', 'A new timber roof frame, open to the sky', 'Roof timbers up, sky still showing. This is the last time you’ll see all of them.'],
    ['builders-1', 'A trench beside a house with timber boards held in place', 'Boards in, braced and lined up. The part nobody sees is the part that has to be right.'],
    ['builders-3', 'A tape measure on a set of house plans', 'Plans out, tape on top. Thinking about more room? Send us a message.'],
    ['builders-2', 'A dug trench with a spade and loose bricks beside it', 'Down we go. Everything above ground starts with a hole like this one.'],
  ] },
  { word: 'pubs', business: 'Example Arms', held: 'evening', ask: WHAT, posts: [
    ['pubs-2', 'A thick slice of pie with vegetables on a plate', 'Pie, cut thick, with veg on the side. Gravy over the top or in a jug?'],
    ['pubs-1', 'A pint on a round table by the window', 'One pint, one table by the window. The other chairs are for whoever you bring.'],
    ['pubs-3', 'A white dog asleep on a wooden floor', 'Somebody has found the best spot on the floor. Tag a friend who’d do the same.'],
    ['lunch', 'Two bowls of lunch on a table', 'Lunch for two, with something cold to drink. Who are you bringing?'],
  ] },
  { word: 'classes', business: 'Example Classes', held: 'notebook', ask: WHAT, posts: [
    ['childrens-classes-1', 'An empty swimming pool with lane ropes', 'The pool before anyone gets in. Do you jump, or go in a toe at a time?'],
    ['childrens-classes-2', 'Three coloured rings at the edge of a pool', 'Red, blue and green, ready at the side. Which would you dive for first?'],
    ['yoga', 'Three people on yoga mats with their arms raised', 'Arms up, palms together, eyes on the window. Message us if you’d like to join in.'],
    ['childrens-classes-3', 'Pink swimming goggles on a pink towel', 'Goggles, towel, hat. That’s the bag packed.'],
  ] },
  { word: 'shops', business: 'Example Gifts', held: 'visitor-attractions-1', ask: WHAT, posts: [
    ['mugs', 'Stoneware mugs lined up on a shelf', 'Mugs, all lined up on the shelf. Are you a big mug person or a small one?'],
    ['candle', 'A lit candle in a glass on a wooden board', 'A candle in its own glass, lit for the photo. Trim the wick before each burn and it smokes less.'],
    ['wrap', 'Hands tying a black ribbon round a gift', 'Brown paper, black ribbon. We’re just tying the bow on this one.'],
    ['toothbrush', 'Wooden toothbrushes in a glass jar', 'Wooden toothbrushes in a jar by the basin. A small swap that looks good on the shelf.'],
  ] },
  { word: 'dog groomers', business: 'Example Grooming', held: 'vets-1', ask: WHAT, posts: [
    ['brush', 'A spaniel having its ears brushed', 'Brushing out the ears. On a spaniel, this is where the knots like to hide.'],
    ['groom', 'A small fluffy dog on a grooming table', 'Up on the table and keeping an eye on us. Does yours stand this still?'],
    ['puppy', 'A brown puppy wrapped in a white towel', 'Brown puppy, white towel. Start them young and the brush is no big deal later.'],
    ['doorstep', 'A brown and white dog resting its chin on the floor', 'Chin down, eyes open. Somebody is listening for the biscuit tin.'],
  ] },
  { word: 'garages', business: 'Example Garage', held: 'car-dealers-2', ask: WHAT, posts: [
    ['garages-1', 'A gloved hand at a brake disc and caliper', 'Brake caliper, close up. It squeezes the pads against the disc each time you press the pedal.'],
    ['garages-3', 'The tread of a car tyre', 'Put a 20p in your tread. If you can see its outer rim, it’s time to get the tyre checked.'],
    ['garages-2', 'A car raised on a workshop lift', 'Up in the air, where we can see underneath. When did yours last have a look?'],
    ['car-dealers-1', 'The front corner of a blue car with a scuffed bumper', 'A scuffed corner on this bumper. Got one like it? Send us a photo.'],
  ] },
  { word: 'guest houses', business: 'Example House', held: 'bed-and-furniture-shops-3', ask: WHAT, posts: [
    ['bed-and-furniture-shops-2', 'A made-up double bed with a lamp and a chair beside it', 'Bed made, lamp on one side, chair on the other. Message us to ask about dates.'],
    ['eggs', 'Scrambled eggs on toast with salad leaves', 'Scrambled eggs on toast. Are you up early for breakfast, or the last one down?'],
    ['room', 'A leather sofa between two tall windows', 'A sofa between two tall windows. Good for a book, better for a nap.'],
    ['bluebells', 'A path through a wood full of bluebells', 'Bluebells on both sides of the path. Would you walk it before breakfast or after?'],
  ] },
];
const named = word => [...jobs, ...moreJobs].find(job => job.word === word);
export const advertJobs = ['plumbers', 'builders', 'salons', 'cafés', 'pubs', 'shops', 'classes', 'dog groomers', 'gardeners', 'garages', 'guest houses'].map(named);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu'];
// The app's usual times, for Facebook and then Instagram
const TIMES = '12:30 and 18:30';
const src = photo => `/photos/${photo}.webp`;
const icons = ['facebook', 'instagram'].map(name => `<img src="/platforms/large/${name}.png" width="22" height="22" alt="">`).join('');
const TICK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
// Only the first trade's photos load at once.
const wait = i => i ? ' loading="lazy"' : '';
const photosOf = ({ posts, held }) => [...posts.map(([photo]) => photo), held];

// The heading is for everyone until they pick another trade in the picture below it.
export const storyWords = esc => jobs.map(({ word, posts }, i) => `<em class="job"><img src="${src(posts[0][0])}" width="840" height="600" alt=""${wait(i)}>${esc(word)}</em>`).join(' ') + ' <em class="everyone">small businesses</em>';

export const storyStage = (esc, shown = jobs, left = '') => `<div class="stage story">
      <fieldset class="picks"><legend>Your work</legend>
        ${shown.map(({ word }, i) => `<label><input type="radio" name="job" value="${esc(word)}"${i ? '' : ' checked'}><span>${esc(word[0].toUpperCase() + word.slice(1))}</span></label>`).join('\n        ')}
      </fieldset>
      ${shown.map((job, i) => `<div class="desk job">
        <div class="pile">
          <h2>5 photos from your phone</h2>
          <div>${photosOf(job).map(photo => `<p><img src="${src(photo)}" width="840" height="600" alt=""${wait(i)}><i>${TICK}</i></p>`).join('')}</div>
          <a class="btn" href="#posts-${i + 1}" aria-label="Create and schedule, an example">Create and schedule</a>
        </div>
        <div class="lined" id="posts-${i + 1}">
          <h2>4 posts are scheduled</h2>
          <p class="where">${icons} On Facebook and Instagram${left}</p>
          <ol>${job.posts.map(([photo, alt, words], day) => `
            <li><img src="${src(photo)}" width="840" height="600" alt="${esc(alt)}"${wait(i)}><p class="slot"><b>${DAYS[day]}</b> ${TIMES}</p><p>${esc(words)}</p></li>`).join('')}
          </ol>
          <p class="held"><img src="${src(job.held)}" width="840" height="600" alt=""${wait(i)}><span><b>Needs you</b> ${esc(job.ask[0])}</span> <u aria-hidden="true">${esc(job.ask[1])}</u></p>
        </div>
      </div>`).join('\n      ')}
      <p class="note">Made-up businesses and posts.</p>
    </div>`;

// On a phone the picture above starts below the first screen, so one of its posts
// goes under the headline too. It is there to look at: the picture has the same words.
export const storyPeek = (esc, shown) => `
      <div class="peek" aria-hidden="true">${shown.map(({ posts: [[photo, , words]] }, i) => `<div class="for"><p><img src="${src(photo)}" width="840" height="600" alt=""${wait(i)}><span><b>Example post ${icons}</b>${esc(words)}</span></p></div>`).join('')}</div>`;

const handset = inside => `<div class="handset" aria-hidden="true"><div>${inside}</div></div>`;
export const storySteps = (esc, job = jobs[0]) => {
  const photos = photosOf(job);
  const album = [...new Set([...photos, 'solar-and-heat-pump-installers-2', 'solar-and-heat-pump-installers-1', 'kitchen-and-bathroom-showrooms-2', 'builders-3', 'garages-1', 'house', 'builders-1', 'hedge', 'milling', 'frame', 'lawn', 'mugs', 'coffee', 'tools'])].slice(0, 15);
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
          ${handset(`<h4>4 posts are scheduled</h4><p class="on-both">On Facebook and Instagram</p><ul>${job.posts.map(([photo, , words], i) => `<li><img src="${src(photo)}" width="840" height="600" alt="" loading="lazy"><p><b>${DAYS[i]} ${TIMES}</b>${esc(words)}</p></li>`).join('')}</ul><p class="all">Undo all</p>`)}
        </li>
      </ol>`;
};

// The two of our four promises that change once Kanosena can write the posts.
export const storyFacts = ([, , ...rest]) => [
  ['You press the button', 'Nothing is scheduled until you do. You can change or cancel a post any time before it goes out.'],
  ['Read it through', 'AI writes the posts from your photos and the words you add. Check them before they go out, above all any prices, dates and offers.'],
  ...rest,
];
