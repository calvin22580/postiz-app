// OURS (2026-12-22): the example posts at the top of the homepage, by business.
// Pictures: public/photos/<name>.webp, listed with their sources in public/photos/photos.csv.
import { trades } from './trades.mjs';

// `word` finishes the headline: "Schedule a month of social media posts for …".
// A business with a guide takes its name, times and full wording from the example
// week in trades.mjs, and its later weeks from the guide's ideas. The others say
// so here. A guide that is not on the homepage needs nothing here: its example
// posts can name a `photo` and its `alt` in trades.mjs. Banks, advisers and law firms have strict advertising rules, so their
// posts never mention rates, returns, loans or the result of a case.
const showcase = {
  'restaurants-and-cafes': {
    word: 'cafés and pubs',
    posts: [
      { photo: 'buns', alt: 'A plate of cinnamon buns on a wooden table',
        copy: 'Cinnamon buns are back from today. Grab one with your coffee on the way in.' },
      { photo: 'lunch', alt: 'Two bowls of lunch and drinks on a café table',
        copy: 'We have tables free for lunch today. The kitchen is open until 3pm and you don’t need to book.' },
      { photo: 'evening', alt: 'Café windows glowing at night, with tables outside',
        copy: 'We’re open until 9pm every Friday. Come and start the weekend with us.' },
    ],
  },
  'law-firms': {
    word: 'law firms',
    posts: [
      { photo: 'signing', alt: 'A hand signing a document',
        copy: 'Buying your first home? Our plain-English guide explains what a conveyancer does at each stage.' },
      { photo: 'chambers', alt: 'A sunny office lined with bookshelves',
        copy: 'Two trainee solicitors join us this week. They start with our family and property teams.' },
      { photo: 'notebook', alt: 'An open notebook and a fountain pen',
        copy: 'Making a will? Before we meet, write down what you own and who you’d like to look after things.' },
    ],
  },
  'independent-shops': {
    word: 'shops',
    posts: [
      { photo: 'mugs', alt: 'Stoneware mugs on a shelf',
        copy: 'New on the shelf: hand-thrown stoneware mugs, £18 each.' },
      { photo: 'wrap', alt: 'Hands tying a black ribbon round a wrapped present',
        copy: 'We’re open until 8pm tonight, with free gift wrapping on everything. Pop in after work.' },
      { photo: 'candle', alt: 'A lit candle on a wooden board',
        copy: 'Looking for a present under £20? Our picks: a candle, a linen tea towel and a tin of fudge.' },
    ],
  },
  'estate-agents': {
    word: 'estate agents',
    posts: [
      { photo: 'house', alt: 'A row of brick houses with white doors',
        copy: 'Just listed: a three-bedroom terrace near the station. £325,000, freehold, EPC rating C, council tax band C.' },
      { photo: 'room', alt: 'A light living room with a tan leather sofa',
        copy: 'Letting a home in England? There’s a plain-English guide to the rules for landlords on our website.' },
      { photo: 'keys', alt: 'A hand holding house keys in a doorway',
        copy: 'Thinking about a move this year? Book a free valuation.' },
    ],
  },
  banks: {
    word: 'banks',
    posts: [
      { photo: 'phone', alt: 'Hands holding a bank card and a phone',
        copy: 'If someone rings and says they’re from your bank, hang up. Then call us on the number on the back of your card.' },
      { photo: 'library', alt: 'Inside a library reading room',
        copy: 'We’re at the library on Thursday from 10am, helping people get started with online banking. Bring your questions.' },
      { photo: 'branch', alt: 'A bright waiting area with blue chairs',
        copy: 'Our high street branch now opens on Saturday mornings, from 9am to 1pm.' },
    ],
  },
  'hair-and-beauty-salons': {
    word: 'salons',
    posts: [
      { photo: 'hair', alt: 'Long, straight red hair seen from behind',
        copy: 'Weekends fill up quickly. If you have a date coming up, book now so we can fit you in.' },
      { photo: 'voucher', alt: 'A blank card and envelope beside two white roses',
        copy: 'Gift vouchers are available in any amount, in the salon or online. An easy present for someone who deserves a treat.' },
      { photo: 'rinse', alt: 'Hair being washed at a salon basin',
        copy: 'A tip from our colourists: cooler water and a colour-safe shampoo help your colour last.' },
    ],
  },
  architects: {
    word: 'architects',
    posts: [
      { photo: 'frame', alt: 'Roof timbers going up on a new building',
        copy: 'On site this morning: the roof timbers are going up at the village hall.' },
      { photo: 'model', alt: 'A wooden scale model of a building and the land around it',
        copy: 'From drawing to model. This one goes to the client on Friday, so they can see how the building sits on the site.' },
      { photo: 'drawings', alt: 'Hands marking up a building plan with a ruler',
        copy: 'Thinking about an extension? Check whether you need planning permission before you pay for drawings.' },
    ],
  },
  tradespeople: {
    word: 'plumbers',
    posts: [
      { photo: 'boiler', alt: 'Gloved hands fitting a pipe to a radiator',
        copy: 'Radiator cold at the top? It probably needs bleeding. If that doesn’t fix it, give us a call.' },
      { photo: 'sink', alt: 'Hands working on the pipes under a sink',
        copy: 'Do you know where your stopcock is? It’s often under the kitchen sink. Finding it now saves a panic if a pipe ever bursts.' },
      { photo: 'tools', alt: 'Spanners and pliers on a workbench',
        copy: 'No heating, or a burst pipe? Our emergency number is on our website, weekends included.' },
    ],
  },
  accountants: {
    word: 'accountants',
    posts: [
      { photo: 'desk', alt: 'A calculator, papers and a laptop on a desk',
        copy: 'The online Self Assessment deadline is 31 January. Send us your records early and we’ll take it from there.' },
      { photo: 'laptop', alt: 'A laptop, a notebook and books on a table',
        copy: 'Sole trader or landlord? Making Tax Digital for Income Tax may apply to you from April 2027. We can help you get set up.' },
      { photo: 'receipt', alt: 'Hands holding a long paper receipt',
        copy: 'Take a photo of each business receipt as you go. It makes your tax return quicker.' },
    ],
  },
  'dental-practices': {
    word: 'dentists',
    posts: [
      { photo: 'surgery', alt: 'A treatment chair in a dental surgery',
        copy: 'We’re taking on new private patients for check-ups and hygiene appointments.' },
      { photo: 'toothbrush', alt: 'Two bamboo toothbrushes in a glass jar',
        copy: 'Brushing for two minutes, twice a day, with a fluoride toothpaste is one of the simplest things you can do for your teeth.' },
      { photo: 'reception', alt: 'A bright reception with blue chairs',
        copy: 'Our opening hours are on our website, with who to call if you need urgent care while we’re closed.' },
    ],
  },
  manufacturers: {
    word: 'manufacturers',
    posts: [
      { photo: 'milling', alt: 'A machine tool cutting metal',
        copy: 'The new milling machine is in. The first parts came off it this morning.' },
      { photo: 'workshop', alt: 'A worker in a hard hat beside a large machine part',
        copy: 'Four apprentices started on the shop floor this week, each with their own mentor.' },
      { photo: 'factory', alt: 'A factory floor with rows of shelving',
        copy: 'Our next open day is on the last Friday of the month. See how a part goes from drawing to finished piece.' },
    ],
  },
  'gyms-and-studios': {
    word: 'gyms',
    posts: [
      { photo: 'yoga', alt: 'Three people doing yoga in a bright studio',
        copy: 'Four spaces left in Tuesday’s 6.30pm yoga class. Beginners are welcome and we have mats.' },
      { photo: 'gym', alt: 'A rack of dumbbells in a gym',
        copy: 'Never been to a class before? One of our coaches will meet you at the door and show you round.' },
      { photo: 'coffee', alt: 'Two people with coffees at a table',
        copy: 'A few of us go for a coffee after Saturday’s 9am class. New faces are always welcome.' },
    ],
  },
  'financial-advisers': {
    word: 'financial advisers',
    posts: [
      { photo: 'meeting', alt: 'Two people going through papers at a table',
        copy: 'First meeting with us? Bring your questions and any pension letters you have. There’s nothing else to prepare.' },
      { photo: 'register', alt: 'Someone using a laptop, seen from above',
        copy: 'Before you deal with any financial firm, look it up on the FCA’s Financial Services Register. It’s free to check.' },
      { photo: 'office', alt: 'A bright office with a wooden desk',
        copy: 'We’ve moved. You’ll find us above the bakery on Mill Street, with step-free access at the back.' },
    ],
  },
  'pet-businesses': {
    word: 'dog groomers',
    posts: [
      { photo: 'groom', alt: 'A small dog on a grooming table',
        copy: 'We have a slot on Thursday at 2pm for a small or medium dog. Message us to book it.' },
      { photo: 'puppy', alt: 'A brown puppy wrapped in a white blanket',
        copy: 'A puppy’s first visit here is short. They meet us, hear the dryer and have a brush. If they’ve had enough, we stop.' },
      { photo: 'brush', alt: 'A spaniel being brushed',
        copy: 'Two minutes with a brush behind the ears each day helps to stop knots.' },
    ],
  },
  recruiters: {
    word: 'recruiters',
    posts: [
      { photo: 'interview', alt: 'Two people talking at a table, one with a clipboard',
        copy: 'Interview this week? Check the journey the night before, and take two questions to ask them.' },
      { photo: 'writing', alt: 'A hand writing notes in a meeting',
        copy: 'Hiring? Put the salary in the advert. It saves time for you and for the people applying.' },
      { photo: 'fair', alt: 'People at long tables listening to a talk',
        copy: 'We’re speaking at the college careers day today from 10am. Bring your CV and we’ll read it with you.' },
    ],
  },
  'gardeners-and-landscapers': {
    word: 'gardeners',
    posts: [
      { photo: 'lawn', alt: 'A lawn and flower borders in front of a brick house',
        copy: 'We have space for three more regular gardens on Thursdays. Send us a photo of yours.' },
      { photo: 'planting', alt: 'Gloved hands planting out seedlings',
        copy: 'Planting out seedlings? Water them well before and after. It helps the roots settle into their new soil.' },
      { photo: 'hedge', alt: 'Shears trimming a hedge',
        copy: 'We check every hedge for nests before we cut. Book now for September.' },
    ],
  },
  'photographers-and-weddings': {
    word: 'photographers',
    posts: [
      { photo: 'camera', alt: 'A photographer holding a camera to their eye',
        copy: 'If we haven’t met: I photograph relaxed weddings, then keep out of the way.' },
      { photo: 'table', alt: 'A long wedding table under strings of lights',
        copy: 'I have two Saturdays left next summer. Send me your date and venue and I’ll tell you if I’m free.' },
      { photo: 'guests', alt: 'A wedding couple under confetti, seen from behind',
        copy: 'Keep your list of group photos to eight. It leaves you more time with your guests.' },
    ],
  },
  'bnbs-and-holiday-lets': {
    word: 'guest houses',
    posts: [
      { photo: 'bluebells', alt: 'A dog on a path through a bluebell wood',
        copy: 'The bluebells are out in the woods behind us, about twenty minutes’ walk from our door.' },
      { photo: 'eggs', alt: 'Scrambled eggs on toast with salad',
        copy: 'Scrambled eggs on toast this morning, with eggs from the farm down the lane. Tell us if there’s anything you can’t eat.' },
      { photo: 'doorstep', alt: 'A brown and white dog lying on a rug',
        copy: 'Dogs are welcome in two of our rooms, and there’s a towel by the back door.' },
    ],
  },
};

const fromGuide = ({ slug, example, ideas }) => ({
  slug,
  business: example.label,
  ideas: ideas.map(([heading]) => heading),
  posts: example.cards.map(({ day, time, channel, cp, photo, alt, shot }) => ({ day, time, channel, words: cp, photo, alt, shot })),
});

export const businesses = Object.entries(showcase).map(([slug, { posts, ...own }]) => {
  const guide = trades.find(trade => trade.slug === slug);
  const week = guide && fromGuide(guide);
  return {
    slug,
    guide,
    ...week,
    ...own,
    posts: posts.map((post, i) => ({ words: post.copy, ...week?.posts[i], ...post })),
  };
});

// Every example week: the homepage's, then the guides that are not on the homepage.
export const exampleWeeks = [
  ...businesses,
  ...trades.filter(({ slug }) => !showcase[slug]).map(fromGuide),
];
