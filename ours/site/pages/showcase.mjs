// OURS (2026-12-22): the example posts at the top of the homepage, by trade.
// Shorter versions of each guide's example week in trades.mjs: the days and
// times come from there, and the calendar further down shows the full words.
// `word` finishes the headline: "Schedule a month of social media posts for …". Pictures: public/photos/<name>.webp.
// They're AI-made stand-ins. Swap in licensed photos before this page goes live.
export const showcase = {
  'restaurants-and-cafes': {
    word: 'cafés and pubs',
    posts: [
      { photo: 'pies', alt: 'Mince pies dusted with sugar on a plate',
        copy: 'Mince pies are on the counter from today. Grab one with your coffee on the way in.' },
      { photo: 'lunch', alt: 'A table by the window laid with two plates of lunch',
        copy: 'We still have tables for Christmas lunch on weekdays in December. Book on our website or give us a ring.' },
      { photo: 'cafe-dusk', alt: 'A corner café lit up at dusk',
        copy: 'We’re open until 9pm every Friday in December. Come in out of the cold.' },
    ],
  },
  'independent-shops': {
    word: 'shops',
    posts: [
      { photo: 'mugs', alt: 'Three stoneware mugs on a shelf',
        copy: 'New on the shelf: hand-thrown stoneware mugs in three colours, £18 each.' },
      { photo: 'wrap', alt: 'Hands tying string round a wrapped present',
        copy: 'We’re open until 8pm tonight, with free gift wrapping on everything. Pop in after work.' },
      { photo: 'gifts', alt: 'A candle, a linen towel and a small tin',
        copy: 'Looking for a present under £20? Our picks: a candle, a linen tea towel and a tin of fudge.' },
    ],
  },
  'hair-and-beauty-salons': {
    word: 'salons',
    posts: [
      { photo: 'hair', alt: 'Long wavy hair seen from behind in a salon chair',
        copy: 'December fills up quickly. If you want your hair done for a Christmas do, book now.' },
      { photo: 'voucher', alt: 'A gift envelope tied with string on a salon shelf',
        copy: 'Gift vouchers are available in any amount, in the salon or online. An easy present for someone who deserves a treat.' },
      { photo: 'copper', alt: 'Copper-coloured hair being rinsed at a basin',
        copy: 'A tip from our colourists: cooler water and a colour-safe shampoo help your colour last.' },
    ],
  },
  tradespeople: {
    word: 'plumbers',
    posts: [
      { photo: 'boiler', alt: 'Gloved hands working on the pipes under a boiler',
        copy: 'Cold mornings show up a tired boiler. We still have service slots in December.' },
      { photo: 'stopcock', alt: 'A hand turning the brass stopcock under a kitchen sink',
        copy: 'Do you know where your stopcock is? It’s often under the kitchen sink. Finding it now saves a panic if a pipe ever bursts.' },
      { photo: 'toolbag', alt: 'A tool bag on a frosty doorstep',
        copy: 'We’re on call for heating and plumbing emergencies over Christmas.' },
    ],
  },
  'estate-agents': {
    word: 'estate agents',
    posts: [
      { photo: 'semi', alt: 'A brick semi-detached house',
        copy: 'Just listed: a three-bedroom semi close to the station. Full details are on our website.' },
      { photo: 'room', alt: 'An empty, sunlit living room',
        copy: 'Letting a home in England? There’s a plain-English guide to the rules for landlords on our website.' },
      { photo: 'keys', alt: 'A hand holding keys in front of a blue door',
        copy: 'Thinking about a move in the new year? Book a free valuation.' },
    ],
  },
  'pet-businesses': {
    word: 'dog groomers',
    posts: [
      { photo: 'cockapoo', alt: 'A freshly groomed cockapoo on a grooming table',
        copy: 'We have a slot on Thursday at 2pm for a small or medium dog. Message us to book it.' },
      { photo: 'puppy', alt: 'A puppy wrapped in a towel',
        copy: 'A puppy’s first visit here is short. They meet us, hear the dryer and have a brush. If they’ve had enough, we stop.' },
      { photo: 'spaniel', alt: 'A spaniel being brushed at home',
        copy: 'Two minutes with a brush behind the ears each day helps to stop knots.' },
    ],
  },
  'gardeners-and-landscapers': {
    word: 'gardeners',
    posts: [
      { photo: 'lawn', alt: 'A striped lawn and full borders',
        copy: 'We have space for three more regular gardens on Thursdays. Send us a photo of yours.' },
      { photo: 'mulch', alt: 'Gloved hands spreading mulch on a border',
        copy: 'If you only do one job this month, put a layer of mulch on your borders. It holds in moisture and keeps weeds down.' },
      { photo: 'hedge', alt: 'Shears cutting a hedge',
        copy: 'We check every hedge for nests before we cut. Book now for September.' },
    ],
  },
  'gyms-and-studios': {
    word: 'gyms',
    posts: [
      { photo: 'yoga', alt: 'Yoga mats laid out in a bright studio',
        copy: 'Four spaces left in Tuesday’s 6.30pm yoga class. Beginners are welcome and we have mats.' },
      { photo: 'gym', alt: 'The open door of a small gym',
        copy: 'Never been to a class before? One of our coaches will meet you at the door and show you round.' },
      { photo: 'coffees', alt: 'Three coffees and a gym bag on a café table',
        copy: 'A few of us go for a coffee after Saturday’s 9am class. New faces are always welcome.' },
    ],
  },
  'dental-practices': {
    word: 'dentists',
    posts: [
      { photo: 'surgery', alt: 'A bright dental surgery',
        copy: 'We’re taking on new private patients for check-ups and hygiene appointments.' },
      { photo: 'brushes', alt: 'Two bamboo toothbrushes in a glass',
        copy: 'Brushing for two minutes, twice a day, with a fluoride toothpaste is one of the simplest things you can do for your teeth.' },
      { photo: 'practice', alt: 'A brick building with a wreath on its front door',
        copy: 'Our Christmas opening hours are on our website, with who to call if you need urgent care.' },
    ],
  },
  accountants: {
    word: 'accountants',
    posts: [
      { photo: 'desk', alt: 'A tidy desk with a stack of papers and a lamp',
        copy: 'The online Self Assessment deadline is 31/01/2027. Send us your records and we’ll take it from there.' },
      { photo: 'laptop', alt: 'A laptop and an open notebook on a kitchen table',
        copy: 'Sole trader or landlord? Making Tax Digital for Income Tax may apply to you from April 2027. We can help you get set up.' },
      { photo: 'receipt', alt: 'A hand photographing a receipt with a phone',
        copy: 'Take a photo of each business receipt as you go. It makes your tax return quicker.' },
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
      { photo: 'terrier', alt: 'A terrier asleep by the back door',
        copy: 'Dogs are welcome in two of our rooms, and there’s a towel by the back door.' },
    ],
  },
};
