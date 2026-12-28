// OURS (2026-12-27): the free guide to UK awareness days in 2027 under
// /guides/, with .ics and .csv downloads. The rules at the top of basics.mjs
// apply here too, and these:
// - A date goes in only when its organiser (or the United Nations, or another official source) gives it for
//   2027, or fixes it every year. The name links to the page that says so.
//   Lists on other sites are often wrong, so never copy from one.
// - Days the organiser hasn't dated yet stay in `waiting`. Move them up once
//   they're announced.
// - `quiet` marks days of remembrance or loss. Their idea never sells anything.
import { AWARENESS_PATH, CALENDAR_PATH, SCHEDULE_PATH, TIMES_PATH, answers, faq, hero, printed, sourceList, steps, table } from './basics.mjs';

export const AWARENESS_CHECKED = '28/12/2026';
export const AWARENESS_FILE = 'uk-awareness-days-2027';

// Card on the guides hub, after the ones in reviews.mjs.
export const awarenessGuides = [
  { path: AWARENESS_PATH, name: 'UK awareness days 2027', short: 'The days and weeks a small business can use, each checked against a named source, with a post idea.' },
];

const UN = 'https://www.un.org/en/observances/list-days-weeks';
const wholeMonth = (number) => ({ iso: `2027-${number}-01`, end: `2027-${number}-${new Date(Date.UTC(2027, +number, 0)).getUTCDate()}`, allMonth: true });

export const awareness = [
  {
    name: 'January',
    intro: 'Health and fresh starts, with one day that isn’t for selling.',
    dates: [
      { ...wholeMonth('01'), name: 'Dry January', url: 'https://alcoholchange.org.uk/help-and-support/managing-your-drinking/dry-january', idea: 'Pubs and cafés: show your best alcohol-free drink and what it costs.' },
      { ...wholeMonth('01'), name: 'Veganuary', url: 'https://veganuary.com/what-is-veganuary/', idea: 'Post one vegan dish or product you already sell, with a photo.' },
      { iso: '2027-01-04', name: 'World Braille Day', url: UN, idea: 'Got braille or large-print menus, labels or signs? Show people where to ask.' },
      { iso: '2027-01-18', end: '2027-01-24', name: 'Cervical Cancer Prevention Week', url: 'https://eveappeal.org.uk/campaigns/cervical-cancer-prevention-week/', idea: 'Share the charity’s own post, and tell your team they can take time out for a screening.' },
      { iso: '2027-01-27', name: 'Holocaust Memorial Day', url: 'https://hmd.org.uk/what-is-holocaust-memorial-day/', quiet: true, idea: 'If you post, share a local event or the Trust’s own words. Pause anything else due that day.' },
      { iso: '2027-01-29', end: '2027-01-31', name: 'Big Garden Birdwatch', url: 'https://www.rspb.org.uk/whats-happening/big-garden-birdwatch/faqs', idea: 'Gardeners, garden centres and holiday lets: show the birds that visit you.' },
    ],
  },
  {
    name: 'February',
    intro: 'Good for employers, bakers and anyone who works with children.',
    dates: [
      { ...wholeMonth('02'), name: 'LGBT+ History Month', url: 'https://lgbtplushistorymonth.co.uk/lgbt-history-month-2026/', idea: 'Bookshops, venues and museums: share an event or a reading list. This is the UK’s month, and Pride Month is in June.' },
      { iso: '2027-02-01', end: '2027-02-07', name: 'Children’s Mental Health Week', url: 'https://www.childrensmentalhealthweek.org.uk/about/', idea: 'Nurseries, tutors and clubs: one thing you do to help children feel settled.' },
      { iso: '2027-02-04', name: 'World Cancer Day', url: 'https://www.worldcancerday.org/', idea: 'Raising money for a cancer charity? Say who for, why you chose it and how to give.' },
      { iso: '2027-02-08', end: '2027-02-14', name: 'National Apprenticeship Week', url: 'https://amazingapprenticeships.com/naw/', where: 'England', idea: 'Introduce your apprentice, with their say-so, or post the place you’re looking to fill.' },
      { iso: '2027-02-09', name: 'Safer Internet Day', url: 'https://saferinternet.org.uk/safer-internet-day/safer-internet-day-2027', idea: 'Tell customers how you’ll never contact them, such as asking for bank details by text.' },
      { iso: '2027-02-20', end: '2027-02-28', name: 'Real Bread Week', url: 'https://www.sustainweb.org/realbread/national_real_breadmaker_week/', idea: 'Bakers and cafés: film a loaf from dough to slice.' },
      { iso: '2027-02-22', end: '2027-02-28', name: 'Eating Disorders Awareness Week', url: 'https://edaw.beateatingdisorders.org.uk/', quiet: true, idea: 'Share the charity Beat’s own post and where to get help. Leave out numbers, diets and before and after pictures.' },
      { iso: '2027-02-25', name: 'Time to Talk Day', url: 'https://www.mind.org.uk/get-involved/time-to-talk-day/', idea: 'Barbers, salons and cafés: put the kettle on, and point people to Mind for support.' },
    ],
  },
  {
    name: 'March',
    intro: 'The busiest month so far, with days for makers, hosts and tidy streets.',
    dates: [
      { iso: '2027-03-01', end: '2027-03-05', name: 'Scottish Apprenticeship Week', url: 'https://www.apprenticeships.scot/events/scottish-apprenticeship-week/', where: 'Scotland', idea: 'Ask your apprentice what they’ve learned since they started, and post the answer.' },
      { iso: '2027-03-01', end: '2027-03-06', name: 'National Careers Week', url: 'https://nationalcareersweek.com/', idea: 'Show a normal day in your trade and how you got into it.' },
      { iso: '2027-03-01', end: '2027-03-07', name: 'British Pie Week', url: 'https://www.british-pie-week.co.uk/', idea: 'Pubs and butchers: let followers vote on a filling, then put it on.' },
      { iso: '2027-03-04', name: 'World Book Day', url: 'https://worldbookday.com/', idea: 'Bookshops, cafés and nurseries: the book your team loved as children.' },
      { iso: '2027-03-05', end: '2027-03-14', name: 'British Science Week', url: 'https://www.britishscienceweek.org/', idea: 'Explain the science in your work, from why dough rises to how a boiler heats a room.' },
      { iso: '2027-03-08', name: 'International Women’s Day', url: UN, idea: 'Tell the story of a woman in your business, in her own words and with her agreement.' },
      { iso: '2027-03-10', name: 'No Smoking Day', url: 'https://ash.wales/campaign/no-smoking-day/', idea: 'Pharmacies, dentists and gyms: say what help you offer and where the free NHS help is.' },
      { iso: '2027-03-12', end: '2027-03-21', name: 'English Tourism Week', url: 'https://www.visitbritain.org/working-us/english-tourism-week', where: 'England', idea: 'B&Bs and attractions: three places near you that visitors miss.' },
      { iso: '2027-03-12', end: '2027-03-28', name: 'Great British Spring Clean', url: 'https://www.keepbritaintidy.org/our-work/eliminating-litter/great-british-spring-clean', idea: 'Do half an hour on your own street and post the before and after.' },
      { iso: '2027-03-15', end: '2027-03-19', name: 'Neurodiversity Celebration Week', url: 'https://www.neurodiversityweek.com/', idea: 'Say what makes a visit easier: quiet times, booking by message or a photo of the way in.' },
      { iso: '2027-03-19', name: 'Red Nose Day', url: 'https://www.comicrelief.com/rednoseday/', idea: 'Post what your team is doing and the total you raise.' },
      { iso: '2027-03-20', name: 'Earth Hour', url: 'https://www.wwf.org.uk/earth-hour', idea: 'Restaurants and pubs: an hour by candlelight. WWF UK’s starts at 7pm.' },
      { iso: '2027-03-20', name: 'International Day of Happiness', url: UN, idea: 'Ask followers for one small thing that made their week.' },
      { iso: '2027-03-21', name: 'World Down Syndrome Day', url: UN, idea: 'Share a post from a Down’s syndrome charity, or a colleague’s story if they’d like it told.' },
      { iso: '2027-03-22', name: 'World Water Day', url: UN, idea: 'Plumbers and gardeners: one way to waste less water at home.' },
    ],
  },
  {
    name: 'April',
    intro: 'A quieter month. Pick one and do it well.',
    dates: [
      { ...wholeMonth('04'), name: 'Stress Awareness Month', url: 'https://www.stress.org.uk/stress-awareness-month-2026/', idea: 'Therapists, studios and salons: one calm thing people can try at home, without promising it will cure anything.' },
      { iso: '2027-04-02', name: 'World Autism Awareness Day', url: UN, idea: 'Tell people about your quieter hours, or start some and ask autistic customers what would help.' },
      { iso: '2027-04-07', name: 'World Health Day', url: UN, idea: 'Clinics and gyms: answer the question you’re asked most, without promising a result.' },
      { iso: '2027-04-22', name: 'Earth Day', url: UN, idea: 'Post one real change, with its limits. “We’ve stopped using plastic lids” beats “we’re green”.' },
      { iso: '2027-04-22', name: 'Stephen Lawrence Day', url: 'https://stephenlawrenceday.org', quiet: true, idea: 'Share the foundation’s own words, or what your business does to open doors for young people.' },
      { iso: '2027-04-28', name: 'World Day for Safety and Health at Work', url: UN, idea: 'Trades: show the safety step customers never see.' },
    ],
  },
  {
    name: 'May',
    intro: 'Mental health, sunshine and walking. Lots of businesses have a reason to join in.',
    dates: [
      { ...wholeMonth('05'), name: 'National Walking Month', url: 'https://www.livingstreets.org.uk/get-involved/national-walking-month/', idea: 'Post a short walk that starts or ends at your door. Walk to School Week is 17 to 21 May.' },
      { iso: '2027-05-03', end: '2027-05-09', name: 'Deaf Awareness Week', url: 'https://ukcod.org/deaf-awareness-week-2027/', idea: 'Say how to reach you without a phone call, and add captions to your videos from now on.' },
      { iso: '2027-05-10', end: '2027-05-16', name: 'Mental Health Awareness Week', url: 'https://www.mentalhealth.org.uk/our-work/public-engagement/mental-health-awareness-week', idea: 'Share what you do for your own team. Leave advice to the charities and link to theirs.' },
      { iso: '2027-05-10', from: true, name: 'Sun Awareness Week', url: 'https://www.skinhealthinfo.org.uk/sun-awareness/sun-awareness-week/', idea: 'Salons, gardeners and nurseries: how you look after skin when you’re outdoors.' },
      { iso: '2027-05-10', end: '2027-05-23', name: 'Foster Care Fortnight', url: 'https://www.thefosteringnetwork.org.uk/get-involved/foster-care-fortnight/', idea: 'Ask your local fostering service what they need people to know, and share their next information event.' },
      { iso: '2027-05-12', name: 'International Nurses Day', url: 'https://www.icn.ch/how-we-do-it/campaigns/international-nurses-day', idea: 'Thank a nurse you know by name, with their permission, or offer nurses something small on the day.' },
      { iso: '2027-05-17', end: '2027-05-23', name: 'Learning at Work Week', url: 'https://www.learningatworkweek.com/', idea: 'Show a course or a skill someone on your team has just picked up.' },
      { iso: '2027-05-20', name: 'World Bee Day', url: UN, idea: 'Florists and gardeners: five plants that bees like and when to put them in.' },
      { iso: '2027-05-20', name: 'Global Accessibility Awareness Day', url: 'https://accessibility.day/', idea: 'Add a description to the pictures in your last few posts, then ask what else would help.' },
      { iso: '2027-05-20', name: 'Wesak', url: 'https://www.essex.ac.uk/-/media/documents/directories/equality-and-diversity/edi-calendar-2026-2027.pdf', idea: 'Wish Buddhist customers a happy Wesak. Some communities mark it on another day.' },
      { iso: '2027-05-21', name: 'International Tea Day', url: UN, idea: 'Cafés: ask the question that starts arguments. Milk first or last?' },
    ],
  },
  {
    name: 'June',
    intro: 'Communities, carers and bikes, all in the first two weeks.',
    dates: [
      { ...wholeMonth('06'), name: 'Pride Month', url: 'https://commonslibrary.parliament.uk/research-briefings/cdp-2025-0131/', idea: 'Say what you do all year, or support a local Pride. A rainbow logo alone won’t mean much.' },
      { iso: '2027-06-03', name: 'World Bicycle Day', url: UN, idea: 'Show where customers can lock a bike, and offer to fill a water bottle.' },
      { iso: '2027-06-04', end: '2027-06-07', name: 'The Big Lunch', url: 'https://www.edenprojectcommunities.com/the-big-lunch', idea: 'Bakers, butchers and shops: a street party order list, with the last day to order.' },
      { iso: '2027-06-05', name: 'World Environment Day', url: UN, idea: 'Repairers and refill shops: something you saved from the bin this week.' },
      { iso: '2027-06-07', end: '2027-06-13', name: 'Volunteers’ Week', url: 'https://volunteersweek.org/news-stories/volunteers-week-2027-date-confirmation', idea: 'Thank a local volunteer or group by name, once they’ve agreed.' },
      { iso: '2027-06-07', end: '2027-06-13', name: 'Carers Week', url: 'https://www.carersweek.org/', idea: 'Care homes, pharmacies and cafés: say what makes things easier for people who look after someone.' },
      { iso: '2027-06-07', end: '2027-06-13', name: 'Bike Week', url: 'https://www.cyclinguk.org/bikeweek', idea: 'Your favourite ride near the shop, with a map and a place to stop.' },
      { iso: '2027-06-12', end: '2027-06-19', name: 'Independent Bookshop Week', url: 'https://www.booksellers.org.uk/Campaigns/independentbookshopweek', idea: 'Not a bookshop? Tag the one near you and say what you bought there.' },
      { iso: '2027-06-14', end: '2027-06-20', name: 'Learning Disability Week', url: 'https://www.mencap.org.uk/learningdisabilityweek', idea: 'Make one thing easier to read, such as your menu or prices, and ask people with a learning disability what would help.' },
      { iso: '2027-06-14', name: 'World Blood Donor Day', url: UN, idea: 'Give blood as a team and post where the next local session is.' },
      { iso: '2027-06-21', name: 'International Day of Yoga', url: UN, idea: 'Studios: one short stretch for people who sit all day.' },
      { iso: '2027-06-22', name: 'Windrush Day', url: 'https://www.gov.uk/government/publications/windrush-day-grant-scheme-2027/windrush-day-grant-scheme-2027-guidance-for-applicants', idea: 'Share a local event, or a family story if it’s yours or you’ve been asked to tell it.' },
      { iso: '2027-06-26', name: 'Armed Forces Day', url: 'https://www.armedforcesday.org.uk/about/', idea: 'If you give a forces discount, say who can use it and what to bring.' },
      { iso: '2027-06-27', name: 'Micro-, Small and Medium-sized Enterprises Day', url: UN, idea: 'That’s you. Say how long you’ve been going and what you’re proud of.' },
    ],
  },
  {
    name: 'July',
    intro: 'Few big days, so there’s room for your own summer news.',
    dates: [
      { ...wholeMonth('07'), name: 'Plastic Free July', url: 'https://www.plasticfreejuly.org/', idea: 'Drop one piece of plastic for the month and tell people how it’s going.' },
      { ...wholeMonth('07'), name: 'South Asian Heritage Month', url: 'https://southasianheritage.org.uk/south-asian-heritage-month/about-sahm/', idea: 'If it’s your heritage, share a recipe, a photo or a family story. If not, point to someone who is.' },
      { iso: '2027-07-30', name: 'International Day of Friendship', url: UN, idea: 'Salons, pubs and restaurants: ask people to tag the friend they’d bring.' },
    ],
  },
  {
    name: 'August',
    intro: 'Easy, friendly days for the holidays.',
    dates: [
      { iso: '2027-08-12', name: 'International Youth Day', url: UN, idea: 'Show a young person who works with you and what they’re good at. Ask them first, and a parent too if they’re under 18.' },
      { iso: '2027-08-19', name: 'World Photography Day', url: 'https://www.worldphotographyday.com/', idea: 'Photographers: your favourite picture of the year and how you took it. Everyone else: the best photo a customer has sent, with their permission.' },
      { iso: '2027-08-26', name: 'National Dog Day', url: 'https://www.nationaldogday.com/about1', idea: 'Your dog, or your customers’ dogs. Say whether dogs are welcome inside.' },
    ],
  },
  {
    name: 'September',
    intro: 'People are back in a routine, and organisers are too.',
    dates: [
      { ...wholeMonth('09'), name: 'Organic September', url: 'https://www.soilassociation.org/support-us/take-action/organic-september/', idea: 'Name your organic lines and who grows them. Only call food organic if it’s certified.' },
      { iso: '2027-09-05', name: 'International Day of Charity', url: UN, idea: 'Introduce the charity you support and what it did with last year’s money.' },
      { iso: '2027-09-10', name: 'World Suicide Prevention Day', url: 'https://www.iasp.info/wspd/', quiet: true, idea: 'If you post, keep it to where people can get help. Samaritans are free to call on 116 123, day or night.' },
      { iso: '2027-09-10', end: '2027-09-19', name: 'Heritage Open Days', url: 'https://www.heritageopendays.org.uk/get-involved/get-started.html', where: 'England', idea: 'Old building? Open a door that’s normally shut, or post how it looked years ago.' },
      { iso: '2027-09-20', name: 'World Cleanup Day', url: UN, idea: 'Pick a spot near you, set a time and invite people along.' },
      { iso: '2027-09-23', name: 'International Day of Sign Languages', url: UN, idea: 'Learn to sign hello and thank you from a deaf person or a deaf-led charity, and film it.' },
      { iso: '2027-09-27', name: 'World Tourism Day', url: UN, idea: 'Holiday lets and attractions: why autumn is a good time to visit.' },
    ],
  },
  {
    name: 'October',
    intro: 'Two well-known months run side by side, with something most weeks.',
    dates: [
      { ...wholeMonth('10'), name: 'Black History Month', url: 'https://www.blackhistorymonth.org.uk/black-history-month-2027/', idea: 'It’s 40 years since the first one in Britain. Share a local event, a Black-owned business or history from your area.' },
      { ...wholeMonth('10'), name: 'Breast Cancer Awareness Month', url: 'https://breastcancernow.org/get-involved/breast-cancer-awareness-month', idea: 'Selling something pink? Say which charity gets the money and exactly how much, and see the charity rules below.' },
      { iso: '2027-10-01', name: 'International Coffee Day', url: 'https://www.un.org/en/node/246274', idea: 'Cafés: the coffee your team drinks, and why.' },
      { iso: '2027-10-01', name: 'International Day of Older Persons', url: UN, idea: 'Ask a long-standing customer what the street used to look like.' },
      { iso: '2027-10-04', end: '2027-10-10', name: 'National Curry Week', url: 'https://nationalcurryweek.co.uk/', idea: 'Restaurants and pubs: one dish, how it’s made and when to book.' },
      { iso: '2027-10-04', name: 'World Animal Day', url: 'https://naturewatch.org/campaigns/world-animal-day/what-is-world-animal-day/', idea: 'Share a photo of the shop pet, or a customer’s with their permission, and name a local rescue you support.' },
      { iso: '2027-10-05', name: 'World Teachers’ Day', url: UN, idea: 'Ask followers to name the teacher they still remember.' },
      { iso: '2027-10-10', name: 'World Mental Health Day', url: UN, idea: 'Say what you do for your team. Skip the discount code.' },
      { iso: '2027-10-10', end: '2027-10-11', name: 'Yom Kippur', url: 'https://www.telford.gov.uk/media/xh4fc1g0/calendar_of_jewish_festivals_and_fasts_2023_2028.pdf', quiet: true, idea: 'The holiest day of the Jewish year begins at sunset on the 10th. Avoid big events and deadlines for Jewish staff and customers.' },
      { iso: '2027-10-16', name: 'World Food Day', url: UN, idea: 'Where your leftovers go, or how to use up what you sell.' },
      { iso: '2027-10-18', name: 'World Menopause Day', url: 'https://imsociety.org/?p=13139', idea: 'Employers, gyms and clinics: what support you offer, in plain words and without promising to treat symptoms.' },
    ],
  },
  {
    name: 'November',
    intro: 'Check your scheduled posts around Remembrance Sunday, 14 November.',
    dates: [
      { ...wholeMonth('11'), name: 'Movember', url: 'https://us.movember.com/faq', idea: 'Barbers: free moustache tidy-ups for people taking part. Post the team’s progress every week.' },
      { iso: '2027-11-01', name: 'World Vegan Day', url: 'https://www.vegansociety.com/node/131235', idea: 'Show the vegan things you already sell, and check the ingredients before you call anything vegan.' },
      { iso: '2027-11-13', name: 'World Kindness Day', url: 'https://www.kindnessuk.com/', idea: 'Thank a customer or neighbour who did something kind this year, if they’re happy to be named.' },
      { iso: '2027-11-14', name: 'World Diabetes Day', url: UN, idea: 'It’s the same day as Remembrance Sunday, so opticians and pharmacies may want to post on the Monday.' },
      { iso: '2027-11-14', name: 'Guru Nanak’s birthday', url: 'https://www.uvm.edu/d10-files/documents/2026-08/UVM-INTERFAITH-CALENDAR-Multiyear-2026-30.pdf', idea: 'Wish Sikh customers a happy Gurpurab, and share your local gurdwara’s public events if it has any.' },
      { iso: '2027-11-14', end: '2027-11-21', name: 'Inter Faith Week', url: 'https://www.interfaithweek.org/about', idea: 'Say hello to the faith groups near you and share an open day they’re holding.' },
      { iso: '2027-11-19', name: 'International Men’s Day', url: 'https://ukmensday.org.uk/', idea: 'Barbers, gyms and trades: a chat about looking after yourself, with a link to a men’s health charity.' },
      { iso: '2027-11-20', name: 'Trans Day of Remembrance', url: 'https://www.stonewall.org.uk/news/trans-day-remembrance-what-it-and-why-it-needed', quiet: true, idea: 'If you post, share a local vigil or a charity’s own words.' },
      { iso: '2027-11-30', name: 'GivingTuesday', url: 'https://www.givingtuesday.org/', idea: 'The Tuesday after Black Friday. Give time, stock or money, and say what you gave.' },
    ],
  },
  {
    name: 'December',
    intro: 'Early in the month, before Christmas takes over.',
    dates: [
      { iso: '2027-12-01', name: 'World AIDS Day', url: UN, quiet: true, idea: 'Share a charity’s post, or say where your team is wearing red ribbons and why.' },
      { iso: '2027-12-03', name: 'International Day of Persons with Disabilities', url: UN, idea: 'Post the facts people need before a visit: steps, door widths, parking and toilets.' },
      { iso: '2027-12-04', name: 'Small Business Saturday', url: 'https://smallbusinesssaturdayuk.com/', idea: 'The one made for you. Introduce the people behind the counter and ask regulars to bring a friend.' },
      { iso: '2027-12-05', name: 'International Volunteer Day', url: UN, idea: 'Which local group needs hands or donations before Christmas? Tell people.' },
    ],
  },
];

// Not dated for 2027 on the organiser's own page when we looked.
export const waiting = [
  ['National Smile Month', '11 May to 11 June', 'Oral Health Foundation', 'https://www.dentalhealth.org/smilemonth'],
  ['Dementia Action Week', '18 to 24 May', 'Alzheimer’s Society', 'https://www.alzheimers.org.uk/get-involved/dementia-action-week'],
  ['National Fish and Chip Day', '5 June', 'NEODA', 'https://www.neoda.org.uk/national-fish-and-chip-day/'],
  ['Men’s Health Week', '15 to 21 June', 'Men’s Health Forum', 'https://www.menshealthforum.org.uk/mhw'],
  ['National Allotments Week', '10 to 16 August', 'National Allotment Society', 'https://thenas.org.uk/national-allotments-week'],
  ['Gas Safety Week', '14 to 20 September', 'Gas Safe Register', 'https://registeredgasengineer.co.uk/?p=15621'],
  ['Recycle Week', '14 to 20 September', 'WRAP', 'https://www.wrap.ngo/take-action/recycle-now/recycle-week'],
  ['National Fitness Day', '16 September', 'ukactive', 'https://ukactive.com/national-fitness-day/'],
  ['National Eye Health Week', '21 to 27 September', 'Eye Health UK', 'https://www.visionmatters.org.uk/'],
  ['Macmillan Coffee Morning', '25 September', 'Macmillan Cancer Support', 'https://macmillan.org.uk/coffee-morning/about'],
  ['National Customer Service Week', '5 to 9 October', 'Institute of Customer Service', 'https://www.instituteofcustomerservice.com/events/ncsw/'],
  ['Children in Need', '13 November', 'BBC Children in Need', 'https://www.bbc.co.uk/mediacentre/mediapacks/children-in-need-2026'],
  ['Road Safety Week', '15 to 21 November', 'Brake', 'https://www.brake.org.uk/road-safety-week'],
  ['Anti-Bullying Week', '16 to 20 November', 'Anti-Bullying Alliance', 'https://anti-bullyingalliance.org.uk/anti-bullying-week-2026'],
  ['National Tree Week', '21 to 29 November', 'The Tree Council', 'https://treecouncil.org.uk/seasonal-campaigns/national-tree-week/'],
  ['Christmas Jumper Day', '10 December', 'Save the Children', 'https://www.savethechildren.org.uk/christmas-jumper-day'],
];

// Days named here must be in the list above (awareness.spec.ts checks).
export const picks = [
  ['Cafés, pubs and restaurants', ['Veganuary', 'British Pie Week', 'International Coffee Day', 'National Curry Week'], 'restaurants-and-cafes'],
  ['Salons and barbers', ['Time to Talk Day', 'Sun Awareness Week', 'Movember'], 'hair-and-beauty-salons'],
  ['Builders, plumbers and electricians', ['National Apprenticeship Week', 'World Day for Safety and Health at Work'], 'tradespeople'],
  ['Shops', ['Independent Bookshop Week', 'Organic September', 'Small Business Saturday'], 'independent-shops'],
  ['Gardeners', ['Big Garden Birdwatch', 'World Water Day', 'World Bee Day'], 'gardeners-and-landscapers'],
  ['Gyms and studios', ['No Smoking Day', 'International Day of Yoga', 'International Men’s Day'], 'gyms-and-studios'],
  ['Pet businesses', ['National Walking Month', 'National Dog Day'], 'pet-businesses'],
  ['B&Bs and holiday lets', ['English Tourism Week', 'Heritage Open Days', 'World Tourism Day'], 'bnbs-and-holiday-lets'],
  ['Offices and practices', ['Safer Internet Day', 'Learning at Work Week', 'Mental Health Awareness Week'], 'accountants'],
];

const charityRules = [
  ['Charity-linked promotions (ASA, February 2026)', 'https://www.asa.org.uk/advice-online/promotional-marketing-charity-linked-promotions.html'],
  ['Working with commercial participators (Fundraising Regulator, June 2026)', 'https://www.fundraisingregulator.org.uk/about-fundraising/resources/guidance-charitable-institutions-working-commercial-participators'],
];

const sentence = (text) => /^B&B/.test(text) ? text : text[0].toLowerCase() + text.slice(1);
const id = (name) => name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-');
// The page shows a label on the quiet days, so the files say it in words.
export const awarenessDays = awareness.flatMap((m) => m.dates).map((d) => d.quiet ? { ...d, idea: 'No sales posts. ' + d.idea } : d);

// "1 to 5 March". Every one of these starts and ends in the same month.
const span = ({ iso, end }) => `${+iso.slice(8)} to ${+end.slice(8)} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long' }).format(new Date(iso))}`;

const row = (esc, d) => {
  const when = d.allMonth ? 'All month' : d.end ? span(d) : `${d.from ? 'From ' : ''}<time datetime="${d.iso}">${esc(printed(d))}</time>`;
  const tag = d.quiet ? 'No sales posts' : d.where;
  return `<div id="${id(d.name)}"><dt>${when}</dt><dd><b><a href="${d.url}">${esc(d.name)}</a></b>${tag ? ` <span class="where${d.quiet ? ' holiday' : ''}">${esc(tag)}</span>` : ''}<br>${esc(d.idea)}</dd></div>`;
};

export const awarenessPages = (esc, { hubPath }) => [{
  path: AWARENESS_PATH,
  name: 'UK awareness days 2027',
  title: 'UK awareness days 2027: dates and post ideas | Kanosena',
  description: 'UK awareness days, weeks and months in 2027 for small businesses, each checked against a named source, with a post idea. Free calendar and spreadsheet.',
  heroContent: `${hero(esc, {
    h1Html: 'UK awareness days <span class="hl">2027</span>',
    lede: `${awarenessDays.length} days, weeks and months a small business can use, with a post idea for each. We checked each one against the organiser’s own page, the United Nations list or another official source, because some lists online get them wrong.`,
    ctas: `<a class="btn btn-butter" href="${AWARENESS_PATH}${AWARENESS_FILE}.ics" download>Add to your calendar</a>
        <a class="btn btn-ghost" href="${AWARENESS_PATH}${AWARENESS_FILE}.csv" download>Get the spreadsheet</a>`,
    small: `Free, with no email address needed. Dates checked on ${AWARENESS_CHECKED}.`,
  })}`,
  panel: answers(esc, [
    ['Mental Health Awareness Week', '10 to 16 May', 'Monday to Sunday'],
    ['Breast Cancer Awareness Month', 'All of October', 'The same every year'],
    ['Small Business Saturday', '4 December', 'The first Saturday of the month'],
  ]),
  body: `<nav class="jump" aria-label="Months"><div class="wrap">
    ${awareness.map((m) => `<a href="#${m.name.toLowerCase()}">${m.name}</a>`).join('')}
  </div></nav>

  <section id="pick">
    <div class="wrap">
      <div class="section-head">
        <h2>Three or four is <span class="hl">plenty</span></h2>
        <p>Pick days your customers would expect to hear from you about. Here’s where we’d start.</p>
      </div>
      <ul class="helps">
        ${picks.map(([trade, names, slug]) => `<li><b>${esc(trade)}</b><span>${names.map((name) => `<a href="#${id(name)}">${esc(name)}</a>`).join(', ')}.</span><span><a href="${hubPath}${slug}/">Posts for ${esc(sentence(trade))}</a></span></li>`).join('\n        ')}
      </ul>
    </div>
  </section>

  <section id="dates">
    <div class="wrap">
      <div class="section-head">
        <h2>Month <span class="hl">by month</span></h2>
        <p>Each name links to the page we took the date from. Many organisers have free posters and pictures there too.</p>
      </div>
      <div class="months">
      ${awareness.map((m) => `<div class="year" id="${m.name.toLowerCase()}">
          <h3>${m.name}</h3>
          <p>${esc(m.intro)}</p>
          <dl>
            ${m.dates.map((d) => row(esc, d)).join('\n            ')}
          </dl>
      </div>`).join('\n      ')}
      </div>
      <p class="fine">Looking for bank holidays, Easter, Diwali or Black Friday? They’re in our <a href="${CALENDAR_PATH}">UK social media calendar</a>.</p>
    </div>
  </section>

  <section id="join-in">
    <div class="wrap">
      <div class="section-head">
        <h2>Join in <span class="hl">without it feeling forced</span></h2>
      </div>
      ${steps(esc, [
        ['Have a reason', 'You sell it, you do it or someone on your team cares about it. If you can’t say why in a sentence, leave that day out.'],
        ['Say something only you can', 'A photo from your own shop, a tip from your own trade or a story someone has agreed to share. Anyone can post the hashtag.'],
        ['Know when to stay quiet', 'Days marked “No sales posts”, such as Holocaust Memorial Day and World AIDS Day, aren’t for selling. Nor is Remembrance Sunday. Check what you’ve scheduled for those days, and move it.'],
      ])}
    </div>
  </section>

  <section id="charity">
    <div class="wrap">
      <div class="section-head">
        <h2>Giving part of a sale <span class="hl">to charity?</span></h2>
        <p>The UK has rules about how you say so.</p>
      </div>
      <ul class="helps">
        <li><b>Ask the charity first</b><span>In England, Wales and Scotland you need a signed agreement with the charity before you advertise it. The law in Northern Ireland doesn’t ask for one, but the advertising rules still expect an agreement you can show.</span></li>
        <li><b>Say who and how much</b><span>“50p from every coffee goes to [charity]” is clear. “We’ll make a donation for every sale” isn’t enough. If it isn’t an amount for each sale, give the total you expect.</span></li>
        <li><b>Don’t stop early</b><span>If you’ve promised an amount for each sale, keep giving it after you pass your target. Don’t urge children to buy, or to ask an adult to.</span></li>
        <li><b>Keep count</b><span>If a customer asks how much you’ve given so far, you have to tell them. Posting the total afterwards makes a good second post.</span></li>
      </ul>
      <p class="fine">Sources: ${sourceList(esc, charityRules)}. Giving to a charity’s event, or telling people about its work, doesn’t need the agreement. Selling something and promising a share of the price does, even on the charity’s own day. This is a summary and not legal advice.</p>
    </div>
  </section>

  <section id="waiting">
    <div class="wrap">
      <div class="section-head">
        <h2>Not <span class="hl">announced yet</span></h2>
        <p>We couldn’t find a 2027 date from the organiser for these. The 2026 dates show roughly when to look, so check before you plan a post.</p>
      </div>
      ${table(esc, 'Awareness days without a confirmed 2027 date', ['Day or week', 'In 2026', 'Who runs it'], waiting.map(([name, last, who]) => [name, last, who]), ' stacked')}
      <p class="fine">Checked on ${AWARENESS_CHECKED}. Organisers’ pages: ${sourceList(esc, waiting.map(([name, , , url]) => [name, url]))}.</p>
    </div>
  </section>

  <section id="next" class="band butter">
    <div class="wrap split">
      <h2>Write them while it’s quiet</h2>
      <div class="say">
      <p>Pick your few, write the posts in one go and set them for the right day. See <a href="${SCHEDULE_PATH}">how to schedule them</a> and <a href="${TIMES_PATH}">when to post</a>.</p>
      <p>Prefer to see a week laid out? <a href="/#try">Try the calendar demo</a> on our homepage. There’s no account to make and nothing gets posted.</p>
      </div>
    </div>
  </section>

  ${faq(esc, [
    ['When is Mental Health Awareness Week 2027?', 'Monday 10 to Sunday 16 May 2027. The Mental Health Foundation runs it. World Mental Health Day is separate, on Sunday 10 October.'],
    ['Who decides awareness days?', 'Some are set by the United Nations and fall on the same date every year. Others are run by a charity, a trade body or a company. If you can’t find who runs one, leave it out.'],
    ['Why do other lists show different dates?', 'Some copy last year’s date or guess from a pattern. Volunteers’ Week is a good example: it starts on Monday 7 June in 2027, not on 1 June. Always check the organiser’s page.'],
    ['Can I use the official logo?', 'Look for a toolkit on the organiser’s page. It will say which pictures and hashtags you can use. Don’t suggest that a charity backs your business unless it has agreed to.'],
    ['Can I share this list?', 'Yes. Print it, share the files with your team or link to this page.'],
  ])}`,
}];
