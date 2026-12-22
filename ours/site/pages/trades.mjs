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

export const CHECKED = '27/11/2026';

// Day indices match the demo calendar, starting at 0 for Monday.

export const trades = [
  {
    slug: 'restaurants-and-cafes',
    name: 'Restaurants, cafés and pubs',
    short: 'Specials, bookings, events and the drinks advertising rules.',
    title: 'Social media for restaurants, cafés and pubs | Kanosena',
    description:
      'Plan a week of social posts for your UK restaurant, café or pub. Try a sample calendar and check the rules for food and drink advertising.',
    eyebrow: 'For restaurants, cafés and pubs',
    h1Html: '<span class="hl">Social media</span> for restaurants, cafés and pubs',
    lede:
      'Lunch bookings and late openings need different reminders. Plan a week around when customers make their plans, then check the rules for food and drink posts.',
    ideasIntro: 'Posts that give people a reason to visit, and a reason to come back.',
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
        { day: 0, time: '08:00', channel: 'instagram', kick: 'From today', big: 'Mince pie season', cp: 'Mince pies are on the counter from today, made in our kitchen every morning. Grab one with your coffee on the way in.', art: { bg: '#2E4B3C', fg: '#F6EFD9', acc: '#E9B949', font: 'Georgia,"Times New Roman",serif' } },
        { day: 2, time: '12:00', channel: 'facebook', kick: 'Book now', big: 'Weekday Christmas lunches', cp: 'We still have tables for Christmas lunch on weekdays in December. Book on our website or give us a ring.', art: { bg: '#F6EFD9', fg: '#2E4B3C', acc: '#B5492F', font: 'Georgia,"Times New Roman",serif' } },
        { day: 4, time: '17:00', channel: 'instagram', kick: 'Opening hours', big: 'Open till 9pm Fridays', cp: 'We are open until 9pm every Friday in December. Come in out of the cold.', art: { bg: '#E9B949', fg: '#2E4B3C', acc: '#2E4B3C', font: 'Georgia,"Times New Roman",serif' } },
      ],
    },
    faq: [
      ['How far ahead should I plan an offer?', 'Work back from when people need to book. Check the price, dates and availability again before the reminder goes out.'],
      ['What if the menu changes?', 'Edit the scheduled post or cancel it before it goes out. Check the picture as well as the words.'],
      ['Do I need to take photos?', 'A regular Facebook Page update can be text only. For an Instagram feed post, bring a picture you have permission to use.'],
    ],
  },

  {
    slug: 'hair-and-beauty-salons',
    name: 'Hair and beauty salons',
    short: 'Your work, free appointments, vouchers and the Botox advertising rule.',
    title: 'Social media for hair and beauty salons | Kanosena',
    description:
      'Plan social posts for a UK hair or beauty salon. Schedule appointment reminders, share aftercare tips and check the advertising rules.',
    eyebrow: 'For hair salons, barbers, nail and beauty salons',
    h1Html: '<span class="hl">Social media</span> for hair and beauty salons',
    lede:
      'An empty chair on Friday needs an early reminder. A colour care tip can wait until the weekend. Try putting both in your salon calendar.',
    ideasIntro: 'Posts that show your work and give clients a reason to come back.',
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
        { day: 0, time: '09:00', channel: 'instagram', kick: 'December', big: 'Book your party hair', cp: 'December fills up quickly. If you want your hair done for a Christmas do, book now so we can fit you in.', art: { bg: '#1E1B2E', fg: '#F7E7E1', acc: '#E7A4B0', font: '"Didot","Bodoni MT",Georgia,serif' } },
        { day: 2, time: '12:30', channel: 'facebook', kick: 'Gift vouchers', big: 'Vouchers in any amount', cp: 'Gift vouchers are available in any amount, in the salon or online. An easy present for someone who deserves a treat.', art: { bg: '#F7E7E1', fg: '#1E1B2E', acc: '#934258', font: '"Didot","Bodoni MT",Georgia,serif' } },
        { day: 4, time: '18:00', channel: 'instagram', kick: 'Aftercare', big: 'Keep your colour bright', cp: 'A quick tip from our colourists: wash with cooler water and a colour-safe shampoo to help your colour last.', art: { bg: '#E7A4B0', fg: '#1E1B2E', acc: '#1E1B2E', font: '"Didot","Bodoni MT",Georgia,serif' } },
      ],
    },
    faq: [
      ['What if someone takes the last appointment?', 'Cancel the scheduled reminder or update the availability before it goes out.'],
      ['Can I share a client photo?', 'Get their agreement first. Check that nobody else appears in the background or in the mirror.'],
      ['When should I schedule aftercare tips?', 'Try the evening after a busy day of appointments, while clients are thinking about caring for their new style.'],
    ],
  },

  {
    slug: 'tradespeople',
    name: 'Plumbers, electricians and builders',
    short: 'Finished jobs, seasonal reminders and the rules on logos and reviews.',
    title: 'Social media for tradespeople | Kanosena',
    description:
      'Plan social posts around jobs and seasonal reminders. A sample calendar and advertising rules for UK plumbers, electricians, builders and roofers.',
    eyebrow: 'For plumbers, electricians, heating engineers, builders and roofers',
    h1Html: '<span class="hl">Social media</span> for plumbers, electricians and builders',
    lede:
      'A winter service reminder can go in the calendar before the first cold spell. See how to fit practical tips and examples of finished jobs around it.',
    ideasIntro: 'Posts that show you are local, reliable and good at what you do.',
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
      ['September', 'Gas Safety Week runs each September: a good moment for safety reminders if you are Gas Safe registered.'],
      ['October and November', 'Boiler services before winter, gutter checks, and bleeding radiators when the heating goes on.'],
      ['December', 'Christmas hours, emergency cover, and when you are back after the holidays.'],
    ],
    rules: [
      {
        h: 'Only show logos you are entitled to',
        p: 'It is against the law to display a trust mark, quality mark or membership logo you aren’t authorised to use, or to claim an approval you don’t have. Trading Standards’ guidance singles out the Gas Safe logo.',
        src: ['Membership logos and claims of approval (Business Companion)', 'https://businesscompanion.info/en/quick-guides/fair-trading/membership-logos-and-claims-of-approval'],
      },
      {
        h: 'Gas work needs Gas Safe registration',
        p: 'Engineers doing gas work in people’s homes must be on the Gas Safe Register, the only scheme approved under the Gas Safety (Installation and Use) Regulations 1998.',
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
        { day: 0, time: '07:30', channel: 'facebook', kick: 'Winter', big: 'Boiler playing up?', cp: 'Cold mornings are when boilers show they need attention. We still have service slots in December, so give us a call to book yours.', art: { bg: '#0E3B66', fg: '#FFFFFF', acc: '#FF8A00', font: '"Arial Narrow","Roboto Condensed",Arial,sans-serif', weight: 800, upper: true } },
        { day: 2, time: '12:00', channel: 'facebook', kick: 'Quick tip', big: 'Find your stopcock', cp: 'Do you know where your stopcock is? It is often under the kitchen sink. Finding it now saves a panic if a pipe ever bursts.', art: { bg: '#FFFFFF', fg: '#0E3B66', acc: '#9A4800', font: '"Arial Narrow","Roboto Condensed",Arial,sans-serif', weight: 800, upper: true } },
        { day: 4, time: '17:00', channel: 'instagram', kick: 'Christmas', big: 'On call for emergencies', cp: 'We are on call for heating and plumbing emergencies over Christmas. Our holiday hours are on our website.', art: { bg: '#FF8A00', fg: '#0E3B66', acc: '#0E3B66', font: '"Arial Narrow","Roboto Condensed",Arial,sans-serif', weight: 800, upper: true } },
      ],
    },
    faq: [
      ['Can I plan posts between jobs?', 'Yes. Write up a job while the details are fresh, then choose a time when you can take enquiries.'],
      ['Should I include a trade badge?', 'Check your registration is current and covers the work shown before using a scheme logo.'],
      ['Can I post to my business Facebook Page?', 'Check Add Channel in your workspace. If available, connect the Page and select it in Calendar.'],
    ],
  },

  {
    slug: 'estate-agents',
    name: 'Estate and letting agents',
    short: 'Listings, local guides and the material information rules.',
    title: 'Social media for estate agents | Kanosena',
    description:
      'Plan social posts for UK estate and letting agents. Try a sample week of listings and local updates, and check material information rules.',
    eyebrow: 'For estate and letting agents',
    h1Html: '<span class="hl">Social media</span> for estate and letting agents',
    lede:
      'Give a new listing room in the calendar alongside local news and advice for landlords. Check the details again before a scheduled property post goes out.',
    ideasIntro: 'Posts that show sellers and landlords how well you know the area.',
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
        { day: 0, time: '08:30', channel: 'facebook', kick: 'Just listed', big: '3-bed semi near the station', cp: 'Just listed: a three-bedroom semi-detached house close to the station. £325,000, freehold, EPC rating C, council tax band C. Full details and viewings on our website.', art: { bg: '#1C2B4A', fg: '#F7F5F0', acc: '#C9A45C', font: 'Georgia,"Times New Roman",serif', italic: true } },
        { day: 2, time: '12:00', channel: 'facebook', kick: 'For landlords', big: 'One rent, no bidding', cp: 'Letting a home in England? Your advert must give one rent, and you can’t accept more than that. There’s a plain-English guide for landlords on our website, and we are happy to talk it through.', art: { bg: '#F7F5F0', fg: '#1C2B4A', acc: '#735520', font: 'Georgia,"Times New Roman",serif', italic: true } },
        { day: 4, time: '17:30', channel: 'instagram', kick: 'Thinking of moving?', big: 'Book a free valuation', cp: 'Thinking about a move in the new year? Book a free valuation and we will tell you what your home could sell for.', art: { bg: '#C9A45C', fg: '#1C2B4A', acc: '#1C2B4A', font: 'Georgia,"Times New Roman",serif', italic: true } },
      ],
    },
    faq: [
      ['Do you replace the property portals?', 'No. Use the calendar to plan social posts alongside your listings. Link back to the full particulars.'],
      ['What if a property goes under offer?', 'Review any upcoming posts about that property and update or cancel them before they go out.'],
      ['Can I plan for LinkedIn Pages?', 'LinkedIn Pages are on the way. Check Add Channel in your workspace before planning a post.'],
    ],
  },

  {
    slug: 'accountants',
    name: 'Accountants and bookkeepers',
    short: 'Tax deadlines, Making Tax Digital and how you describe your firm.',
    title: 'Social media for accountants | Kanosena',
    description:
      'Plan reminders around UK tax dates. Try a sample social media calendar for accountants and bookkeepers and check the rules for describing your firm.',
    eyebrow: 'For accountants and bookkeepers',
    h1Html: '<span class="hl">Social media</span> for accountants and bookkeepers',
    lede:
      'A reminder is worth more while clients still have time to act. Work back from the deadline to plan when to ask for records and when to follow up.',
    ideasIntro: 'Posts that keep you in mind when a deadline comes round.',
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
        { day: 0, time: '08:00', channel: 'facebook', kick: 'Self Assessment', big: 'Two months to 31 January', cp: 'The online Self Assessment deadline is 31/01/2027. If you would like us to do your return, send us your records before Christmas and we will take it from there.', art: { bg: '#0F3D3A', fg: '#FFFFFF', acc: '#7FD1AE', font: '"Helvetica Neue",Arial,sans-serif', weight: 700 } },
        { day: 2, time: '12:00', channel: 'facebook', kick: 'Making Tax Digital', big: 'Over £30,000? April 2027', cp: 'Sole trader or landlord with qualifying income over £30,000 in the 2025 to 2026 tax year? Making Tax Digital for Income Tax applies to you from April 2027. We can help you get set up.', art: { bg: '#FFFFFF', fg: '#0F3D3A', acc: '#216E55', font: '"Helvetica Neue",Arial,sans-serif', weight: 700 } },
        { day: 4, time: '16:00', channel: 'instagram', kick: 'Quick tip', big: 'Snap every receipt', cp: 'Take a photo of each business receipt as you go. It makes your tax return much quicker to put together.', art: { bg: '#7FD1AE', fg: '#0F3D3A', acc: '#0F3D3A', font: '"Helvetica Neue",Arial,sans-serif', weight: 700 } },
      ],
    },
    faq: [
      ['Is LinkedIn included?', 'LinkedIn Pages are on the way. Check Add Channel in your workspace for supported accounts.'],
      ['How can I keep a reminder general?', 'State who the deadline applies to and where to check the details. Keep individual tax questions private.'],
      ['Can I add my own news?', 'Yes. Put a change to your office hours in the calendar alongside your deadline reminders.'],
    ],
  },

  {
    slug: 'dental-practices',
    name: 'Dental practices',
    short: 'New patients, oral health tips and what the GDC expects.',
    title: 'Social media for dental practices | Kanosena',
    description:
      'Plan a week of social posts for a UK dental practice, from patient updates to everyday tips. Review the GDC advertising rules.',
    eyebrow: 'For dental practices',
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
        p: 'The GDC says advertising must not mislead or create an unjustified expectation about results. When you promote a treatment on social media, make clear it may not suit every patient.',
        src: ['Guidance on advertising (General Dental Council)', 'https://www.gdc-uk.org/standards-guidance/standards-and-guidance/gdc-guidance-for-dental-professionals/guidance-on-advertising'],
      },
      {
        h: 'Show GDC numbers',
        p: 'The GDC expects advertising to include the dental professional’s GDC registration number, including on websites where they are named.',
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
        { day: 0, time: '08:00', channel: 'facebook', kick: 'New patients', big: 'Now taking new patients', cp: 'We are taking on new private patients for check-ups and hygiene appointments. Find out more and book on our website.', art: { bg: '#E9F4F7', fg: '#0B4F6C', acc: '#11637A', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
        { day: 2, time: '12:30', channel: 'instagram', kick: 'Healthy teeth', big: 'Two minutes, twice a day', cp: 'Brushing for two minutes, twice a day, with a fluoride toothpaste is one of the simplest things you can do for your teeth.', art: { bg: '#0B4F6C', fg: '#FFFFFF', acc: '#7FD8EA', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
        { day: 4, time: '17:00', channel: 'facebook', kick: 'Christmas', big: 'Our holiday opening hours', cp: 'Our Christmas and New Year opening hours are on our website, along with who to call if you need urgent care while we are closed.', art: { bg: '#11637A', fg: '#FFFFFF', acc: '#D0F2FB', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
      ],
    },
    faq: [
      ['How should I describe our team?', 'Use the names and titles you’ve checked against the register. Check again if the team changes.'],
      ['Do I need clinical photos?', 'A text update on a Facebook Page can cover practice hours or what to bring to a first appointment.'],
      ['Which accounts can I use?', 'Check Add Channel in your workspace. For Instagram, you need a professional account linked to a Facebook Page.'],
    ],
  },
  {
    slug: 'independent-shops',
    checked: '22/12/2026',
    name: 'Independent shops',
    short: 'New stock, gift dates and the rules for sales and giveaways.',
    title: 'Social media for independent shops | Kanosena',
    description:
      'Plan a week of social posts for your UK independent shop. See gift dates for 2027, posts to fill in and the rules for prices, sales and giveaways.',
    eyebrow: 'For independent shops',
    h1Html: '<span class="hl">Social media</span> for independent shops',
    lede:
      'Something new arrives most weeks, so you’re rarely short of a post. Show the item, the price and when you’re open, and plan ahead for the big gift dates.',
    ideasIntro: 'Posts that bring local people through the door this week.',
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
        { day: 0, time: '09:00', channel: 'instagram', kick: 'Just in', big: 'Hand-thrown mugs, £18', cp: 'New on the shelf this morning: hand-thrown stoneware mugs in three colours, £18 each. We’re open until 5.30pm.', art: { bg: '#5B2A3C', fg: '#FBEFE6', acc: '#F2B36B', font: 'Georgia,"Times New Roman",serif' } },
        { day: 3, time: '12:00', channel: 'facebook', kick: 'Late night', big: 'Open till 8pm Thursday', cp: 'We’re open until 8pm tonight, with free gift wrapping on everything. Pop in after work.', art: { bg: '#FBEFE6', fg: '#5B2A3C', acc: '#A8482F', font: 'Georgia,"Times New Roman",serif' } },
        { day: 5, time: '08:30', channel: 'instagram', kick: 'Gifts under £20', big: 'Three we’d love to get', cp: 'Looking for a present under £20? Our picks this week: a beeswax candle, a linen tea towel and a tin of fudge.', art: { bg: '#F2B36B', fg: '#5B2A3C', acc: '#5B2A3C', font: 'Georgia,"Times New Roman",serif' } },
      ],
    },
    faq: [
      ['What if an item sells out?', 'Edit or cancel any post still waiting to go out. For a post that’s already up, add a comment to say it’s gone.'],
      ['Should I put the price in the post?', 'Yes, if you can. It saves people asking, as long as it’s the full price.'],
      ['Do I need to post every day?', 'No. Pick a number you can keep up in a busy week.'],
    ],
  },

  {
    slug: 'gyms-and-studios',
    checked: '22/12/2026',
    name: 'Gyms and fitness studios',
    short: 'Beginners, class spaces and the rules on results and prices.',
    title: 'Social media for gyms and fitness studios | Kanosena',
    description:
      'Plan a week of social posts for your UK gym, yoga or Pilates studio. See when to post in 2027, posts to fill in and the rules on results and prices.',
    eyebrow: 'For gyms, studios and personal trainers',
    h1Html: '<span class="hl">Social media</span> for gyms and studios',
    lede:
      'Many people want to start and feel nervous about it. Show them who’ll meet them at the door, then say exactly when to turn up and what it costs.',
    ideasIntro: 'Posts that make a first visit feel possible.',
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
        { day: 0, time: '07:00', channel: 'instagram', kick: 'This week', big: 'Four spaces, Tuesday yoga', cp: 'We have four spaces in Tuesday’s 6.30pm yoga class. It suits complete beginners, and we have mats you can borrow. Book on our website.', art: { bg: '#123C5A', fg: '#FFFFFF', acc: '#FFB45C', font: '"Helvetica Neue",Arial,sans-serif', weight: 700 } },
        { day: 2, time: '12:30', channel: 'facebook', kick: 'First time?', big: 'We’ll meet you at the door', cp: 'Never been to a class before? One of our coaches will meet you at the door, show you round and help you set up. You don’t need to be fit to start.', art: { bg: '#FFB45C', fg: '#123C5A', acc: '#123C5A', font: '"Helvetica Neue",Arial,sans-serif', weight: 700 } },
        { day: 4, time: '17:00', channel: 'instagram', kick: 'Saturday', big: 'Coffee after class', cp: 'A few of us go for a coffee after Saturday’s 9am class. New faces are always welcome.', art: { bg: '#EAF3F8', fg: '#123C5A', acc: '#1F6A9A', font: '"Helvetica Neue",Arial,sans-serif', weight: 700 } },
      ],
    },
    faq: [
      ['What if a class fills up?', 'Edit or cancel the post before it goes out, or change it to the next class with space.'],
      ['Can I share a member’s progress?', 'Yes, with their written permission and in their own words. Avoid numbers on the scales.'],
      ['When should I post class spaces?', 'Try Sunday evening, when people plan their week, and see what works for you.'],
    ],
  },

  {
    slug: 'gardeners-and-landscapers',
    checked: '22/12/2026',
    name: 'Gardeners and landscapers',
    short: 'Before and afters, busy months, nesting birds and garden waste.',
    title: 'Social media for gardeners and landscapers | Kanosena',
    description:
      'Plan a week of social posts for your UK gardening or landscaping business. See when to post in 2027, posts to fill in and the rules on nests and waste.',
    eyebrow: 'For gardeners and landscapers',
    h1Html: '<span class="hl">Social media</span> for gardeners and landscapers',
    lede:
      'Your work changes with the seasons, and so does the number of people looking for it. Take photos all summer, then use them when it’s quiet.',
    ideasIntro: 'Posts that show what you do and where you do it.',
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
        p: 'If you take garden waste away, check you’re registered to carry it. The new permit rules start on 22/07/2027, and permit numbers will have to be shown in adverts, online and on vehicles. An upper-tier registration lasts until it expires, and then you apply for a permit.',
        src: ['Waste reforms (Norton Rose Fulbright)', 'https://www.nortonrosefulbright.com/en/insights/publications/2026/12/waste-reforms-uk-wide-digital-tracking-and-new-permits-for-carr'],
      },
      {
        h: 'Lower-tier waste registrations will end',
        p: 'A lower-tier registration has no expiry date, so it has its own deadline. The government says you’ll have 12 months from the start of the new rules to get a permit or register an exemption. After that, the registration stops counting.',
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
        { day: 0, time: '08:00', channel: 'facebook', kick: 'Space on our round', big: 'Three regular spots left', cp: 'We have space for three more regular gardens on Thursdays. Send us your postcode area and a photo and we’ll tell you what a visit costs.', art: { bg: '#24452B', fg: '#F4F1E4', acc: '#E7C24B', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
        { day: 2, time: '12:00', channel: 'instagram', kick: 'Job of the month', big: 'Mulch your borders', cp: 'If you only do one job this month, put a layer of mulch on your borders. It holds in moisture and keeps weeds down.', art: { bg: '#E7C24B', fg: '#24452B', acc: '#24452B', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
        { day: 4, time: '16:30', channel: 'facebook', kick: 'Hedges', big: 'We check for nests first', cp: 'We check every hedge for nests before we cut. If yours needs doing, tell us now and we’ll book it in for September.', art: { bg: '#F4F1E4', fg: '#24452B', acc: '#4B7337', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
      ],
    },
    faq: [
      ['What if the weather changes?', 'Check the next few days’ posts when you check the forecast. You can edit or cancel a post before it goes out.'],
      ['Can I share a customer’s garden?', 'Yes, if they agree. Give the town and leave out the address.'],
      ['What should I post in winter?', 'Finished gardens from the summer, planning advice and your dates for spring.'],
    ],
  },

  {
    slug: 'pet-businesses',
    checked: '22/12/2026',
    name: 'Dog groomers and pet businesses',
    short: 'Free slots, first visits and the rules on licences and claims.',
    title: 'Social media for dog groomers and pet businesses | Kanosena',
    description:
      'Plan a week of social posts for your UK dog grooming, walking or boarding business. See when to post in 2027, posts to fill in and the rules to know.',
    eyebrow: 'For groomers, walkers, sitters and boarders',
    h1Html: '<span class="hl">Social media</span> for dog groomers and pet businesses',
    lede:
      'People everywhere will like a dog photo. The ones who book live nearby, so name the town, the service and the next free slot.',
    ideasIntro: 'Posts that turn a nice photo into a local booking.',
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
        { day: 0, time: '09:00', channel: 'facebook', kick: 'Free this week', big: 'Thursday at 2pm', cp: 'We have a slot on Thursday at 2pm for a small or medium dog. Message us with your dog’s breed and when they were last groomed.', art: { bg: '#3B2F63', fg: '#FFF6E6', acc: '#FF9E7A', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
        { day: 2, time: '12:30', channel: 'instagram', kick: 'First visits', big: 'Short, calm and no rush', cp: 'A puppy’s first visit here is short. They meet us, hear the dryer and have a brush. If they’ve had enough, we stop.', art: { bg: '#FFF6E6', fg: '#3B2F63', acc: '#B4472A', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
        { day: 5, time: '10:00', channel: 'instagram', kick: 'At home', big: 'Two minutes a day', cp: 'Two minutes with a brush behind the ears each day helps to stop knots. If the coat is already matted, don’t cut it. Give us a call.', art: { bg: '#FF9E7A', fg: '#3B2F63', acc: '#3B2F63', font: '"Trebuchet MS","Segoe UI",sans-serif', weight: 700 } },
      ],
    },
    faq: [
      ['Do I need permission to post a dog?', 'Ask the owner. A tick box on your booking form works, as long as they can say no.'],
      ['What if the slot goes?', 'Cancel the post if it hasn’t gone out, or take it down if it has.'],
      ['How do I reach local owners?', 'Name the town or area in the words. In local Facebook groups, post by hand and follow the group’s rules.'],
    ],
  },

  {
    slug: 'photographers-and-weddings',
    checked: '22/12/2026',
    name: 'Photographers and wedding suppliers',
    short: 'Dates left, real weddings, and permission to share pictures.',
    title: 'Social media for photographers and wedding suppliers | Kanosena',
    description:
      'Plan a week of social posts for your UK photography or wedding business. See when couples start looking, posts to fill in and the rules on permission.',
    eyebrow: 'For photographers, florists, cake makers and venues',
    h1Html: '<span class="hl">Social media</span> for photographers and wedding suppliers',
    lede:
      'Couples are choosing a person as well as a portfolio. Let them see who’ll turn up on the day, and be clear about the dates you have left.',
    ideasIntro: 'Posts that show your work and what you’re like to work with.',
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
        { day: 0, time: '19:00', channel: 'instagram', kick: 'Hello', big: 'I’m the one behind the camera', cp: 'If we haven’t met: I photograph relaxed weddings across the county. I’ll help with the group shots, then keep out of the way for the rest.', art: { bg: '#F3E9E2', fg: '#3A2A2A', acc: '#8A4B3C', font: 'Georgia,"Times New Roman",serif', italic: true } },
        { day: 2, time: '12:30', channel: 'facebook', kick: 'Next summer', big: 'Two Saturdays left', cp: 'I have two Saturdays left next summer, and plenty of weekdays. Send me your date and venue and I’ll tell you if I’m free.', art: { bg: '#3A2A2A', fg: '#F3E9E2', acc: '#E0B48C', font: 'Georgia,"Times New Roman",serif', italic: true } },
        { day: 5, time: '10:00', channel: 'instagram', kick: 'Planning tip', big: 'Keep the group list short', cp: 'Try to keep your list of group photos to eight. It leaves you more time with your guests.', art: { bg: '#E0B48C', fg: '#3A2A2A', acc: '#3A2A2A', font: 'Georgia,"Times New Roman",serif', italic: true } },
      ],
    },
    faq: [
      ['When should I post a wedding?', 'Once the couple have seen their pictures and agreed. Check the other suppliers’ names before it goes out.'],
      ['What if a date gets booked?', 'Edit or cancel any post that still says it’s free.'],
      ['Can I use this if I’m a florist or cake maker?', 'Yes. The dates and the permission rules are the same. Credit the photographer whose pictures you use, and ask them first.'],
    ],
  },

  {
    slug: 'bnbs-and-holiday-lets',
    checked: '22/12/2026',
    name: 'B&Bs and holiday lets',
    short: 'Gaps to fill, past guests and what your adverts must show.',
    title: 'Social media for B&Bs and holiday lets | Kanosena',
    description:
      'Plan a week of social posts for your UK B&B, guest house or holiday let. See when guests start looking in 2027, posts to fill in and the rules to know.',
    eyebrow: 'For B&Bs, guest houses and holiday lets',
    h1Html: '<span class="hl">Social media</span> for B&amp;Bs and holiday lets',
    lede:
      'Your past guests are the easiest to bring back. Share what’s good nearby, be honest about the season, and post a gap while there’s still time to fill it.',
    ideasIntro: 'Posts that fill gaps and bring guests back.',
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
        { day: 0, time: '08:45', channel: 'facebook', kick: 'This week', big: 'Bluebells are out', cp: 'The bluebells are out in the woods behind us. It’s about a twenty-minute walk from our door, and the tea room at the far end is open until four.', art: { bg: '#1E4D5C', fg: '#F6F1E7', acc: '#F0C987', font: 'Georgia,"Times New Roman",serif' } },
        { day: 2, time: '12:30', channel: 'instagram', kick: 'Breakfast', big: 'Eggs from down the lane', cp: 'Scrambled eggs on toast this morning, with eggs from the farm down the lane. Tell us when you book if there’s anything you can’t eat.', art: { bg: '#F0C987', fg: '#1E4D5C', acc: '#1E4D5C', font: 'Georgia,"Times New Roman",serif' } },
        { day: 4, time: '17:00', channel: 'facebook', kick: 'Bringing the dog?', big: 'Two dog-friendly rooms', cp: 'Dogs are welcome in two of our rooms. There’s a towel by the back door and a good walk straight from the garden gate.', art: { bg: '#F6F1E7', fg: '#1E4D5C', acc: '#2E6E62', font: 'Georgia,"Times New Roman",serif' } },
      ],
    },
    faq: [
      ['What if the gap gets booked?', 'Cancel the post if it hasn’t gone out, or take it down if it has.'],
      ['Can I ask people to book direct?', 'Check the terms of any booking site you use, then say what guests really get by coming to you.'],
      ['What can I post out of season?', 'What it’s honestly like, what’s open and when you’re next free.'],
    ],
  },
];

// The hub page at /social-media-for/
export const hub = {
  title: 'Social media guides for UK small businesses | Kanosena',
  description:
    'Free social media guides for UK small businesses. See what to post in your trade, the advertising rules to know and the dates to plan around in 2027.',
  eyebrow: 'Guides for UK small businesses',
  h1Html: '<span class="hl">Social media</span> for your trade',
  lede:
    'Choose your trade, try its example week in the calendar and adapt the posts to your own business. Each guide includes UK dates and advertising rules.',
};
