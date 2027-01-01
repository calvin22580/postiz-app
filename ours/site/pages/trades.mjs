// OURS (2026-12-16): content for the kanosena.com guide pages ("Social media for your
// trade"). build-pages.mjs turns this into static HTML under
// public/social-media-for/. Edit the words here, then run the build.
//
// Rules for this file (FORK_RULES.md, product rules):
// - Every example post is for a made-up business and is labelled as such.
// - No invented customers, testimonials, results or numbers about Kanosena.
// - Every rule that comes from a law or a regulator links to its source
//   (rules without a link are general good practice). Facts checked on
//   27/11/2026 (CHECKED below), or on the trade's own `checked` date.
// - British English, DD/MM/YYYY. Text fields are plain text (escaped by the
//   build); fields ending in Html may contain inline HTML.

import { professions } from './professions.mjs';

export const CHECKED = '27/11/2026';

// Day indices match the demo calendar, starting at 0 for Monday.

// The list of guides shows them in these groups, in this order. Each guide says
// its `group`, `one` (for headings such as "What should a dentist post?") and
// `also`: other names people might type in the search box.
export const groups = ['Food, shops and beauty', 'Home and property', 'Professional services and industry', 'Health, care and pets', 'Leisure and events', 'Cars and driving', 'Childcare, education and charities'];

export const trades = [
  {
    slug: 'restaurants-and-cafes',
    group: 'Food, shops and beauty',
    one: 'a restaurant or café',
    also: ['bar', 'coffee shop', 'takeaway', 'bakery', 'caterer', 'food truck'],
    related: ['pubs', 'butchers-and-farm-shops'],
    name: 'Restaurants and cafés',
    short: 'Specials, bookings, events and the drinks advertising rules.',
    title: 'Social media for restaurants and cafés | Kanosena',
    description:
      'Plan a week of social posts for your UK restaurant or café. Try a sample calendar and check the rules for food and drink advertising.',
    h1Html: '<span class="hl">Social media</span> for restaurants and cafés',
    lede:
      'Lunch bookings and late openings need different reminders. Plan a week around when customers make their plans, then check the rules for food and drink posts.',
    ideasIntro: 'Six ways to answer “where shall we go?”',
    ideas: [
      ['Specials and new dishes', 'Show the plate, say what is in it and when it is on. A weekly special gives people a reason to come back and a reason to follow you.'],
      ['Opening hours and changes', 'Bank holiday hours, a private event, a closed kitchen. Posting changes early saves wasted journeys and phone calls.'],
      ['The people behind the counter', 'Your chef, your barista, the Saturday team. Faces build trust faster than food photos alone. Ask before you post anyone.'],
      ['Booking reminders', 'Sunday lunch, Mothering Sunday, Christmas parties. Remind people early, with a clear way to book.'],
      ['Where your food comes from', 'The bakery that makes your bread, the farm behind your eggs. Only say it while it is true.'],
      ['Events and what is on', 'Quiz nights, live music, the big match, tasting evenings. Give the date, the time and whether people need to book.'],
    ],
    year: [
      ['January', 'Veganuary and Dry January: good months for plant-based dishes and alcohol-free drinks. Burns Night (25 January) matters most in Scotland.'],
      ['February and March', 'Valentine’s Day (14 February), Pancake Day (Shrove Tuesday), and the Six Nations for pubs that show the rugby.'],
      ['March or April', 'Mothering Sunday falls three weeks before Easter Sunday, and tables go quickly. Start about a month ahead.'],
      ['May to August', 'Bank holiday weekends, outdoor seating, Father’s Day (the third Sunday in June) and the school holidays.'],
      ['September to November', 'Christmas party bookings start early. Halloween and Bonfire Night (5 November) suit themed menus and events.'],
      ['December', 'Opening hours over Christmas and New Year, gift vouchers, and last-minute tables.'],
    ],
    rules: [
      {
        h: 'Drinks posts have their own rules',
        p: 'The UK advertising code (the CAP Code, section 18) says alcohol marketing must not suggest that drinking makes people more confident or popular, must not encourage excessive drinking, and must not show anyone drinking who is, or looks, under 25.',
        src: ['CAP Code section 18: Alcohol (ASA)', 'https://www.asa.org.uk/advertising-codes/non-broadcast-html/section-18-alcohol.aspx'],
      },
      {
        h: 'Only say “gluten-free” if it is',
        p: 'Only food with 20 parts per million of gluten or less can be called gluten-free. If you can’t be sure a dish meets that, say what it leaves out instead of using the label.',
        src: ['Gluten and the law (Coeliac UK)', 'https://coeliac.org.uk/gluten-free-diet-and-lifestyle/food-shopping/law-on-gluten-free'],
      },
      {
        h: 'Offers must match the till',
        p: 'If a post mentions a deal or a price, give the full price with VAT and any charge people can’t avoid. Say when it ends.',
        src: ['Clear and accurate prices (CMA)', 'https://www.gov.uk/government/publications/price-transparency-cma209/providing-clear-and-accurate-information-about-prices-summary'],
      },
      {
        h: 'Taking orders? Give allergen details first',
        p: 'In England, Wales and Northern Ireland, if people order by phone or online, they need allergen information before they finish the order and again when the food arrives. Scotland has its own guidance.',
        src: ['Allergen guidance for food businesses (Food Standards Agency)', 'https://www.gov.uk/government/publications/allergen-guidance-for-food-businesses/allergen-guidance-for-food-businesses'],
      },
      {
        h: 'Ask before you post people',
        p: 'Get a customer’s or a team member’s agreement before you post a photo of them, and take extra care with children.',
      },
    ],
    example: {
      label: 'Example café',
      cards: [
        { day: 0, time: '08:00', channel: 'instagram', cp: 'Cinnamon buns are back from today, made in our kitchen every morning. Grab one with your coffee on the way in.' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'We have tables free for lunch today. The kitchen is open until 3pm and you don’t need to book.' },
        { day: 4, time: '17:00', channel: 'instagram', cp: 'We are open until 9pm every Friday. Come and start the weekend with us.' },
      ],
    },
    faq: [
      ['How far ahead should I plan an offer?', 'Work back from when people need to book. Check the price, dates and availability again before the reminder goes out.'],
      ['What if the menu changes?', 'Change the words before the post goes out, and the picture too if the dish is gone. A diner who comes for the lamb won’t be pleased with a photo of it.'],
      ['Do I need to take photos?', 'A regular Facebook Page update can be text only. For an Instagram feed post, bring a picture you have permission to use.'],
    ],
  },

  {
    slug: 'hair-and-beauty-salons',
    group: 'Food, shops and beauty',
    one: 'a hair or beauty salon',
    also: ['hairdresser', 'barber', 'nail salon', 'beautician', 'beauty therapist', 'massage', 'tattoo', 'makeup artist', 'spa'],
    related: ['aesthetic-clinics', 'photographers-and-weddings'],
    name: 'Hair and beauty salons',
    short: 'Your work, free appointments, vouchers and the Botox advertising rule.',
    title: 'Social media for hair and beauty salons | Kanosena',
    description:
      'Plan social posts for a UK hair or beauty salon. Schedule appointment reminders, share aftercare tips and check the advertising rules.',
    h1Html: '<span class="hl">Social media</span> for hair and beauty salons',
    lede:
      'An empty chair on Friday needs an early reminder. A colour care tip can wait until the weekend. Try putting both in your salon calendar.',
    ideasIntro: 'Start with the chair, the colour and the person holding the scissors.',
    ideas: [
      ['Recent work, with permission', 'A fresh cut, a colour, a set of nails. Ask the client before you post, and say which service it was.'],
      ['Gaps in the book', 'A free slot on Thursday afternoon is worth a quick post. Give the day, the time and how to book.'],
      ['Meet the team', 'Introduce each stylist, barber or therapist: what they love doing and which days they work.'],
      ['Aftercare tips', 'How to keep a colour bright or make a blow-dry last. Useful posts get saved and shared.'],
      ['Services and prices', 'A clear reminder of what you offer and what it costs, kept in line with your website.'],
      ['Gift vouchers', 'Ahead of birthdays, Valentine’s Day, Mothering Sunday and Christmas.'],
    ],
    year: [
      ['January', 'New year, new look. Quieter weeks are a good time to promote services people have been putting off.'],
      ['February', 'Valentine’s Day (14 February): treatments and gift vouchers.'],
      ['March or April', 'Mothering Sunday, three weeks before Easter Sunday. Vouchers and treat days.'],
      ['May to August', 'Weddings, proms and holidays: bridal trials, summer nails, holiday-ready hair.'],
      ['September', 'Back to school and back to routine. Children’s cuts before term starts.'],
      ['November and December', 'Party season. Post your December hours early and remind people to book.'],
    ],
    rules: [
      {
        h: 'You can’t advertise Botox to the public',
        p: 'Botox and other anti-wrinkle injections are prescription-only medicines. The Advertising Standards Authority says these may not be advertised to the public, and its warnings have focused on social media. Its guidance explains what you can say about consultations instead.',
        src: ['Botox: frequently asked questions (ASA)', 'https://www.asa.org.uk/news/botox-frequently-asked-questions-faqs.html'],
      },
      {
        h: 'Results photos must be honest',
        p: 'Don’t use filters or edits that make a treatment look more effective than it is. For before and after photos, keep signed and dated proof that they’re genuine.',
        src: ['Before and after photos (ASA)', 'https://www.asa.org.uk/Advice-Training-on-the-rules/Advice-Online-Database/Before-and-After-Photos.aspx'],
      },
      {
        h: 'Ask before you post a client',
        p: 'Get a client’s agreement before you post their photo, even if their face isn’t shown.',
      },
      {
        h: 'Prices and offers must be real',
        p: 'If a post mentions a price or a discount, it should match what clients pay, with any VAT included, and say when it ends.',
        src: ['Clear and accurate prices (CMA)', 'https://www.gov.uk/government/publications/price-transparency-cma209/providing-clear-and-accurate-information-about-prices-summary'],
      },
    ],
    example: {
      label: 'Example salon',
      cards: [
        { day: 0, time: '09:00', channel: 'instagram', cp: 'Weekends fill up quickly. If you have a date coming up, book now so we can fit you in.' },
        { day: 2, time: '12:30', channel: 'facebook', cp: 'Gift vouchers are available in any amount, in the salon or online. An easy present for someone who deserves a treat.' },
        { day: 4, time: '18:00', channel: 'instagram', cp: 'A quick tip from our colourists: wash with cooler water and a colour-safe shampoo to help your colour last.' },
      ],
    },
    faq: [
      ['What if someone takes the last appointment?', 'Take the time out of the post and ask people to join your waiting list. You can edit it until it goes out.'],
      ['Can I share a client photo?', 'Get their agreement first. Check that nobody else appears in the background or in the mirror.'],
      ['When should I schedule aftercare tips?', 'Try the evening after a busy day of appointments, while clients are thinking about caring for their new style.'],
    ],
  },

  {
    slug: 'tradespeople',
    group: 'Home and property',
    one: 'a tradesperson',
    also: ['plumber', 'builder', 'heating engineer', 'gas engineer', 'boiler', 'roofer', 'roofing', 'plasterer', 'painter', 'decorator', 'joiner', 'carpenter', 'tiler', 'kitchen fitter', 'bathroom fitter', 'locksmith', 'handyman'],
    related: ['electricians', 'builders'],
    name: 'Plumbers, electricians and other trades',
    short: 'Finished jobs, seasonal reminders and the rules on logos and reviews.',
    title: 'Social media for tradesmen and tradespeople: posts to copy',
    description:
      'Six social media posts for UK plumbers, builders and other trades to copy and fill in, with when to post them and the rules on logos and reviews.',
    h1Html: '<span class="hl">Social media</span> for plumbers, electricians and builders',
    lede:
      'A winter service reminder can go in the calendar before the first cold spell. See how to fit practical tips and examples of finished jobs around it.',
    ideasIntro: 'You can take most of these photos before you pack the van.',
    ideas: [
      ['Finished jobs, with the customer’s agreement', 'Before and after photos, what the problem was and how you fixed it. Leave out house numbers, number plates and anything that shows where someone lives.'],
      ['Seasonal reminders', 'Boiler services before winter, gutters after the leaves fall, outdoor work in spring.'],
      ['Where you work', 'The towns and areas you cover, so the right people know you are local.'],
      ['Your registrations', 'Say which schemes you belong to, if you belong to them, and link to your listing.'],
      ['Simple how-tos', 'How to bleed a radiator, find the stopcock or reset a tripped switch. Useful posts get shared.'],
      ['When you are booked up or free', 'Short-notice gaps, holiday dates and when you are back.'],
    ],
    year: [
      ['January and February', 'Cold snaps bring frozen pipes and boiler breakdowns. Practical tips earn trust.'],
      ['March to May', 'Spring is when people plan extensions, gardens, decorating and outdoor work.'],
      ['June to August', 'Good weather for roofing and exterior work, and for getting quotes in before autumn.'],
      ['Mid September', 'Gas Safety Week was 14 to 20 September in 2026. Check the new dates, then post safety reminders if you are Gas Safe registered.'],
      ['October and November', 'Boiler services before winter, gutter checks, and bleeding radiators when the heating goes on.'],
      ['December', 'Christmas hours, emergency cover, and when you are back after the holidays.'],
    ],
    yearSrc: [
      ['Gas Safety Week 2026 (Registered Gas Engineer)', 'https://registeredgasengineer.co.uk/?p=15621'],
    ],
    rules: [
      {
        h: 'Only show logos you are entitled to',
        p: 'It is against the law to display a trust mark, quality mark or membership logo you aren’t authorised to use, or to claim an approval you don’t have. Trading Standards’ guidance singles out the Gas Safe logo.',
        src: ['Membership logos and claims of approval (Business Companion)', 'https://businesscompanion.info/en/quick-guides/fair-trading/membership-logos-and-claims-of-approval'],
      },
      {
        h: 'Gas work needs Gas Safe registration',
        p: 'In Great Britain, engineers doing gas work in people’s homes must be on the Gas Safe Register, the only scheme approved under the Gas Safety (Installation and Use) Regulations 1998.',
        src: ['Membership logos and claims of approval (Business Companion)', 'https://businesscompanion.info/en/quick-guides/fair-trading/membership-logos-and-claims-of-approval'],
      },
      {
        h: 'Reviews must be real',
        p: 'The Digital Markets, Competition and Consumers Act 2024 bans fake reviews and publishing reviews in a misleading way, such as hiding negative ones. Share genuine reviews, with the customer’s permission.',
        src: ['Reviews and endorsements (Business Companion)', 'https://www.businesscompanion.info/en/quick-guides/digital/reviews-and-endorsements'],
      },
      {
        h: 'Say what a price includes',
        p: 'If you give homeowners a price, include VAT and any charge they can’t avoid, such as a call-out fee. A “from” price must include them too.',
        src: ['Clear and accurate prices (CMA)', 'https://www.gov.uk/government/publications/price-transparency-cma209/providing-clear-and-accurate-information-about-prices-summary'],
      },
    ],
    example: {
      label: 'Example heating engineer',
      cards: [
        { day: 0, time: '07:30', channel: 'facebook', cp: 'Radiator cold at the top? It probably needs bleeding. If that doesn’t fix it, give us a call.' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'Do you know where your stopcock is? It is often under the kitchen sink. Finding it now saves a panic if a pipe ever bursts.' },
        { day: 4, time: '17:00', channel: 'instagram', cp: 'No heating, or a burst pipe? Our emergency number is on our website, and we answer it at weekends too.' },
      ],
    },
    faq: [
      ['Which social media is best for tradesmen?', 'Start with a Facebook Page, where local homeowners can check your number, area and reviews. Add Instagram if your work looks good in photos. Two posts a week is plenty.'],
      ['Can I plan posts between jobs?', 'Yes. Write up a job while the details are fresh, then choose a time when you can take enquiries.'],
      ['Should I include a trade badge?', 'Check your registration is current and covers the work shown before using a scheme logo.'],
      ['Can I post to my business Facebook Page?', 'Yes. In Calendar, connect your Page under Add Channel, then select it when you create a post.'],
    ],
  },

  {
    slug: 'estate-agents',
    group: 'Home and property',
    one: 'an estate agent',
    also: ['property', 'real estate', 'realtor'],
    related: ['letting-agents', 'mortgage-brokers'],
    name: 'Estate agents',
    short: 'Listings, local guides and the material information rules.',
    title: 'Social media for estate agents: what to post | Kanosena',
    description:
      'Plan social posts for UK estate agents. Try a sample week of listings and local updates, and check material information rules.',
    h1Html: '<span class="hl">Social media</span> for estate agents',
    lede:
      'Give a new listing room in the calendar alongside local news and advice for landlords. Check the details again before a scheduled property post goes out.',
    ideasIntro: 'Sellers and landlords want to see that you know their street.',
    ideas: [
      ['New listings and price changes', 'Include the price or rent, EPC rating if the home needs one, council tax band and tenure, so the post works as a proper listing.'],
      ['Sold and let agreed', 'A simple “sold” or “let agreed” post shows you are busy. Never share buyers’ or tenants’ details.'],
      ['Local area guides', 'Schools, parks, transport, the high street. Help people picture living there.'],
      ['Market updates', 'Plain-English updates on what is happening locally, using figures you can source.'],
      ['Meet the team', 'Who will value the home, show buyers round and answer the phone.'],
      ['Tips for sellers and landlords', 'Getting ready for viewings, what an EPC is, and what landlords need to know about the renting rules.'],
    ],
    year: [
      ['January', 'New year, new move. People start looking and booking valuations.'],
      ['March to May', 'Gardens look their best: good for listings, valuations and moving guides.'],
      ['June to August', 'Families want to move before the new school year starts in September.'],
      ['September to November', 'The last chance to move before Christmas. Use your own figures on how long sales are taking.'],
      ['December', 'Office hours over Christmas, and a look back at your year.'],
      ['When rules change', 'Changes to Stamp Duty or renting law are good moments for a clear explainer. Say which nation it applies to.'],
    ],
    rules: [
      {
        h: 'Property posts need material information',
        p: 'The Digital Markets, Competition and Consumers Act 2024 says you must not leave out information people need to make a decision, and the price usually counts. Treat a post about a specific property as a listing. Always give the price or rent. We suggest the council tax band, tenure and any lease costs too.',
        src: ['Unfair commercial practices guidance, CMA207 (CMA)', 'https://assets.publishing.service.gov.uk/media/691b9bd821ef5aaa6543ee6f/Unfair_commercial_practices_CMA207_18_Nov_2025__2_.pdf'],
      },
      {
        h: 'Give the EPC rating',
        p: 'Across the UK, adverts to sell or let a home that needs an energy performance certificate must show its rating, and adverts online count. In England and Wales, leaving it out can mean a £200 fine for each advert. The guide below covers those two; Scotland and Northern Ireland set the same duty in their own regulations.',
        src: ['Energy performance certificates guide (GOV.UK)', 'https://www.gov.uk/government/publications/energy-performance-certificates-for-the-construction-sale-and-let-of-dwellings/a-guide-to-energy-performance-certificates-for-the-marketing-sale-and-let-of-dwellings'],
      },
      {
        h: 'In Scotland, show registration numbers',
        p: 'Adverts to let must give the landlord’s registration number, or say “landlord registration pending” while the application is being processed. Letting agents must also take all reasonable steps to include their own number (Housing (Scotland) Act 2014).',
        src: ['Landlord registration (mygov.scot)', 'https://www.mygov.scot/landlord-registration'],
      },
      {
        h: 'In England, link to your letting fees',
        p: 'If you advertise homes to let on another website, Facebook included, your fees and any redress and client money protection schemes you must belong to have to be shown there or on a page you link to.',
        src: ['Publishing fees and scheme information (National Trading Standards)', 'https://www.bristol.gov.uk/ntslat/letting-agency/publishing-fees-and-scheme-information'],
      },
      {
        h: 'In England, advertise one rent',
        p: 'A written rental advert must give one specific rent, and that includes social media posts and messages. You can’t give a range, invite higher offers or accept more than the advertised rent. Fines go up to £7,000 for a first breach.',
        src: ['Rental bidding guide (GOV.UK)', 'https://www.gov.uk/guidance/renting-out-your-property-guidance-for-landlords-and-letting-agents/rental-bidding-a-guide-for-landlords'],
      },
      {
        h: 'Reviews must be real',
        p: 'The Digital Markets, Competition and Consumers Act 2024 bans fake reviews and publishing reviews in a misleading way, such as hiding negative ones. Share genuine reviews, with the client’s permission.',
        src: ['Reviews and endorsements (Business Companion)', 'https://www.businesscompanion.info/en/quick-guides/digital/reviews-and-endorsements'],
      },
      {
        h: 'Back up every claim',
        p: '“Number one agent in town” or “we sell in half the time” needs evidence you can show. Claims you can’t back up count as misleading advertising.',
      },
      {
        h: 'Protect clients’ privacy',
        p: 'Don’t share details about buyers, tenants or agreed prices that your clients haven’t agreed to share.',
      },
    ],
    example: {
      label: 'Example estate agency',
      cards: [
        { day: 0, time: '08:30', channel: 'facebook', cp: 'Just listed: a three-bedroom terraced house close to the station. £325,000, freehold, EPC rating C, council tax band C. Full details and viewings on our website.' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'Letting a home in England? Your advert must give one rent, and you can’t accept more than that. There’s a plain-English guide for landlords on our website, and we are happy to talk it through.' },
        { day: 4, time: '17:30', channel: 'instagram', cp: 'Thinking about a move this year? Book a free valuation and we will tell you what your home could sell for.' },
      ],
    },
    faq: [
      ['Do you replace the property portals?', 'No. Use the calendar to plan social posts alongside your listings. Link back to the full particulars.'],
      ['What if a property goes under offer?', 'Look through the calendar for posts about that home. Mark them “under offer”, or cancel them and bring another property forward.'],
      ['Can I plan for LinkedIn Pages?', 'Not yet. LinkedIn Pages are on the way. For now you can connect Facebook Pages, Instagram professional accounts, Bluesky and a few others.'],
    ],
  },

  {
    slug: 'accountants',
    group: 'Professional services and industry',
    one: 'an accountant',
    also: ['bookkeeper', 'tax adviser', 'payroll'],
    related: ['financial-advisers', 'law-firms'],
    name: 'Accountants and bookkeepers',
    short: 'Tax deadlines, Making Tax Digital and how you describe your firm.',
    title: 'Social media for accountants: what to post | Kanosena',
    description:
      'Plan reminders around UK tax dates. Try a sample social media calendar for accountants and bookkeepers and check the rules for describing your firm.',
    h1Html: '<span class="hl">Social media</span> for accountants and bookkeepers',
    lede:
      'A reminder is worth more while clients still have time to act. Work back from the deadline to plan when to ask for records and when to follow up.',
    ideasIntro: 'Clients remember you at the deadline. These are for the months in between.',
    ideas: [
      ['Deadline reminders', 'Self Assessment, payments on account, VAT and year end. Post early, then again close to the date.'],
      ['What has changed', 'New thresholds, Making Tax Digital, Budget announcements. A short, plain explanation and an offer to help.'],
      ['Meet the team', 'Who clients will speak to, and what each person looks after.'],
      ['One service at a time', 'Payroll, bookkeeping, company formation, tax returns. One clear post for each.'],
      ['Simple tips', 'Keeping receipts, separating business and personal spending, which records to keep.'],
      ['Office news', 'New starters, exams passed, opening hours over the holidays.'],
    ],
    yearIntro: 'Self Assessment dates from GOV.UK.',
    year: [
      ['31 January', 'Deadline for online Self Assessment returns and paying tax owed for the previous tax year, and the first payment on account. Remind people from December.'],
      ['5 and 6 April', 'The tax year ends on 5 April and the new one starts on 6 April.'],
      ['31 July', 'Second payment on account for Self Assessment.'],
      ['5 October', 'Deadline to register for Self Assessment for anyone who needs to send a return for the first time.'],
      ['31 October', 'Deadline for paper Self Assessment returns.'],
      ['Making Tax Digital', 'Sole traders and landlords join Making Tax Digital for Income Tax based on their qualifying income in an earlier tax year: over £50,000 from 6 April 2026, over £30,000 from 6 April 2027 and over £20,000 from 6 April 2028.'],
    ],
    yearSrc: [
      ['Self Assessment deadlines (GOV.UK)', 'https://www.gov.uk/self-assessment-tax-returns/deadlines'],
      ['When to sign up for Making Tax Digital for Income Tax (GOV.UK)', 'https://www.gov.uk/guidance/check-when-to-sign-up-for-making-tax-digital-for-income-tax'],
    ],
    rules: [
      {
        h: '“Chartered Accountants” is a controlled description',
        p: 'ICAEW and the other institutes have regulations on which firms may describe themselves as “Chartered Accountants”. Check each scheduled post against the wording your firm is entitled to use.',
        src: ['Regulations on the “Chartered Accountants” description (ICAEW)', 'https://www.icaew.com/regulation/regulations-governing-the-use-of-the-description-of-chartered-accountants'],
      },
      {
        h: 'Check dates and figures at the source',
        p: 'Tax dates and thresholds change. Check them against GOV.UK before a post goes out.',
        src: ['Self Assessment deadlines (GOV.UK)', 'https://www.gov.uk/self-assessment-tax-returns/deadlines'],
      },
      {
        h: 'Keep public posts general',
        p: 'Explain rules in general terms and invite people to get in touch, rather than telling individuals what to do in a public post.',
      },
      {
        h: 'Client confidentiality',
        p: 'Never name a client or mention their figures without their written permission.',
      },
    ],
    example: {
      label: 'Example accountancy firm',
      cards: [
        { day: 0, time: '08:00', channel: 'facebook', cp: 'The online Self Assessment deadline is 31 January. If you would like us to do your return, send us your records early and we will take it from there.' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'Sole trader or landlord with qualifying income over £30,000 in the 2025 to 2026 tax year? Making Tax Digital for Income Tax applies to you from April 2027. We can help you get set up.' },
        { day: 4, time: '16:00', channel: 'instagram', cp: 'Take a photo of each business receipt as you go. It makes your tax return much quicker to put together.' },
      ],
    },
    faq: [
      ['Is LinkedIn included?', 'Not yet. LinkedIn Pages are on the way. For now you can connect Facebook Pages, Instagram professional accounts, Bluesky and a few others.'],
      ['How can I keep a reminder general?', 'State who the deadline applies to and where to check the details. Keep individual tax questions private.'],
      ['Can I add my own news?', 'Yes. Put a change to your office hours in the calendar alongside your deadline reminders.'],
    ],
  },

  {
    slug: 'dental-practices',
    group: 'Health, care and pets',
    one: 'a dentist',
    also: ['dentist', 'orthodontist', 'hygienist'],
    related: ['aesthetic-clinics', 'opticians'],
    name: 'Dental practices',
    short: 'New patients, oral health tips and what the GDC expects.',
    title: 'Social media for dental practices: what to post | Kanosena',
    description:
      'Plan a week of social posts for a UK dental practice, from patient updates to everyday tips. Review the GDC advertising rules.',
    h1Html: '<span class="hl">Social media</span> for dental practices',
    lede:
      'Patients want to know who they’ll see, what to expect and whether you’re taking on new patients. Plan a week around those questions and check the advertising rules.',
    ideasIntro: 'Calm, useful posts that help patients choose you and feel at ease.',
    ideas: [
      ['Whether you are taking new patients', 'NHS or private, adults or children. Keep it up to date.'],
      ['Meet the team', 'Dentists, hygienists, nurses and reception. Use titles exactly as registered.'],
      ['What to expect', 'A first check-up, a hygiene appointment, what happens in an emergency. Plain posts help nervous patients.'],
      ['Oral health tips', 'Brushing, sugar, children’s teeth. Useful, easy to share and low risk.'],
      ['Opening hours and emergencies', 'Bank holidays, Christmas, and who to call when you are closed.'],
      ['Treatments you offer', 'What a treatment involves and who it may suit, without promising results.'],
    ],
    year: [
      ['January', 'New year check-ups and practice payment plans, if you offer them.'],
      ['May and June', 'National Smile Month, run by the Oral Health Foundation, usually from mid-May to mid-June.'],
      ['July and August', 'Children’s appointments before school goes back.'],
      ['October', 'Halloween sweets and children’s teeth.'],
      ['November', 'Mouth Cancer Action Month, also run by the Oral Health Foundation: a good time to explain what you check for.'],
      ['December', 'Christmas opening hours and emergency arrangements.'],
    ],
    rules: [
      {
        h: 'Only specialists say “specialist”',
        p: 'The GDC says only dentists on one of its specialist lists may call themselves specialists. Others must not use titles that imply it, such as orthodontist or periodontist.',
        src: ['Guidance on advertising (General Dental Council)', 'https://www.gdc-uk.org/standards-guidance/standards-and-guidance/gdc-guidance-for-dental-professionals/guidance-on-advertising'],
      },
      {
        h: 'Don’t promise results',
        p: 'The GDC says advertising must not mislead or create an unjustified expectation about results. When you promote a treatment on social media, say that it may not suit every patient and depends on a satisfactory assessment.',
        src: ['Guidance on advertising (General Dental Council)', 'https://www.gdc-uk.org/standards-guidance/standards-and-guidance/gdc-guidance-for-dental-professionals/guidance-on-advertising'],
      },
      {
        h: 'Show GDC numbers',
        p: 'If an advert names a dental professional, it must include their GDC registration number. On a website that names them, also show their qualification and the country it’s from.',
        src: ['Guidance on advertising (General Dental Council)', 'https://www.gdc-uk.org/standards-guidance/standards-and-guidance/gdc-guidance-for-dental-professionals/guidance-on-advertising'],
      },
      {
        h: 'No advertising prescription-only medicines',
        p: 'Anti-wrinkle injections such as Botox are prescription-only medicines and can’t be advertised to the public, including on social media.',
        src: ['Botox: frequently asked questions (ASA)', 'https://www.asa.org.uk/news/botox-frequently-asked-questions-faqs.html'],
      },
    ],
    example: {
      label: 'Example dental practice',
      cards: [
        { day: 0, time: '08:00', channel: 'facebook', cp: 'We are taking on new private patients for check-ups and hygiene appointments. Find out more and book on our website.' },
        { day: 2, time: '12:30', channel: 'instagram', cp: 'Brushing for two minutes, twice a day, with a fluoride toothpaste is one of the simplest things you can do for your teeth.' },
        { day: 4, time: '17:00', channel: 'facebook', cp: 'Our opening hours are on our website, along with who to call if you need urgent care while we are closed.' },
      ],
    },
    faq: [
      ['How should I describe our team?', 'Use the names and titles you’ve checked against the register. Check again if the team changes.'],
      ['Do I need clinical photos?', 'A text update on a Facebook Page can cover practice hours or what to bring to a first appointment.'],
      ['Which accounts can I use?', 'You can connect Facebook Pages, Instagram professional accounts linked to a Facebook Page, Threads, Bluesky, X, Telegram channels and groups, Discord servers, Tumblr blogs, and your own WordPress site or Listmonk server.'],
    ],
  },
  {
    slug: 'independent-shops',
    group: 'Food, shops and beauty',
    one: 'an independent shop',
    also: ['retail', 'boutique', 'gift shop', 'florist', 'bookshop', 'butcher', 'deli'],
    related: ['bed-and-furniture-shops', 'butchers-and-farm-shops'],
    checked: '22/12/2026',
    name: 'Independent shops',
    short: 'New stock, gift dates and the rules for sales and giveaways.',
    title: 'Social media for independent shops: what to post | Kanosena',
    description:
      'Plan a week of social posts for your UK independent shop. See gift dates for 2027, posts to fill in and the rules for prices, sales and giveaways.',
    h1Html: '<span class="hl">Social media</span> for independent shops',
    lede:
      'Something new arrives most weeks, so you’re rarely short of a post. Show the item, the price and when you’re open, and plan ahead for the big gift dates.',
    ideasIntro: 'What’s on the shelf, who’s behind the till and why to come in today.',
    ideas: [
      ['New arrivals', 'One item, one clear photo, the price and how many you have.'],
      ['Gift ideas by budget', 'Three things under a set amount, a few weeks before the date.'],
      ['The window', 'Show it when it changes, and who made it.'],
      ['The makers', 'Who makes what you sell, and why you chose it. Ask before using their photos.'],
      ['Hours and events', 'Late nights, bank holidays and markets. Post early, then on the day.'],
      ['Behind the counter', 'Unpacking, wrapping, choosing next season’s stock. Leave customers’ names off parcels.'],
    ],
    year: [
      ['February and March', 'Valentine’s Day (14 February) and Mothering Sunday, three weeks before Easter Sunday.'],
      ['June', 'Father’s Day, the third Sunday in June.'],
      ['July and August', 'Visitors and school holidays. Small things to take home.'],
      ['September', 'New season stock, and time to plan Christmas opening hours.'],
      ['November and December', 'Black Friday if it suits you, Small Business Saturday on the first Saturday in December, then last order dates.'],
      ['January', 'Clear stock honestly, and say thank you to regulars.'],
    ],
    rules: [
      {
        h: 'Show the full price',
        p: 'If a post shows an item and a price, include VAT and any delivery charge people can’t avoid.',
        src: ['Clear and accurate prices (CMA)', 'https://www.gov.uk/government/publications/price-transparency-cma209/providing-clear-and-accurate-information-about-prices-summary'],
      },
      {
        h: 'A sale has to be real',
        p: 'Don’t say an offer ends on Sunday if the price stays the same on Monday. In October 2026 the Competition and Markets Authority fined one large online shop £4.8 million over deals like that.',
        src: ['CMA fines three companies (Lewis Silkin)', 'https://www.lewissilkin.com/insights/2026/10/16/deal-or-no-deal-cma-fines-three-more-companies-using-its-new-consumer-powers-102o5m6'],
      },
      {
        h: 'Give giveaways clear rules',
        p: 'Say how to enter, the closing date and the prize, and keep to them. Pick a prize draw winner with a computer process you can show is random, or have someone independent do it.',
        src: ['CAP Code section 8: Promotional marketing (ASA)', 'https://www.asa.org.uk/type/non_broadcast/code_section/08.html'],
      },
      {
        h: 'Use your own photos',
        p: 'A maker’s or brand’s picture belongs to someone. Ask before you use it, or take your own.',
      },
    ],
    example: {
      label: 'Example gift shop',
      cards: [
        { day: 0, time: '09:00', channel: 'instagram', cp: 'New on the shelf this morning: hand-thrown stoneware mugs, £18 each. We’re open until 5.30pm.' },
        { day: 3, time: '12:00', channel: 'facebook', cp: 'We’re open until 8pm tonight, with free gift wrapping on everything. Pop in after work.' },
        { day: 5, time: '08:30', channel: 'instagram', cp: 'Looking for a present under £20? Our picks this week: a hand-poured candle, a linen tea towel and a tin of fudge.' },
      ],
    },
    faq: [
      ['What if an item sells out?', 'If the post is already up, comment to say it’s gone and whether more are coming. Swap anything still waiting for something you have on the shelf.'],
      ['Should I put the price in the post?', 'Yes, if you can. It saves people asking, as long as it’s the full price.'],
      ['Do I need to post every day?', 'No. Pick a number you can keep up in a busy week.'],
    ],
  },

  {
    slug: 'gyms-and-studios',
    group: 'Leisure and events',
    one: 'a gym or studio',
    also: ['personal trainer', 'pt', 'yoga', 'pilates', 'fitness', 'martial arts', 'dance'],
    related: ['osteopaths-and-chiropractors', 'childrens-classes'],
    checked: '22/12/2026',
    name: 'Gyms and fitness studios',
    short: 'Beginners, class spaces and the rules on results and prices.',
    title: 'Social media for gyms and fitness studios | Kanosena',
    description:
      'Plan a week of social posts for your UK gym, yoga or Pilates studio. See when to post in 2027, posts to fill in and the rules on results and prices.',
    h1Html: '<span class="hl">Social media</span> for gyms and studios',
    lede:
      'Many people want to start and feel nervous about it. Show them who’ll meet them at the door, then say exactly when to turn up and what it costs.',
    ideasIntro: 'Write for the person who’s been meaning to come since last year.',
    ideas: [
      ['Spaces in classes', 'The class, the day, who it suits and how to book.'],
      ['What a first visit is like', 'Who meets you, what to bring and how long it takes.'],
      ['Members, in their own words', 'What they can do now that they couldn’t before. Ask first, and leave weight out of it.'],
      ['One movement, done well', 'A short tip from a coach. Don’t claim it fixes pain or injury.'],
      ['Meet the coaches', 'What they teach, when, and what they’re qualified in.'],
      ['Timetable and hours', 'Bank holidays, new classes and quieter times.'],
    ],
    year: [
      ['January', 'The busiest month for new starters. Be kind about it.'],
      ['March and April', 'Lighter evenings, outdoor sessions and charity runs.'],
      ['July and August', 'Holidays. Help members keep going, or make it easy to come back.'],
      ['September', 'Back to routine: new timetables and beginner courses.'],
      ['November and December', 'Gift vouchers, holiday hours and January course places.'],
    ],
    rules: [
      {
        h: 'Don’t promise weight loss',
        p: 'Don’t say or suggest that people will lose an exact amount of weight in a set time. If a member tells their story, keep signed and dated proof that it’s real, and their permission.',
        src: ['Weight control: testimonials (ASA)', 'https://asa.org.uk/advice-online/weight-control-testimonials.html'],
      },
      {
        h: 'Put the joining fee in the price',
        p: 'If everyone has to pay it, show it. In October 2026 the Competition and Markets Authority fined a gym chain £45,000 for leaving a compulsory joining fee out of the price it showed.',
        src: ['CMA fines three companies (Lewis Silkin)', 'https://www.lewissilkin.com/insights/2026/10/16/deal-or-no-deal-cma-fines-three-more-companies-using-its-new-consumer-powers-102o5m6'],
      },
      {
        h: 'Say if there’s a tie-in',
        p: 'If a monthly price means a 12-month commitment, say so clearly next to the price. The Advertising Standards Authority has ruled against a fitness advert that didn’t.',
        src: ['12-month commitments (Osborne Clarke)', 'https://marketinglaw.osborneclarke.com/advertising-regulation/subscription-transparency-asa-says-12-months-commitment-needs-prominence/'],
      },
      {
        h: 'Prove before and after photos',
        p: 'Keep signed and dated proof that they’re genuine, and don’t edit them.',
        src: ['Before and after photos (ASA)', 'https://www.asa.org.uk/Advice-Training-on-the-rules/Advice-Online-Database/Before-and-After-Photos.aspx'],
      },
      {
        h: 'Ask everyone in the photo',
        p: 'Some people don’t want others to know they go to a gym. Get a yes from anyone who can be recognised.',
      },
    ],
    example: {
      label: 'Example fitness studio',
      cards: [
        { day: 0, time: '07:00', channel: 'instagram', cp: 'We have four spaces in Tuesday’s 6.30pm yoga class. It suits complete beginners, and we have mats you can borrow. Book on our website.' },
        { day: 2, time: '12:30', channel: 'facebook', cp: 'Never been to a class before? One of our coaches will meet you at the door, show you round and help you set up. You don’t need to be fit to start.' },
        { day: 4, time: '17:00', channel: 'instagram', cp: 'A few of us go for a coffee after Saturday’s 9am class. New faces are always welcome.' },
      ],
    },
    faq: [
      ['What if a class fills up?', 'Good news, so say it: “Tuesday’s full, Thursday has four mats left.” Change the post before it goes out.'],
      ['Can I share a member’s progress?', 'Yes, with their written permission and in their own words. Avoid numbers on the scales.'],
      ['When should I post class spaces?', 'Try Sunday evening, when people plan their week, and see what works for you.'],
    ],
  },

  {
    slug: 'gardeners-and-landscapers',
    group: 'Home and property',
    one: 'a gardener or landscaper',
    also: ['landscaping', 'tree surgeon', 'lawn care', 'garden design'],
    related: ['tradespeople', 'pet-businesses'],
    checked: '22/12/2026',
    name: 'Gardeners and landscapers',
    short: 'Before and afters, busy months, nesting birds and garden waste.',
    title: 'Social media for gardeners and landscapers | Kanosena',
    description:
      'Plan a week of social posts for your UK gardening or landscaping business. See when to post in 2027, posts to fill in and the rules on nests and waste.',
    h1Html: '<span class="hl">Social media</span> for gardeners and landscapers',
    lede:
      'Your work changes with the seasons, and so does the number of people looking for it. Take photos all summer, then use them when it’s quiet.',
    ideasIntro: 'Name the job, name the village and show the hedge.',
    ideas: [
      ['Before and after', 'Same spot, same height, with the owner’s permission. Name the town, not the street.'],
      ['Space on your round', 'How many gardens you can take on, where, and on which days.'],
      ['One job for the month', 'Something people can do in ten minutes, and why it helps.'],
      ['A project in stages', 'The groundwork matters. Show the parts people won’t see.'],
      ['Plants that cope', 'What does well in shade, clay or wind, from gardens you look after.'],
      ['Who’s coming', 'A face and a name before the first visit.'],
    ],
    year: [
      ['January and February', 'Planning and design. Storm repairs to fences.'],
      ['March and April', 'First cuts, patios and paving.'],
      ['May and June', 'The busiest weeks. Post your next free dates.'],
      ['July and August', 'Watering and keeping things tidy. Book in autumn hedge cutting.'],
      ['September to November', 'Hedges, leaves, bulbs and cutting back.'],
      ['December', 'Look back at the year’s gardens.'],
    ],
    rules: [
      {
        h: 'Check hedges for nests',
        p: 'It’s against the law to damage a wild bird’s nest on purpose while it’s being built or used. The RSPB advises cutting hedges only from September to February, and checking for nests first even then.',
        src: ['Birds, nests and nestboxes (RSPB)', 'https://www.rspb.org.uk/birds-and-wildlife/birds-nests-and-nestboxes'],
      },
      {
        h: 'In England, waste carriers move to permits',
        p: 'If you take garden waste away, check you’re registered to carry it. The new permit rules start on 22/07/2027, and permit numbers will have to be shown in adverts, online and on vehicles.',
        src: ['Waste reforms (Norton Rose Fulbright)', 'https://www.nortonrosefulbright.com/en/insights/publications/2026/12/waste-reforms-uk-wide-digital-tracking-and-new-permits-for-carr'],
      },
      {
        h: 'In England, your current waste registration will end',
        p: 'An upper-tier registration lasts until it expires, and then you’ll need a permit or an exemption. A lower-tier one has no expiry date, so the government says you’ll have 12 months from the start of the new rules to get a permit or register an exemption.',
        src: ['Reforming the waste carrier system (GOV.UK)', 'https://www.gov.uk/government/publications/reforming-the-waste-carrier-broker-and-dealer-system/reforming-the-waste-carrier-broker-and-dealer-system'],
      },
      {
        h: 'Give the full price',
        p: 'Include VAT if you charge it, and say if taking the waste away costs extra.',
        src: ['Clear and accurate prices (CMA)', 'https://www.gov.uk/government/publications/price-transparency-cma209/providing-clear-and-accurate-information-about-prices-summary'],
      },
      {
        h: 'Ask before you show a garden',
        p: 'Hide house numbers, neighbours’ windows and anything that shows how to get in.',
      },
    ],
    example: {
      label: 'Example gardening business',
      cards: [
        { day: 0, time: '08:00', channel: 'facebook', cp: 'We have space for three more regular gardens on Thursdays. Send us your postcode area and a photo and we’ll tell you what a visit costs.' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'Planting out seedlings? Water them well before and after. It helps the roots settle into their new soil.' },
        { day: 4, time: '16:30', channel: 'facebook', cp: 'We check every hedge for nests before we cut. If yours needs doing, tell us now and we’ll book it in for September.' },
      ],
    },
    faq: [
      ['What if the weather changes?', 'It will. Look at the week’s posts when you look at the forecast, and move the lawn post if it’s going to pour. Keep one about pruning or planning for wet days.'],
      ['Can I share a customer’s garden?', 'Yes, if they agree. Give the town and leave out the address.'],
      ['What should I post in winter?', 'Finished gardens from the summer, planning advice and your dates for spring.'],
    ],
  },

  {
    slug: 'pet-businesses',
    group: 'Health, care and pets',
    one: 'a dog groomer or pet business',
    also: ['dog groomer', 'dog walker', 'pet sitter', 'kennels', 'cattery', 'dog trainer'],
    related: ['vets', 'gardeners-and-landscapers'],
    checked: '22/12/2026',
    name: 'Dog groomers and pet businesses',
    short: 'Free slots, first visits and the rules on licences and claims.',
    title: 'Social media for dog groomers and pet businesses | Kanosena',
    description:
      'Plan a week of social posts for your UK dog grooming, walking or boarding business. See when to post in 2027, posts to fill in and the rules to know.',
    h1Html: '<span class="hl">Social media</span> for dog groomers and pet businesses',
    lede:
      'People everywhere will like a dog photo. The ones who book live nearby, so name the town, the service and the next free slot.',
    ideasIntro: 'You’ll never run out of photos. These give them something to say.',
    ideas: [
      ['Dog of the day', 'A calm, happy dog, what you did, and your next free slot. Ask the owner first.'],
      ['Free slots', 'The day, the time, the size of dog it suits and the price.'],
      ['First visits', 'What happens, how long it takes and when you’d stop.'],
      ['Care between visits', 'Brushing, paws and ears. Keep it general.'],
      ['Your certificates and cover', 'What you hold and who insures you. Say exactly what each one is.'],
      ['Holiday dates', 'Boarding places left and when trial stays are.'],
    ],
    year: [
      ['January', 'New puppies, and owners looking for a walker.'],
      ['April and May', 'Boarding for the summer holidays.'],
      ['June to August', 'Warm weather, coats and paws. Fewer walks in the heat.'],
      ['October and November', 'Fireworks and darker evenings.'],
      ['December', 'Last grooming dates, and Christmas boarding.'],
    ],
    rules: [
      {
        h: 'Show your licence number',
        p: 'In England most businesses that board dogs, at home or in kennels, or look after them by day need a council licence. The licence holder’s name and licence number must be clearly shown on any website you use for it. We suggest putting them on your social pages too. Other nations have their own rules.',
        src: ['Licensing guidance for animal activities (GOV.UK)', 'https://www.gov.uk/government/publications/animal-activities-licensing-guidance-for-local-authorities'],
      },
      {
        h: 'Never show an animal in distress',
        p: 'Animals in adverts must be well looked after and not harmed or distressed. Don’t post anything that could lead people to copy something unsafe.',
        src: ['Animals (ASA)', 'https://www.asa.org.uk/advice-online/animals.html'],
      },
      {
        h: 'Don’t claim to treat a condition',
        p: 'Saying a product treats a skin problem or anxiety is a medicinal claim, and you can’t make one for an unlicensed product even if you have evidence. Send people to their vet.',
        src: ['Animals (ASA)', 'https://www.asa.org.uk/advice-online/animals.html'],
      },
      {
        h: 'Ask the owner, and hide the details',
        p: 'Leave out surnames, addresses, name tags and the times and places you walk.',
      },
    ],
    example: {
      label: 'Example dog groomer',
      cards: [
        { day: 0, time: '09:00', channel: 'facebook', cp: 'We have a slot on Thursday at 2pm for a small or medium dog. Message us with your dog’s breed and when they were last groomed.' },
        { day: 2, time: '12:30', channel: 'instagram', cp: 'A puppy’s first visit here is short. They meet us, hear the dryer and have a brush. If they’ve had enough, we stop.' },
        { day: 5, time: '10:00', channel: 'instagram', cp: 'Two minutes with a brush behind the ears each day helps to stop knots. If the coat is already matted, don’t cut it. Give us a call.' },
      ],
    },
    faq: [
      ['Do I need permission to post a dog?', 'Ask the owner. A tick box on your booking form works, as long as they can say no.'],
      ['What if the slot goes?', 'Comment “taken, thank you” so nobody rings in vain, and mention your next free day while you’re there.'],
      ['How do I reach local owners?', 'Name the town or area in the words. In local Facebook groups, post by hand and follow the group’s rules.'],
    ],
  },

  {
    slug: 'photographers-and-weddings',
    group: 'Leisure and events',
    one: 'a wedding photographer or supplier',
    also: ['photographer', 'videographer', 'florist', 'cake maker', 'wedding venue', 'wedding planner', 'dj', 'events'],
    related: ['bnbs-and-holiday-lets', 'hair-and-beauty-salons'],
    checked: '22/12/2026',
    name: 'Photographers and wedding suppliers',
    short: 'Dates left, real weddings, and permission to share pictures.',
    title: 'Social media for photographers and weddings | Kanosena',
    description:
      'Plan a week of social posts for your UK photography or wedding business. See when couples start looking, posts to fill in and the rules on permission.',
    h1Html: '<span class="hl">Social media</span> for photographers and wedding suppliers',
    lede:
      'Couples are choosing a person as well as a portfolio. Let them see who’ll turn up on the day, and be clear about the dates you have left.',
    ideasIntro: 'Couples and families are choosing a person as well as a picture.',
    ideas: [
      ['Who you are', 'Your face, how you work and where. One post like this now and then.'],
      ['One real wedding', 'A few pictures, one true moment and a credit for every supplier. Ask the couple first.'],
      ['Dates left', 'Which Saturdays are free this year and next, and what a weekday costs.'],
      ['Venues you know', 'Where the light is best and what you do if it rains.'],
      ['How the day runs', 'How long group photos take, when flowers arrive, when the cake is set up.'],
      ['Family and portrait sessions', 'How long, where, what people get and the full price.'],
    ],
    year: [
      ['January', 'Newly engaged couples start planning.'],
      ['February and March', 'Mothering Sunday vouchers and spring family sessions.'],
      ['May to September', 'Wedding season. Save pictures for the winter.'],
      ['August', 'Searches for wedding venues rise again. Share this summer’s weddings.'],
      ['October and November', 'Christmas portraits and last dates for prints.'],
    ],
    rules: [
      {
        h: 'Put permission in the contract',
        p: 'Usually the photographer owns the copyright, but people who pay for private photos can have a right to privacy in them. Agree in writing what you may post.',
        src: ['Copyright and GDPR for photographers (Intellectual Property Office)', 'https://ipo.blog.gov.uk/2019/06/11/copyright-and-gdpr-for-photographers/'],
      },
      {
        h: 'Keep a record of who said yes',
        p: 'A photo of someone who can be recognised is usually personal data. Note who agreed, and take a picture down if they change their mind.',
        src: ['Copyright and GDPR for photographers (Intellectual Property Office)', 'https://ipo.blog.gov.uk/2019/06/11/copyright-and-gdpr-for-photographers/'],
      },
      {
        h: 'Give the full price',
        p: 'A package price must include VAT and any travel charge people can’t avoid.',
        src: ['Clear and accurate prices (CMA)', 'https://www.gov.uk/government/publications/price-transparency-cma209/providing-clear-and-accurate-information-about-prices-summary'],
      },
      {
        h: 'Say when it’s a styled shoot',
        p: 'Models in a borrowed dress aren’t clients. Say so in the post.',
      },
      {
        h: 'Take extra care with children',
        p: 'Ask a parent, and leave out names and schools.',
      },
    ],
    example: {
      label: 'Example wedding photographer',
      cards: [
        { day: 0, time: '19:00', channel: 'instagram', cp: 'If we haven’t met: I photograph relaxed weddings across the county. I’ll help with the group shots, then keep out of the way for the rest.' },
        { day: 2, time: '12:30', channel: 'facebook', cp: 'I have two Saturdays left next summer, and plenty of weekdays. Send me your date and venue and I’ll tell you if I’m free.' },
        { day: 5, time: '10:00', channel: 'instagram', cp: 'Try to keep your list of group photos to eight. It leaves you more time with your guests.' },
      ],
    },
    faq: [
      ['When should I post a wedding?', 'Once the couple have seen their pictures and agreed. Check the other suppliers’ names before it goes out.'],
      ['What if a date gets booked?', 'Take that date out of any post that still offers it. Couples plan around what you tell them, so do it the day you’re booked.'],
      ['Can I use this if I’m a florist or cake maker?', 'Yes. The dates and the permission rules are the same. Credit the photographer whose pictures you use, and ask them first.'],
    ],
  },

  {
    slug: 'bnbs-and-holiday-lets',
    group: 'Leisure and events',
    one: 'a B&B or holiday let',
    also: ['bed and breakfast', 'guest house', 'guesthouse', 'hotel', 'airbnb', 'holiday cottage', 'campsite', 'glamping'],
    related: ['travel-agents', 'photographers-and-weddings'],
    checked: '22/12/2026',
    name: 'B&Bs and holiday lets',
    short: 'Gaps to fill, past guests and what your adverts must show.',
    title: 'Social media for B&Bs and holiday lets | Kanosena',
    description:
      'Plan a week of social posts for your UK B&B, guest house or holiday let. See when guests start looking in 2027, posts to fill in and the rules to know.',
    h1Html: '<span class="hl">Social media</span> for B&amp;Bs and holiday lets',
    lede:
      'Your past guests are the easiest to bring back. Share what’s good nearby, be honest about the season, and post a gap while there’s still time to fill it.',
    ideasIntro: 'The view is a start. Then tell people what it’s like to stay.',
    ideas: [
      ['Gaps to fill', 'The dates, who it sleeps and the full price. Post it a few weeks before.'],
      ['What’s good this week', 'Somewhere you went yourself, and what you honestly thought.'],
      ['Breakfast', 'The real plate, and who supplies what’s on it.'],
      ['Bringing the dog', 'Which rooms, what it costs and the best walk from the door.'],
      ['Who guests will meet', 'You, at the door, and why you took the place on.'],
      ['Getting in and around', 'Steps, parking and bathrooms. It helps people decide.'],
    ],
    year: [
      ['January', 'People plan the year. Share your best dates.'],
      ['March or April', 'Easter and the start of the season.'],
      ['May', 'Two bank holiday weekends.'],
      ['July and August', 'School holidays and last-minute gaps.'],
      ['September to November', 'Quieter breaks, walks and half term.'],
      ['December', 'Christmas and New Year stays, and vouchers.'],
    ],
    rules: [
      {
        h: 'In Scotland, show your licence number',
        p: 'Any advert for a short-term let must show the licence number, the most guests allowed and the energy rating, if you need to have one. That covers adverts online and in print, so include them in posts.',
        src: ['Short-term lets licensing: guidance for hosts (Scottish Government)', 'https://www.gov.scot/publications/short-term-lets-licensing-scheme-part-1-guidance-hosts-operators/pages/5/'],
      },
      {
        h: 'Check whether you have to register',
        p: 'In Wales, you must register with the Welsh Revenue Authority by 31/03/2027 if you take bookings for 31 nights or less, and that includes B&Bs and holiday lets. England’s register for short-term lets opens on 23/03/2027. The government has said it won’t affect hotels, hostels or B&Bs. It hasn’t said when registering becomes compulsory, so check GOV.UK if you run a holiday let. In Northern Ireland, you need a Tourism NI certificate before you take guests.',
        src: ['Register your visitor accommodation in Wales (Welsh Government)', 'https://www.gov.wales/register-visitor-accommodation-wales'],
        src2: ['Short-term lets, 17/12/2026 (Hansard)', 'https://hansard.parliament.uk/commons/2026-12-17/debates/74BF4DE5-B5C2-418D-8FBC-592F8F35848B/Short-TermLetsRegulation'],
        src3: ['Tourist accommodation in Northern Ireland (GOV.UK)', 'https://www.gov.uk/tourist-accommodation-certification-northern-ireland'],
      },
      {
        h: 'Got an energy certificate? Show the rating',
        p: 'In England and Wales, some holiday lets need an energy performance certificate. If yours has one, adverts must show the rating, and adverts online count.',
        src: ['Energy performance certificates guide (GOV.UK)', 'https://www.gov.uk/government/publications/energy-performance-certificates-for-the-construction-sale-and-let-of-dwellings/a-guide-to-energy-performance-certificates-for-the-marketing-sale-and-let-of-dwellings'],
      },
      {
        h: 'Include cleaning fees and visitor levies',
        p: 'If guests can’t avoid a charge, it belongs in the price you show. That includes visitor levies: Edinburgh’s began in July 2026, and Glasgow, Aberdeen and others start in 2027. Bookings taken now for later stays may already need to include one, so check your council’s dates.',
        src: ['Clear and accurate prices (CMA)', 'https://www.gov.uk/government/publications/price-transparency-cma209/providing-clear-and-accurate-information-about-prices-summary'],
      },
      {
        h: 'Only show logos you’re entitled to',
        p: 'Take membership logos off your page and pictures once a membership ends. We’d do the same with old stars and awards.',
        src: ['Membership logos and claims of approval (Business Companion)', 'https://businesscompanion.info/en/quick-guides/fair-trading/membership-logos-and-claims-of-approval'],
      },
      {
        h: 'Keep guests private and the house safe',
        p: 'Don’t say who’s staying now, and don’t post anything that shows when a house will be empty.',
      },
    ],
    example: {
      label: 'Example guest house',
      cards: [
        { day: 0, time: '08:45', channel: 'facebook', cp: 'The bluebells are out in the woods behind us. It’s about a twenty-minute walk from our door, and the tea room at the far end is open until four.' },
        { day: 2, time: '12:30', channel: 'instagram', cp: 'Scrambled eggs on toast this morning, with eggs from the farm down the lane. Tell us when you book if there’s anything you can’t eat.' },
        { day: 4, time: '17:00', channel: 'facebook', cp: 'Dogs are welcome in two of our rooms. There’s a towel by the back door and a good walk straight from the garden gate.' },
      ],
    },
    faq: [
      ['What if the gap gets booked?', 'Delete the post about it, so nobody sets their heart on a weekend that’s gone. Then post the next free dates.'],
      ['Can I ask people to book direct?', 'Check the terms of any booking site you use, then say what guests really get by coming to you.'],
      ['What can I post out of season?', 'What it’s honestly like, what’s open and when you’re next free.'],
    ],
  },

  // The second set, in professions.mjs.
  ...professions,
];

// The hub page at /social-media-for/
export const hub = {
  title: 'Social media guides for UK small businesses | Kanosena',
  description:
    'Free social media guides for UK small businesses. See what to post in your trade, the advertising rules to know and the dates to plan around in 2027.',
  h1Html: 'Social media guides for <em>your line of work</em>',
  lede:
    'What to post, when to start and the advertising rules to know, with posts to copy. Free to read, with no sign-up.',
};
