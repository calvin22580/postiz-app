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
      { photo: 'buns', alt: 'Cinnamon buns on a café counter',
        copy: 'Cinnamon buns are on the counter from today. Grab one with your coffee on the way in.' },
      { photo: 'lunch', alt: 'A table by the window laid with two plates of lunch',
        copy: 'We have tables free for lunch today. The kitchen is open until 3pm and you don’t need to book.' },
      { photo: 'evening', alt: 'A café lit up in the evening',
        copy: 'We’re open until 9pm every Friday. Come and start the weekend with us.' },
    ],
  },
  'law-firms': {
    word: 'law firms',
    business: 'Example law firm',
    ideas: ['Meet the solicitors', 'What a first meeting is like', 'What our fees cover', 'A legal term explained', 'Community news', 'Office hours'],
    posts: [
      { day: 0, time: '08:30', channel: 'facebook', photo: 'signing', alt: 'A hand signing a document',
        copy: 'Buying your first home? Our plain-English guide explains what a conveyancer does at each stage.' },
      { day: 2, time: '12:00', channel: 'instagram', photo: 'chambers', alt: 'A law office with bookshelves',
        copy: 'Two trainee solicitors join us this week. They start with our family and property teams.' },
      { day: 4, time: '16:00', channel: 'facebook', photo: 'notebook', alt: 'An open notebook and a fountain pen',
        copy: 'Making a will? Before we meet, write down what you own and who you’d like to look after things.' },
    ],
  },
  'independent-shops': {
    word: 'shops',
    posts: [
      { photo: 'mugs', alt: 'Three stoneware mugs on a shelf',
        copy: 'New on the shelf: hand-thrown stoneware mugs in three colours, £18 each.' },
      { photo: 'wrap', alt: 'Hands tying string round a wrapped present',
        copy: 'We’re open until 8pm tonight, with free gift wrapping on everything. Pop in after work.' },
      { photo: 'candle', alt: 'A candle beside a folded linen cloth',
        copy: 'Looking for a present under £20? Our picks: a candle, a linen tea towel and a tin of fudge.' },
    ],
  },
  'estate-agents': {
    word: 'estate agents',
    posts: [
      { photo: 'house', alt: 'A brick house seen from the street',
        copy: 'Just listed: a three-bedroom semi near the station. £325,000, freehold, EPC rating C, council tax band C.' },
      { photo: 'room', alt: 'An empty, sunlit living room',
        copy: 'Letting a home in England? There’s a plain-English guide to the rules for landlords on our website.' },
      { photo: 'keys', alt: 'A hand holding keys in front of a blue door',
        copy: 'Thinking about a move this year? Book a free valuation.' },
    ],
  },
  banks: {
    word: 'banks',
    business: 'Example bank',
    ideas: ['Branch opening hours', 'Spotting a scam', 'Meet the branch team', 'Help with the app', 'In the community', 'Planned maintenance'],
    posts: [
      { day: 0, time: '09:00', channel: 'facebook', photo: 'phone', alt: 'A hand holding a phone',
        copy: 'If someone rings and says they’re from your bank, hang up. Then call us on the number on the back of your card.' },
      { day: 2, time: '12:30', channel: 'facebook', photo: 'library', alt: 'Inside a public library',
        copy: 'We’re at the library on Thursday from 10am, helping people get started with online banking. Bring your questions.' },
      { day: 4, time: '16:00', channel: 'instagram', photo: 'highstreet', alt: 'A stone building on a high street',
        copy: 'Our high street branch now opens on Saturday mornings, from 9am to 1pm.' },
    ],
  },
  'hair-and-beauty-salons': {
    word: 'salons',
    posts: [
      { photo: 'hair', alt: 'Long wavy hair seen from behind in a salon chair',
        copy: 'Weekends fill up quickly. If you have a date coming up, book now so we can fit you in.' },
      { photo: 'voucher', alt: 'A gift envelope tied with string on a salon shelf',
        copy: 'Gift vouchers are available in any amount, in the salon or online. An easy present for someone who deserves a treat.' },
      { photo: 'rinse', alt: 'Hair being rinsed at a salon basin',
        copy: 'A tip from our colourists: cooler water and a colour-safe shampoo help your colour last.' },
    ],
  },
  architects: {
    word: 'architects',
    business: 'Example architecture practice',
    ideas: ['A finished project', 'Meet the practice', 'How a project runs', 'A detail we like', 'Site visit', 'Materials, up close'],
    posts: [
      { day: 0, time: '08:30', channel: 'instagram', photo: 'frame', alt: 'A timber building frame going up',
        copy: 'On site this morning: the timber frame is going up at the village hall.' },
      { day: 2, time: '12:00', channel: 'instagram', photo: 'model', alt: 'An architect’s scale model',
        copy: 'From drawing to model. This one goes to the client on Friday, with the roof loose so they can look inside.' },
      { day: 4, time: '16:00', channel: 'facebook', photo: 'drawings', alt: 'Building drawings with a pencil',
        copy: 'Thinking about an extension? Check whether you need planning permission before you pay for drawings.' },
    ],
  },
  tradespeople: {
    word: 'plumbers',
    posts: [
      { photo: 'boiler', alt: 'Gloved hands working on the pipes under a boiler',
        copy: 'Is your boiler due a service? We have slots this month, so give us a call to book yours.' },
      { photo: 'sink', alt: 'Hands working on the pipes under a sink',
        copy: 'Do you know where your stopcock is? It’s often under the kitchen sink. Finding it now saves a panic if a pipe ever bursts.' },
      { photo: 'tools', alt: 'Tools ready for a job',
        copy: 'No heating, or a burst pipe? Our emergency number is on our website, weekends included.' },
    ],
  },
  accountants: {
    word: 'accountants',
    posts: [
      { photo: 'desk', alt: 'A tidy desk with a stack of papers and a lamp',
        copy: 'The online Self Assessment deadline is 31 January. Send us your records early and we’ll take it from there.' },
      { photo: 'laptop', alt: 'A laptop and an open notebook on a kitchen table',
        copy: 'Sole trader or landlord? Making Tax Digital for Income Tax may apply to you from April 2027. We can help you get set up.' },
      { photo: 'receipt', alt: 'A hand photographing a receipt with a phone',
        copy: 'Take a photo of each business receipt as you go. It makes your tax return quicker.' },
    ],
  },
  'dental-practices': {
    word: 'dentists',
    posts: [
      { photo: 'surgery', alt: 'A bright dental surgery',
        copy: 'We’re taking on new private patients for check-ups and hygiene appointments.' },
      { photo: 'toothbrush', alt: 'Toothbrushes in a glass',
        copy: 'Brushing for two minutes, twice a day, with a fluoride toothpaste is one of the simplest things you can do for your teeth.' },
      { photo: 'reception', alt: 'A bright reception area',
        copy: 'Our opening hours are on our website, with who to call if you need urgent care while we’re closed.' },
    ],
  },
  manufacturers: {
    word: 'manufacturers',
    business: 'Example manufacturer',
    ideas: ['On the shop floor', 'Meet the engineers', 'How it’s made', 'Jobs and apprenticeships', 'A new part', 'Where we’re exhibiting'],
    posts: [
      { day: 0, time: '07:30', channel: 'facebook', photo: 'milling', alt: 'A milling machine cutting metal',
        copy: 'The new milling machine is in. The first parts came off it this morning.' },
      { day: 2, time: '12:00', channel: 'instagram', photo: 'workshop', alt: 'Someone at work in a factory',
        copy: 'Four apprentices started on the shop floor this week, each with their own mentor.' },
      { day: 4, time: '15:00', channel: 'facebook', photo: 'factory', alt: 'A factory floor',
        copy: 'Our next open day is on the last Friday of the month. See how a part goes from drawing to finished piece.' },
    ],
  },
  'gyms-and-studios': {
    word: 'gyms',
    posts: [
      { photo: 'yoga', alt: 'Yoga mats laid out in a bright studio',
        copy: 'Four spaces left in Tuesday’s 6.30pm yoga class. Beginners are welcome and we have mats.' },
      { photo: 'gym', alt: 'Inside a small gym',
        copy: 'Never been to a class before? One of our coaches will meet you at the door and show you round.' },
      { photo: 'coffee', alt: 'Coffees on a café table',
        copy: 'A few of us go for a coffee after Saturday’s 9am class. New faces are always welcome.' },
    ],
  },
  'financial-advisers': {
    word: 'financial advisers',
    business: 'Example financial adviser',
    ideas: ['Meet the advisers', 'What a review covers', 'Jargon, explained', 'Questions to ask any adviser', 'Dates to know', 'Office news'],
    posts: [
      { day: 0, time: '08:00', channel: 'facebook', photo: 'meeting', alt: 'Two people with papers and coffee at a table',
        copy: 'First meeting with us? Bring your questions and any pension letters you have. There’s nothing else to prepare.' },
      { day: 2, time: '12:00', channel: 'facebook', photo: 'register', alt: 'Someone reading on a laptop',
        copy: 'Before you deal with any financial firm, look it up on the FCA’s Financial Services Register. It’s free to check.' },
      { day: 4, time: '16:30', channel: 'instagram', photo: 'office', alt: 'A bright, modern office',
        copy: 'We’ve moved. You’ll find us above the bakery on Mill Street, with step-free access at the back.' },
    ],
  },
  'pet-businesses': {
    word: 'dog groomers',
    posts: [
      { photo: 'groom', alt: 'A dog on a grooming table',
        copy: 'We have a slot on Thursday at 2pm for a small or medium dog. Message us to book it.' },
      { photo: 'puppy', alt: 'A puppy wrapped in a towel',
        copy: 'A puppy’s first visit here is short. They meet us, hear the dryer and have a brush. If they’ve had enough, we stop.' },
      { photo: 'brush', alt: 'A dog being brushed',
        copy: 'Two minutes with a brush behind the ears each day helps to stop knots.' },
    ],
  },
  recruiters: {
    word: 'recruiters',
    business: 'Example recruitment agency',
    ideas: ['Jobs this week', 'Meet the consultants', 'CV tips', 'Advice for employers', 'A day in the job', 'Where to find us'],
    posts: [
      { day: 0, time: '08:00', channel: 'facebook', photo: 'interview', alt: 'Two people talking across a table',
        copy: 'Interview this week? Check the journey the night before, and take two questions to ask them.' },
      { day: 2, time: '12:00', channel: 'facebook', photo: 'writing', alt: 'Hands writing notes in a meeting',
        copy: 'Hiring? Put the salary in the advert. It saves time for you and for the people applying.' },
      { day: 3, time: '09:00', channel: 'instagram', photo: 'fair', alt: 'People talking at an event',
        copy: 'We’re at the college careers fair today from 10am. Bring your CV and we’ll read it with you.' },
    ],
  },
  'gardeners-and-landscapers': {
    word: 'gardeners',
    posts: [
      { photo: 'lawn', alt: 'A striped lawn and full borders',
        copy: 'We have space for three more regular gardens on Thursdays. Send us a photo of yours.' },
      { photo: 'planting', alt: 'Gloved hands working in a flower bed',
        copy: 'If you only do one job this month, put a layer of mulch on your borders. It holds in moisture and keeps weeds down.' },
      { photo: 'hedge', alt: 'Shears cutting a hedge',
        copy: 'We check every hedge for nests before we cut. Book now for September.' },
    ],
  },
  'photographers-and-weddings': {
    word: 'photographers',
    posts: [
      { photo: 'camera', alt: 'A photographer holding a camera',
        copy: 'If we haven’t met: I photograph relaxed weddings, then keep out of the way.' },
      { photo: 'table', alt: 'A long wedding table in a summer meadow',
        copy: 'I have two Saturdays left next summer. Send me your date and venue and I’ll tell you if I’m free.' },
      { photo: 'guests', alt: 'A wedding party seen from behind under confetti',
        copy: 'Keep your list of group photos to eight. It leaves you more time with your guests.' },
    ],
  },
  'bnbs-and-holiday-lets': {
    word: 'guest houses',
    posts: [
      { photo: 'bluebells', alt: 'A path through bluebell woods',
        copy: 'The bluebells are out in the woods behind us, about twenty minutes’ walk from our door.' },
      { photo: 'eggs', alt: 'Scrambled eggs on toast with a mug of tea',
        copy: 'Scrambled eggs on toast this morning, with eggs from the farm down the lane. Tell us if there’s anything you can’t eat.' },
      { photo: 'doorstep', alt: 'A dog resting by a door',
        copy: 'Dogs are welcome in two of our rooms, and there’s a towel by the back door.' },
    ],
  },
};

const fromGuide = ({ slug, example, ideas }) => ({
  slug,
  business: example.label,
  ideas: ideas.map(([heading]) => heading),
  posts: example.cards.map(({ day, time, channel, cp, photo, alt }) => ({ day, time, channel, words: cp, photo, alt })),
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
