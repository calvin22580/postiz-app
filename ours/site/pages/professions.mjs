// OURS (2026-12-22): the second set of trade and profession guides. The same
// two shapes as trades.mjs and industries.mjs, whose rules apply here too, plus:
// - also: other names people type;
// - shot: a line describing the photo that suits each example post (no faces,
//   no seasons).
// Example posts stay true all year: no Christmas, no dated deadlines.

const ownSearches = ['Our look at UK Google searches, 2022 to 2025'];
const fullPrices = ['Clear and accurate prices (CMA)', 'https://www.gov.uk/government/publications/price-transparency-cma209/providing-clear-and-accurate-information-about-prices-summary'];
const logos = ['Membership logos and claims of approval (Business Companion)', 'https://businesscompanion.info/en/quick-guides/fair-trading/membership-logos-and-claims-of-approval'];

const parents = ['Childcare and early years survey of parents 2025 (DfE)', 'https://explore-education-statistics.service.gov.uk/find-statistics/childcare-and-early-years-survey-of-parents/2025'];
const nurseryPhotos = ['Digital devices, AI and data protection in the early years (DfE)', 'https://assets.publishing.service.gov.uk/media/6b10455f2554ec7bae04461b/HMGov_EYFS_digital_device_AI_and_data_protection_guidance.pdf'];
const legalChoice = ['How consumers are choosing legal services 2026 (Legal Services Consumer Panel)', 'https://www.legalservicesconsumerpanel.org.uk/wp-content/uploads/2026/07/26.07.06-How-consumers-are-choosing-legal-services-report-2026-FINAL.pdf'];
const solicitorsCode = ['Code of Conduct for Solicitors (SRA)', 'https://www.sra.org.uk/solicitors/standards-regulations/code-conduct-solicitors/'];
const vetChoice = ['Pet owner survey for the vets market investigation (Accent for the CMA)', 'https://assets.publishing.service.gov.uk/media/67a3aae008d82b458c553ce8/Quant_Market_Research_Report___Accent.pdf'];
const builderChoice = ['Homeowner survey 2026 (HomeOwners Alliance)', 'https://hoa.org.uk/wp-content/uploads/2026/07/2026-HomeOwner-survey-report-Final.pdf'];
const therapyViews = ['Public perceptions survey 2026 (BACP)', 'https://www.bacp.co.uk/about-us/about-bacp/bacp-public-perceptions-survey/'];
const therapySocial = ['Social media and the counselling professions (BACP)', 'https://www.bacp.co.uk/media/17896/bacp-caq-on-social-media-gpia040-may23.pdf'];

const socialPromotions = ['Financial promotions on social media, FG24/1 (FCA)', 'https://www.fca.org.uk/publication/finalised-guidance/fg24-1.pdf'];
const chooseAdviser = ['Choosing a financial adviser (MoneyHelper)', 'https://www.moneyhelper.org.uk/en/getting-help-and-advice/financial-advisers/choosing-a-financial-adviser'];
const testimonials = ['Claims in testimonials and endorsements (ASA)', 'https://www.asa.org.uk/advice-online/claims-in-testimonials-and-endorsements.html'];
const architectTitle = ['Title protection policy (ARB)', 'https://arb.org.uk/about-arb/regulate-use-title-architect/title-protection-policy/'];
const conductRegulations = ['Conduct Regulations overview (GOV.UK)', 'https://www.gov.uk/government/publications/conduct-regulations-2003-guidance-for-employment-agencies-and-employment-businesses/overview-of-the-conduct-regulations-2003'];
const manufacturingDay = ['National Manufacturing Day 2026 (Make UK)', 'https://www.makeuk.org/insights/blogs/national-manufacturing-day-2026-celebrating-people-behind-uk-industry'];
const careHomeAdvice = ['Consumer law advice for care homes (CMA)', 'https://assets.publishing.service.gov.uk/media/61b09fbde90e070448c520f0/CMA_care_homes_consumer_law_advice_----.pdf'];
const familyCare = ['How families find and choose care (Sapio Research for Log my Care)', 'https://www.logmycare.co.uk/hubfs/Family%20research/How%20families%20find%20and%20choose%20care%20(Q2-26)/How%20families%20find%20and%20choose%20care.pdf'];
const funeralOrder = ['Funerals Order: directors with four or fewer branches (CMA)', 'https://www.gov.uk/government/publications/working-with-the-funerals-market-investigation-order/funeral-directors-with-4-or-fewer-branches'];
const costOfDying = ['Cost of Dying Report 2026 (SunLife)', 'https://www.sunlife.co.uk/siteassets/documents/cost-of-dying/sunlife-cost-of-dying-report-2026.pdf'];
const opticalSurvey = ['Public perceptions research 2026 (General Optical Council)', 'https://optical.org/asset/A8951D0F%2DC036%2D4FA0%2D919732474B842908/'];
const tutorCode = ['Code of Practice (The Tutors’ Association)', 'https://thetutorsassociation.org.uk/wp-content/uploads/2026/06/The-Tutors-Association-Code-of-Practice-July-2025-v1.4-1.pdf'];

export const professions = [
  {
    slug: 'nurseries-and-childminders',
    group: 'Childcare and education',
    one: 'a nursery',
    also: ['nursery', 'childminder', 'pre-school', 'playgroup', 'childcare', 'day nursery'],
    checked: '22/12/2026',
    name: 'Nurseries and childminders',
    short: 'Funded hours, open days and keeping children’s photos private.',
    title: 'Social media for nurseries and childminders | Kanosena',
    description:
      'What a UK nursery or childminder can post without showing a child’s face, when parents look for places in 2027, and the DfE and Ofsted rules to know.',
    h1Html: '<span class="hl">Social media</span> for nurseries and childminders',
    lede:
      'Parents want to picture their child’s day with you. Show the room, the food and the garden, say when places come up, and keep the children themselves off the page.',
    ideasIntro: 'Posts that answer what parents ask on a visit.',
    ideas: [
      ['Places coming up', 'The age group, the days and the start date. Parents plan months ahead.'],
      ['The room before anyone arrives', 'Paint out, blocks stacked, coat pegs empty. It shows the day without showing a child.'],
      ['What’s for lunch', 'This week’s menu, and how you handle allergies.'],
      ['Funded hours, explained', 'Who can apply, by when, and what your setting charges extra for.'],
      ['Meet a key person', 'Their name, their room and what they trained in, with their agreement.'],
      ['Settling in', 'How many visits, who stays and what to bring on the first morning.'],
    ],
    yearIntro: 'The dates for funded hours are for working parents in England.',
    year: [
      ['January', 'Parents start looking, and spring funded places begin.'],
      ['March', 'Last month to apply for funded hours that start in April.'],
      ['May and June', 'Open days, before families settle September plans.'],
      ['August', 'Last month to apply for funded hours that start in September.'],
      ['September', 'New starters settle in, and searches rise again.'],
      ['December', 'The quietest month for new enquiries. Plan January’s posts.'],
    ],
    yearSrc: [['When to apply for free childcare (GOV.UK)', 'https://www.gov.uk/free-childcare-if-working/when-to-apply']],
    rules: [
      {
        h: 'Get written permission for each use of a photo',
        p: 'The Department for Education says permission should be in writing and cover the exact use, so a yes to the parents’ app isn’t a yes to Facebook. Parents can change their minds at any time.',
        src: nurseryPhotos,
      },
      {
        h: 'Crop other children out. Don’t blur them',
        p: 'The same guidance says blurring can be reversed by AI tools. It also says to keep identifiable pictures of children online to a minimum, and never to put them into AI tools.',
        src: nurseryPhotos,
      },
      {
        h: 'Be clear about what funded hours cover',
        p: 'In England, extras such as meals and nappies must be voluntary for funded hours, and can’t be a condition of the place. Your charges for them should be on your website, so link to them. Your council may exempt childminders and small settings.',
        src: ['Early education and childcare guidance (DfE)', 'https://www.gov.uk/government/publications/early-education-and-childcare--2/early-education-and-childcare-valid-from-1-april-2026'],
      },
      {
        h: 'Use your Ofsted badge with your report card',
        p: 'In England you’re free to promote your inspection results. If you share pages from your report card, show them with your official QR code badge.',
        src: ['QR code badges for inspection findings (Ofsted)', 'https://www.gov.uk/government/news/ofsted-launches-new-qr-code-badges-for-promoting-inspection-findings'],
      },
    ],
    example: {
      label: 'Example day nursery',
      cards: [
        { day: 0, time: '07:45', channel: 'facebook', cp: 'The toddler room is ready for the morning: play dough on the table, books in the corner and the garden door open. Come and see it on a visit.', shot: 'A tidy playroom with play dough and wooden toys on a low table, no children' },
        { day: 2, time: '12:15', channel: 'instagram', cp: 'Lentil bolognese today, with carrots the children helped to wash. We’ll talk through any allergies before your child’s first lunch.', shot: 'A small bowl of pasta and carrots on a child-height table' },
        { day: 4, time: '18:30', channel: 'facebook', cp: 'Not sure if you can get funded hours? Bring your questions when you visit and we’ll go through what’s covered and what costs extra.', shot: 'A row of empty coat pegs with small wellies underneath' },
      ],
    },
    faq: [
      ['What can a nursery post without showing children?', 'The room before opening, the menu, artwork with no name on it, the garden, the staff and what a first visit is like. All of it helps a parent picture the day.'],
      ['Can I post in a private parents’ group instead?', 'You can, but treat it as public. Anyone in the group can save or share a picture, so ask for permission in the same way.'],
      ['When should I post about September places?', 'Start in January, when more parents search for a nursery, and post again before your open days.'],
    ],
  },

  {
    slug: 'law-firms',
    group: 'Professional services and industry',
    one: 'a law firm',
    also: ['solicitor', 'solicitors', 'lawyer', 'conveyancer', 'conveyancing', 'wills', 'family law'],
    checked: '22/12/2026',
    name: 'Law firms',
    short: 'Plain-English explainers, fees and what the SRA expects.',
    title: 'Social media for law firms and solicitors | Kanosena',
    description:
      'What a UK law firm can post about wills, conveyancing and family law, when people search in 2027, and the SRA rules on publicity and confidentiality.',
    h1Html: '<span class="hl">Social media</span> for law firms',
    lede:
      'Most people meet a solicitor a few times in their life and don’t know what happens next. Explain one stage at a time, say who they’ll speak to, and keep every client out of it.',
    ideasIntro: 'Posts for people buying a home, making a will or going through a separation.',
    ideas: [
      ['One stage, explained', 'What searches are, what exchange means, what probate involves. One idea in each post.'],
      ['What to bring', 'The papers and proof of identity you need at a first meeting.'],
      ['How your fees work', 'What’s fixed, what isn’t, and the page that shows the prices.'],
      ['Meet the person who’ll handle it', 'Their job title, what they work on and how to reach them.'],
      ['Words people trip over', 'Executor, disbursement, tenants in common. Say it in one line.'],
      ['When the law changes', 'What’s new, who it affects and where the official guidance is.'],
    ],
    year: [
      ['January to March', 'More people look up making a will than at any other time.'],
      ['March to May', 'Home movers start asking about conveyancing.'],
      ['6 April', 'A new tax year. Check any figures in old posts.'],
      ['June', 'A quieter month for family law searches. Good for team posts.'],
      ['September and October', 'Questions pick up after the summer.'],
      ['December', 'Say when you close, and who to ring in an emergency.'],
    ],
    rules: [
      {
        h: 'Everything you publish must be accurate',
        p: 'The SRA’s code says publicity about your practice must be accurate and not misleading, and that includes what you say about charges. A post counts as publicity.',
        src: solicitorsCode,
      },
      {
        h: 'Don’t aim posts or messages at individuals',
        p: 'Solicitors must not make unsolicited approaches to members of the public, except to current or former clients. The SRA’s guidance includes approaches made online that target people individually. An ordinary post or advert is fine. Messaging someone because they posted about a divorce isn’t.',
        src: ['Marketing your services to the public (SRA)', 'https://www.sra.org.uk/solicitors/guidance/marketing-public/'],
      },
      {
        h: 'A won case is still confidential',
        p: 'You must keep the affairs of current and former clients confidential. Changing the names may not be enough in a small town, so get clear consent or leave the case out.',
        src: solicitorsCode,
      },
      {
        h: 'Match your website’s prices',
        p: 'Firms regulated by the SRA must show costs for services such as residential conveyancing and uncontested probate on their website, and say whether VAT is added. Link to that page, so a post never disagrees with it.',
        src: ['Transparency Rules (SRA)', 'https://www.sra.org.uk/solicitors/standards-regulations/transparency-rules/'],
      },
      {
        h: 'Explain the law, don’t advise in the comments',
        p: 'Keep posts general and say so. If someone describes their own situation, ask them to ring you, and don’t reply in public with details.',
      },
    ],
    example: {
      label: 'Example law firm',
      cards: [
        { day: 0, time: '08:30', channel: 'facebook', cp: 'Buying your first home? Our plain-English guide explains what a conveyancer does at each stage.', shot: 'A hand signing a document with a fountain pen' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'Two trainee solicitors join us this week. They start with our family and property teams.', shot: 'A law office with bookshelves and a long table, nobody in view' },
        { day: 4, time: '16:00', channel: 'facebook', cp: 'Making a will? Before we meet, write down what you own and who you’d like to look after things.', shot: 'An open notebook and a pen on a dark wooden desk' },
      ],
    },
    faq: [
      ['Can solicitors advertise on social media?', 'Yes. What you publish has to be accurate and not misleading, and you can’t approach individual members of the public uninvited.'],
      ['Should we post about cases we’ve won?', 'Only with the client’s clear consent, and only if it doesn’t suggest the next client will get the same result. An explainer is usually safer and more useful.'],
      ['Do these rules cover Scotland and Northern Ireland?', 'No. The SRA covers England and Wales. Firms in Scotland should check with the Law Society of Scotland, and in Northern Ireland with the Law Society of Northern Ireland.'],
    ],
  },

  {
    slug: 'garages',
    group: 'Home and property',
    one: 'a garage',
    also: ['garage', 'mechanic', 'MOT centre', 'car repairs', 'tyres', 'bodyshop'],
    checked: '22/12/2026',
    name: 'Garages and MOT centres',
    short: 'MOT rushes, honest repairs and prices with VAT in.',
    title: 'Social media for garages and MOT centres | Kanosena',
    description:
      'Plan posts for a UK garage around MOT season, air con and winter checks. See what drivers say they trust, posts to fill in and the pricing rules.',
    h1Html: '<span class="hl">Social media</span> for garages',
    lede:
      'Drivers worry about paying for work they didn’t need. Show the worn part, say what it cost to put right, and remind people about their MOT before everyone else does.',
    ideasIntro: 'Posts that show drivers how you work.',
    ideas: [
      ['The worn part', 'The old brake pad next to the new one. No sales pitch needed.'],
      ['MOT reminders', 'Post before the September rush, while you still have slots.'],
      ['What that light means', 'One dashboard light, what it can mean and whether it’s safe to drive.'],
      ['Checks people can do', 'Tyre tread, washer fluid, bulbs. Each one can save a failed test.'],
      ['Who’s under the bonnet', 'Your technicians, what they’re trained on and how long they’ve been with you.'],
      ['While you wait', 'Courtesy cars, lifts to the station, and how long a job takes.'],
    ],
    year: [
      ['February and March', 'New number plates arrive on 1 March, so March MOTs bunch up too.'],
      ['May and June', 'Air conditioning, before the first hot week.'],
      ['July', 'Checks before a long drive or towing a caravan.'],
      ['August to October', 'The busiest stretch for MOT searches.'],
      ['November', 'Batteries, tyres and lights as the clocks have changed.'],
      ['January', 'Pothole damage, and cars that won’t start.'],
    ],
    rules: [
      {
        h: 'Put the VAT in the price',
        p: 'A price aimed at drivers has to include VAT and anything else they can’t avoid. If you’ve signed up to The Motor Ombudsman’s service and repair code, that includes charges such as disposal.',
        src: ['Service and repair code (The Motor Ombudsman)', 'https://www.themotorombudsman.org/wp-content/uploads/2025/06/TMO_ServiceRepairCode.pdf'],
      },
      {
        h: 'You can charge less for an MOT, never more',
        p: 'The published MOT fees are maximums. Test stations in England, Scotland and Wales can charge less. A card fee can’t take the total over the maximum. In Northern Ireland, MOTs are done at government test centres.',
        src: ['MOT testing guide: accounts and fees (DVSA)', 'https://www.gov.uk/guidance/mot-testing-guide/l-accounts-and-fees'],
      },
      {
        h: 'Get the “month minus a day” rule right',
        p: 'Drivers can have an MOT up to a month, minus a day, before it runs out and keep the same renewal date. It’s a good reason to book early, as long as you quote it exactly.',
        src: ['When to get an MOT (GOV.UK)', 'https://www.gov.uk/getting-an-mot/when-to-get-an-mot'],
      },
      {
        h: 'Only say “guaranteed” with the terms',
        p: 'If you’ve signed up to the Motor Ombudsman’s code, don’t use “guarantee” or “warranty” in an advert unless the full terms are set out there or given in writing first.',
        src: ['Service and repair code (The Motor Ombudsman)', 'https://www.themotorombudsman.org/wp-content/uploads/2025/06/TMO_ServiceRepairCode.pdf'],
      },
      {
        h: 'Hide the number plate',
        p: 'A plate can lead back to a customer. Cover it, and ask before you post their car.',
      },
    ],
    example: {
      label: 'Example village garage',
      cards: [
        { day: 0, time: '07:30', channel: 'facebook', cp: 'Left, the brake pad we took off this morning. Right, a new one. If yours are squealing, bring the car in and we’ll show you what’s left on them.', shot: 'A worn brake pad beside a new one on a workbench' },
        { day: 2, time: '12:30', channel: 'facebook', cp: 'MOT due soon? You can have it done up to a month, minus a day, before it runs out and keep the same date. Ring us to pick a morning.', shot: 'A car raised on a ramp with the number plate out of frame' },
        { day: 4, time: '16:30', channel: 'instagram', cp: 'Before you set off this weekend, look at your tyres. Put a 20p in the grooves. If you can see its outer band, get them checked.', shot: 'A coin held in the tread of a tyre' },
      ],
    },
    faq: [
      ['What should a garage post first?', 'A worn part next to its replacement, with one line on what it does. It’s quick to photograph and shows drivers what they’re paying for.'],
      ['Should I put prices in posts?', 'If a price is fixed, such as your MOT fee, yes. For repairs, explain what the price depends on and offer to quote.'],
      ['How do I stop posts getting stale?', 'Take photos through the week, then write three captions in one go on a quiet afternoon.'],
    ],
  },

  {
    slug: 'therapists-and-counsellors',
    group: 'Health, care and pets',
    one: 'a therapist',
    also: ['counsellor', 'counselling', 'psychotherapist', 'psychologist', 'CBT', 'couples counselling'],
    checked: '22/12/2026',
    name: 'Therapists and counsellors',
    short: 'Being found without breaking confidence or making claims.',
    title: 'Social media for therapists and counsellors | Kanosena',
    description:
      'How UK therapists and counsellors can post without risking confidentiality: what to say, when people look for help, and the BACP and ASA guidance.',
    h1Html: '<span class="hl">Social media</span> for therapists and counsellors',
    lede:
      'Someone may read your posts for months before they write to you. Say who you work with, what the first session is like and what it costs, in the voice they’d meet in the room.',
    ideasIntro: 'Gentle, practical posts. None of them needs a client’s story.',
    ideas: [
      ['The first session', 'How it starts, how long it lasts and what they don’t have to tell you.'],
      ['Your room, or your screen', 'The chair, the door, the parking, or how an online session works.'],
      ['Your training, in plain words', 'What the letters after your name mean and where to check them.'],
      ['Fees and spaces', 'What a session costs, your cancellation terms and the times you have free.'],
      ['How you work', 'What person-centred or CBT sessions are like, without promising what they’ll do.'],
      ['Where to go in a crisis', 'Who to ring tonight. Pin it to the top of your page.'],
    ],
    year: [
      ['January', 'The month when most people look for a therapist.'],
      ['February', 'Couples work, handled lightly.'],
      ['May', 'Mental Health Awareness Week. Check the dates and theme.'],
      ['September and October', 'Interest rises again. World Mental Health Day is 10 October.'],
      ['November', 'Darker evenings. Say if you see people online.'],
      ['December', 'Your break, and where people can turn while you’re away.'],
    ],
    rules: [
      {
        h: 'Never use client material, even disguised',
        p: 'BACP’s guidance says social media isn’t the place to discuss specific client work, even when it’s anonymised and heavily disguised. A client may recognise themselves when nobody else would.',
        src: therapySocial,
      },
      {
        h: 'Decide what happens if a client follows you',
        p: 'BACP says it’s good practice to turn down friend requests from clients, and to agree this at the start. A business page keeps your own life separate.',
        src: therapySocial,
      },
      {
        h: 'Don’t advertise treatment for serious conditions',
        p: 'Under the advertising code, offers to treat conditions such as depression need supervision by a suitably qualified medical professional. Say what sessions are like, rather than naming a condition you’ll fix.',
        src: ['Mental health: treatment claims (ASA)', 'https://www.asa.org.uk/advice-online/mental-health-treatment-claims.html'],
      },
      {
        h: 'Use psychologist titles only if you’re registered',
        p: 'Titles such as clinical psychologist and counselling psychologist, and art therapist, are protected by the HCPC. State your real qualification and the register you’re on.',
        src: ['Professions and protected titles (HCPC)', 'https://www.hcpc-uk.org/about-us/who-we-regulate/the-professions/'],
      },
      {
        h: 'Leave client quotes out',
        p: 'This one is our suggestion. A thank-you note tells the world someone came to see you, and it can be hard for a client to say no when you ask.',
      },
    ],
    example: {
      label: 'Example counselling practice',
      cards: [
        { day: 1, time: '19:00', channel: 'instagram', cp: 'You don’t need to know where to start. In a first session I’ll ask what brought you here, and you can say as much or as little as you like.', shot: 'Two empty armchairs by a window with a small table between them' },
        { day: 3, time: '12:30', channel: 'facebook', cp: 'I have a space on Thursday evenings, in person or online. Sessions are 50 minutes. My fee and cancellation terms are on my website.', shot: 'A quiet consulting room with a lamp on and the door open' },
        { day: 5, time: '09:30', channel: 'facebook', cp: 'Choosing a counsellor? Ask what they trained in and which register they’re on, then look them up. I’m happy to be checked.', shot: 'A notebook and a cup of tea beside an open laptop' },
      ],
    },
    faq: [
      ['Can a therapist ask clients for reviews?', 'BACP’s ethical framework doesn’t mention reviews, but it does ask members not to take advantage of people. We’d leave them out and let your training and your own words do the work.'],
      ['What if someone comments that they’re in crisis?', 'Reply kindly with where to get help now, and don’t start a session in the comments. Decide your wording in advance and check your comments when you’ve said you will.'],
      ['Do I have to show my face?', 'No. A photo of your room and a few honest lines work well. If you do use a portrait, make it a recent one.'],
    ],
  },

  {
    slug: 'builders',
    group: 'Home and property',
    one: 'a builder',
    also: ['builder', 'building company', 'extensions', 'loft conversions', 'renovation', 'construction'],
    checked: '22/12/2026',
    name: 'Builders',
    short: 'Long projects, stage by stage, and contracts signed at home.',
    title: 'Social media for builders | Kanosena',
    description:
      'Turn one extension or loft into months of posts. See how UK homeowners choose a builder, when they start looking in 2027 and the rules on contracts.',
    h1Html: '<span class="hl">Social media</span> for builders',
    lede:
      'An extension takes months, and so does deciding who builds it. Follow one job from the first dig to the last coat of paint, and people can watch how you run a site.',
    ideasIntro: 'One project gives you a dozen posts if you take photos as you go.',
    ideas: [
      ['The groundworks', 'Trenches, drains and concrete. Nobody sees it again, so show it now.'],
      ['Same spot, every Friday', 'Stand in the same place each week. The build tells its own story.'],
      ['The bit that went wrong', 'A hidden drain or a rotten joist, and what you did about it.'],
      ['How the money works', 'When you ask for payments and what each one covers.'],
      ['Living through it', 'Dust sheets, a temporary kitchen, and what time you start.'],
      ['Six months on', 'Go back, with permission, and show the room being used.'],
    ],
    year: [
      ['January', 'The peak for loft searches. People are planning, not ready to sign.'],
      ['March', 'Extension enquiries rise again as evenings get lighter.'],
      ['May to August', 'Good light and dry sites. Take the photos you’ll use all winter.'],
      ['September', 'Work people want finished before Christmas has to start now.'],
      ['November', 'Inside jobs, and next spring’s start dates.'],
      ['Late December', 'Say when the site shuts and who to ring.'],
    ],
    rules: [
      {
        h: 'Signed at the kitchen table? There’s a right to cancel',
        p: 'When you agree a job at someone’s home, they usually have 14 days to cancel, and you must tell them in writing first. Leaving that out can be an offence. There are exceptions, such as urgent repairs they’ve asked for.',
        src: ['Selling away from your premises (Business Companion)', 'https://www.businesscompanion.info/en/quick-guides/off-premises-sales/consumer-contracts-off-premises-sales'],
      },
      {
        h: 'Only show badges you hold today',
        p: 'Claiming a trade body’s membership or approval when you don’t have it is against the law. Check your van, your page and your old posts when one lapses.',
        src: logos,
      },
      {
        h: 'Don’t promise “no planning needed”',
        p: 'Some extensions don’t need planning permission, but it depends on the house. A lawful development certificate from the council is how an owner proves it, so point people there.',
        src: ['Lawful development certificates (Planning Portal)', 'https://www.planningportal.co.uk/permission/responsibilities/planning-permission/lawful-development-certificates/'],
      },
      {
        h: 'Give homeowners the full price',
        p: 'Any price aimed at homeowners has to include VAT. If you say “from”, some jobs must really cost that.',
        src: fullPrices,
      },
      {
        h: 'Don’t show an open house',
        p: 'Scaffolding and a missing back wall tell people the house is easy to get into. Post those stages once it’s secure, and leave the street name out.',
      },
    ],
    example: {
      label: 'Example building firm',
      cards: [
        { day: 0, time: '07:15', channel: 'facebook', cp: 'Week three of a kitchen extension. The trenches are dug, the inspector has been, and the concrete goes in tomorrow.', shot: 'Freshly dug foundation trenches with string lines, no house number in view' },
        { day: 3, time: '12:15', channel: 'instagram', cp: 'We found an old drain where the new wall was going. We stopped, showed the owners, agreed the cost in writing and moved it.', shot: 'An old clay drain pipe uncovered in the ground' },
        { day: 5, time: '10:00', channel: 'facebook', cp: 'Planning an extension? Ask any builder three things: who’ll be on site each day, when payments are due, and what isn’t in the price.', shot: 'Building plans on a trestle table with a tape measure' },
      ],
    },
    faq: [
      ['What can I post when every job takes months?', 'Post the stage you’re at. Groundworks, walls, roof, first fix, plaster and snagging are six posts from one house.'],
      ['Can I show a customer’s home?', 'Ask them first, and again when it’s finished. Leave out the address, the number and anything that shows when they’re away.'],
      ['How is this different from the tradespeople guide?', 'It’s for projects that run for weeks or months. If most of your jobs take a day or two, use the guide for tradespeople.'],
    ],
  },

  {
    slug: 'vets',
    group: 'Health, care and pets',
    one: 'a vet practice',
    also: ['vet', 'veterinary practice', 'veterinary surgery', 'animal hospital', 'vet nurse'],
    checked: '22/12/2026',
    name: 'Vets',
    short: 'New price list rules, seasonal warnings and medicines you can’t advertise.',
    title: 'Social media for vets and veterinary practices | Kanosena',
    description:
      'Posts for an independent UK vet practice: the CMA price rules that start on 23/03/2027, seasonal pet warnings, posts to fill in and what the RCVS says.',
    h1Html: '<span class="hl">Social media</span> for vets',
    lede:
      'Owners pick a vet that’s close and that a friend trusts, often before anything is wrong. Be the practice that warned them about the grass seeds, and tell them who owns you and what you charge.',
    ideasIntro: 'Useful to an owner whether or not they’re registered with you.',
    ideas: [
      ['Watch out for this week', 'Grass seeds, ticks, antifreeze, chocolate. Say what to look for and when to ring.'],
      ['What a visit costs', 'Your consultation fee and where the full list is.'],
      ['Who owns the practice', 'If you’re independent, say so. If you’re part of a group, say that.'],
      ['A nurse’s day', 'Nurse clinics, dressings, weigh-ins. Many owners don’t know what nurses do.'],
      ['Out of hours', 'Who answers at 2am, where they are and the number.'],
      ['Nervous pets', 'Quiet times, a separate cat waiting area, and how to use a carrier.'],
    ],
    year: [
      ['March', 'Businesses with 14 or fewer practices must publish price lists from 23/03/2027. Easter chocolate too.'],
      ['April and May', 'Ticks, and new puppies’ first jabs.'],
      ['June', 'Hot cars, hot pavements and grass seeds.'],
      ['July and August', 'The busiest months for “vets near me”, and for fleas.'],
      ['October and November', 'Fireworks. Start early, because some help takes weeks.'],
      ['December', 'Foods to keep away from pets, and your holiday cover.'],
    ],
    rules: [
      {
        h: 'New price rules start on 23/03/2027',
        p: 'From that date, vet businesses with 14 or fewer practices must publish a price list, the prices of the flea, tick and worming products they sell most, details of pet care plans, and any group they belong to. Larger groups have their own dates.',
        src: ['What vets need to do after the CMA’s report (GOV.UK)', 'https://www.gov.uk/guidance/what-veterinary-businesses-and-vets-need-to-do-following-the-cmas-final-vets-report'],
      },
      {
        h: 'Never promote a prescription-only medicine to owners',
        p: 'Medicines classed as POM-V or POM-VPS can’t be advertised to pet owners. Talk about the problem, don’t name a product, and invite people to ask. A price list is allowed if it includes every product in the category, all shown the same way.',
        src: ['Advertise veterinary medicines legally (VMD)', 'https://www.gov.uk/guidance/advertise-veterinary-medicines-legally'],
      },
      {
        h: 'Keep “specialist” for specialists',
        p: 'Only vets on the RCVS specialist list may use the title. Others can say they have a particular interest in a field.',
        src: ['Titles, advertising and endorsement (RCVS)', 'https://www.rcvs.org.uk/veterinary-professionals/conduct-and-guidance/supporting-guidance/23-protection-of-title-advertising-and-endorsement'],
      },
      {
        h: 'Prove a saving before you claim one',
        p: 'From 23/03/2027, a post that says how much a pet care plan saves must show how you worked it out, in the same post. If you only say it saves money, link to a page that shows the sums.',
        src: ['Explanatory note to the vets Order (CMA)', 'https://assets.publishing.service.gov.uk/media/6ab14876d52ca1fccea560af/explanatory_note__2_.pdf'],
      },
      {
        h: 'Ask before you post a patient',
        p: 'The RCVS says you need the owner’s explicit consent before you post pictures or details of their pet. Record it, and take the post down if they change their mind. We’d wait until the animal is better, too.',
        src: ['Social media and public life (RCVS)', 'https://www.rcvs.org.uk/veterinary-professionals/conduct-and-guidance/supporting-guidance/28-social-media-online-networking-and-public-life'],
      },
    ],
    example: {
      label: 'Example vet practice',
      cards: [
        { day: 0, time: '08:00', channel: 'facebook', cp: 'Back from a walk in long grass? Check between your dog’s toes and inside the ears. If they keep licking one spot or shaking their head, give us a ring.', shot: 'A dog’s paw held gently in a hand, grass behind' },
        { day: 2, time: '12:45', channel: 'instagram', cp: 'Cats have their own waiting room here, with shelves so carriers stay off the floor. Cover yours with a towel that smells of home.', shot: 'A cat carrier with a towel over it on a shelf' },
        { day: 4, time: '17:30', channel: 'facebook', cp: 'We’re owned by the vets who work here. Our consultation fee and price list are on our website, so you can see what a visit costs first.', shot: 'The front door of a small veterinary surgery, no name visible' },
      ],
    },
    faq: [
      ['Can a vet practice advertise flea treatment?', 'It depends on the product’s class. You can’t promote a prescription-only one to the public. You can explain how fleas get into a home and ask people to talk to you.'],
      ['Do the new price rules apply to social media posts?', 'Partly. Your price list goes on your website and in the practice. But if you’re part of a group, your posts must show clearly who owns you, and a post that says a pet care plan saves money has its own rules. If a post mentions a price, link to the list and keep the two the same.'],
      ['How do we reply to an angry comment about a bill?', 'Thank them, say you’d like to talk it through and give a name and number. Don’t discuss the animal or the account in public.'],
    ],
  },
  {
    slug: 'banks',
    group: 'Professional services and industry',
    one: 'a bank',
    also: ['building society', 'credit union', 'bank branch', 'savings', 'lender'],
    checked: '22/12/2026',
    name: 'Banks, building societies and credit unions',
    short: 'Branch news, scam warnings and the FCA’s rules for posts.',
    title: 'Social media for banks and credit unions | Kanosena',
    description:
      'What a UK bank, building society or credit union can post: branch news, scam warnings and plain help, with 2027 dates and the FCA rules on each post.',
    h1Html: '<span class="hl">Social media</span> for banks',
    lede:
      'Most customers rarely come in, so a post may be the only time they hear from a real person. Use it for opening hours, scam warnings and help with everyday jobs, and leave the products to compliance.',
    ideasIntro: 'Useful posts that don’t sell anything.',
    ideas: [
      ['Branch and hub hours', 'Changed hours, a quiet time to visit, the days you’re at a banking hub or library.'],
      ['The scam going round', 'What it looks like, what you’d never ask for and who to ring.'],
      ['One job in the app', 'Freezing a card, changing an address, finding a statement. One job in each post.'],
      ['The branch team', 'Who’s on the counter and what they can help with that they can’t do by phone.'],
      ['Planned maintenance', 'What will be off, from when, and what still works.'],
      ['What you do locally', 'A school visit, a drop-in, a charity collection. Say what happened and where.'],
    ],
    year: [
      ['January', 'More people look up credit unions and savings accounts as the year starts.'],
      ['March', 'Searches for ISAs jump as the tax year runs out.'],
      ['6 April', 'A new tax year. Take down posts that quote last year’s limits.'],
      ['August', 'Student bank account searches run at about three times their usual level.'],
      ['October and November', 'The busiest time of year for searches about switching bank account.'],
      ['Late November and December', 'Shopping scams. Repeat one simple warning.'],
    ],
    rules: [
      {
        h: 'Every post has to stand up on its own',
        p: 'The FCA expects each financial promotion to follow its rules by itself, even when it links to a page with the full details. That includes a story, a caption and a reply that promotes a product.',
        src: socialPromotions,
      },
      {
        h: 'Put the risks where people will see them',
        p: 'If a promotion needs a risk warning, people should see it in the post without tapping “see more” or a link. If it won’t fit, don’t use that format.',
        src: socialPromotions,
      },
      {
        h: 'Sharing a post makes it yours to check',
        p: 'Reposting someone else’s promotion doesn’t fix what’s wrong with it. And a local influencer who promotes a regulated product without approval from an authorised firm may be committing an offence.',
        src: socialPromotions,
      },
      {
        h: 'Use the FSCS badge as supplied',
        p: 'The FSCS encourages firms to use its “Protected” badge in marketing. Use the official artwork, keep it whole and easy to see, and only use it for accounts that are covered.',
        src: ['FSCS Protected badge guidance for deposit takers (FSCS)', 'https://www.fscs.org.uk/globalassets/badge-assets-2025/fscs_protectedbadgeguidancefordeposittakers---december-2025.pdf'],
      },
      {
        h: 'Never discuss an account in the comments',
        p: 'Don’t confirm that someone is a customer. Ask them to ring the number on their card, and never ask for details by message.',
      },
    ],
    example: {
      label: 'Example bank',
      cards: [
        { day: 0, time: '09:00', channel: 'facebook', cp: 'If someone rings and says they’re from your bank, hang up. Then call us on the number on the back of your card.', shot: 'A hand holding a phone' },
        { day: 2, time: '12:30', channel: 'facebook', cp: 'We’re at the library on Thursday from 10am, helping people get started with online banking. Bring your questions.', shot: 'Inside a public library, nobody in view' },
        { day: 4, time: '16:00', channel: 'instagram', cp: 'Our city branch now opens on Saturday mornings, from 9am to 1pm.', shot: 'A stone building on a high street' },
      ],
    },
    faq: [
      ['Is an opening hours post a financial promotion?', 'Usually not, because it doesn’t invite anyone to take out a product. The FCA also treats adverts that show only a firm’s name, logo, contact details and general type of product more lightly. If you’re unsure, ask your compliance team.'],
      ['Can we post our savings or loan rates?', 'Yes, if the post meets the FCA’s rules for that product by itself. Have it approved first, and take it down the day the rate changes.'],
      ['Do these rules cover credit unions?', 'The FCA’s social media guidance covers firms promoting regulated products, and that includes credit unions. Which detailed rules apply depends on the product, so check before you post about loans or savings.'],
    ],
  },

  {
    slug: 'financial-advisers',
    group: 'Professional services and industry',
    one: 'a financial adviser',
    also: ['IFA', 'independent financial adviser', 'wealth manager', 'pension adviser', 'financial planner'],
    checked: '22/12/2026',
    name: 'Financial advisers',
    short: 'Pensions in plain words, tax year dates and approval first.',
    title: 'Social media for financial advisers and IFAs | Kanosena',
    description:
      'What a UK financial adviser can post without giving advice in public: plain explanations, 2027 tax and pension dates, and the FCA rules to check first.',
    h1Html: '<span class="hl">Social media</span> for financial advisers',
    lede:
      'People often put off seeing an adviser because they don’t know what will happen or what it costs. Answer that in public. Save anything about their own money for the meeting.',
    ideasIntro: 'Posts that explain, without telling anyone what to do.',
    ideas: [
      ['What a first meeting is like', 'Who’s there, how long it takes, what to bring and whether you charge for it.'],
      ['Jargon in one sentence', 'Drawdown, annuity, ongoing advice. One word in each post.'],
      ['How you charge', 'A fixed fee, an hourly rate or a percentage, and what each one covers.'],
      ['Dates to know', 'The end of the tax year, and changes that already have a start date.'],
      ['How to check an adviser', 'Show people how to look you up on the Financial Services Register.'],
      ['The people in the office', 'Exams passed, new starters, and who answers the phone.'],
    ],
    yearIntro: 'The pension change is from HM Revenue and Customs.',
    year: [
      ['January to March', 'The busiest months for searches about pension advice.'],
      ['5 April', 'The tax year ends. ISA searches are highest in March.'],
      ['6 April 2027', 'Most unused pension funds start to count towards an estate for Inheritance Tax, for deaths on or after this date. Expect questions before and after it.'],
      ['Summer', 'Quieter. A good time for team news and plain explanations.'],
      ['September', 'Pension questions pick up again after the holidays.'],
      ['December', 'The quietest month for advice searches. Share your closing dates.'],
    ],
    yearSrc: [['Inheritance Tax on unused pension funds (GOV.UK)', 'https://www.gov.uk/government/publications/inheritance-tax-unused-pension-funds-and-death-benefits/inheritance-tax-unused-pension-funds-and-death-benefits']],
    rules: [
      {
        h: 'Fair, clear and not misleading',
        p: 'That’s the FCA’s test for a financial promotion on any channel. A short post still has to balance the benefits with the risks, and has to pass without help from the page it links to.',
        src: socialPromotions,
      },
      {
        h: 'Say which kind of adviser you are',
        p: 'An independent adviser can consider products from across the market. A restricted one recommends from certain providers or product types. Use the word that’s true of your firm.',
        src: chooseAdviser,
      },
      {
        h: 'Take care with client praise',
        p: 'You need evidence for any factual claim in a testimonial, and a quote isn’t proof by itself. Leave out anything about how much someone made.',
        src: testimonials,
      },
      {
        h: 'Get posts approved and keep a record',
        p: 'Decide who signs off posts, stories and shared articles, and keep a copy of each with the date. If you’re an appointed representative, check your principal’s process first.',
      },
      {
        h: 'Don’t advise in the replies',
        p: 'A question about someone’s own pension needs a proper conversation. Thank them, and give them a number to ring.',
      },
    ],
    example: {
      label: 'Example financial adviser',
      cards: [
        { day: 0, time: '08:00', channel: 'facebook', cp: 'First meeting with us? Bring your questions and any pension letters you have. There’s nothing else to prepare.', shot: 'Two cups of coffee and some papers on a table' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'Before you deal with any financial firm, look it up on the FCA’s Financial Services Register. It’s free to check.', shot: 'A laptop open on a tidy desk' },
        { day: 4, time: '16:30', channel: 'instagram', cp: 'We’ve moved. You’ll find us above the bakery on Mill Street, with step-free access at the back.', shot: 'A bright, modern office with nobody in it' },
      ],
    },
    faq: [
      ['Can a financial adviser post tips?', 'You can explain how something works in general. Once a post steers people towards a particular product or action it may be a financial promotion or advice, so have it checked.'],
      ['Should we put our register number on our profile?', 'It helps. Your firm reference number lets people find you on the Financial Services Register, so put it in your bio beside your firm’s full name.'],
      ['Can we share an article from a provider?', 'Only after checking it as if you’d written it. Sharing doesn’t take away your responsibility for a promotion that breaks the rules.'],
    ],
  },

  {
    slug: 'architects',
    group: 'Professional services and industry',
    one: 'an architect',
    also: ['architecture practice', 'architectural designer', 'planning drawings', 'extensions', 'loft conversions'],
    checked: '22/12/2026',
    name: 'Architects',
    short: 'Projects from sketch to site, and who may use the title.',
    title: 'Social media for architects | Kanosena',
    description:
      'Turn drawings, models and site visits into posts for a UK architecture practice, with 2027 search trends and the rules on using the title “architect”.',
    h1Html: '<span class="hl">Social media</span> for architects',
    lede:
      'One project gives you months of posts: the sketch, the model, the frame going up, the first morning in the finished room. Show the thinking as well as the photograph.',
    ideasIntro: 'Posts from work that’s already on your desk.',
    ideas: [
      ['The problem, then the plan', 'A dark kitchen, an awkward stair, a tight site. Say what you changed and why.'],
      ['Models and sketches', 'The version you threw away is often more interesting than the final one.'],
      ['On site this week', 'What went in, what’s next and what it’s for.'],
      ['One detail', 'A joint, a threshold, a window seat. Name the maker if they’re happy with that.'],
      ['How a project runs', 'The stages, who does what and where the decisions fall.'],
      ['A year on', 'Go back and ask how the building is used. That tells people more than opening day.'],
    ],
    year: [
      ['January', 'Searches for loft conversions and architects’ fees are at their highest.'],
      ['March', 'The peak for “planning permission” searches in each year we checked.'],
      ['Spring and summer', 'Good light for site and finished photographs.'],
      ['September and October', 'Fee searches rise again as people plan for next year.'],
      ['November', 'Models, drawings and drawn details need no daylight.'],
      ['December', 'Few people look. Say when the office closes.'],
    ],
    rules: [
      {
        h: 'Only a registered architect can use the title',
        p: 'It’s an offence to use “architect” in business if you aren’t on the Architects Register. Check job titles in captions, team posts and bios, especially for people still in training.',
        src: architectTitle,
      },
      {
        h: 'A company name needs permission too',
        p: 'A company can have “architect” in its name only if a registered architect controls and manages its architectural work, and it has to apply to the Architects Registration Board (ARB) first.',
        src: architectTitle,
      },
      {
        h: 'Promote your work accurately',
        p: 'The 2025 code asks architects to promote their services responsibly and accurately, and to explain their role to clients. Keep team pages up to date, and say what your practice did on a shared project.',
        src: ['The Architects Code (ARB)', 'https://arb.org.uk/wp-content/uploads/The-Architects-Code-of-Conduct-and-Practice.pdf'],
      },
      {
        h: 'Use the ARB logo as it comes',
        p: 'Registered architects can show the ARB logo with their registration number. Resize it in proportion, and don’t change it or put anything over it.',
        src: ['Use the ARB logo (ARB)', 'https://arb.org.uk/architect-information/title-protection-toolkit/6-simple-ways-to-help-protect-your-title/use-the-arb-logo/'],
      },
      {
        h: 'It’s your building and their home',
        p: 'Agree in writing what you can show, and leave out the address and anything that shows when a house is empty. Credit the photographer, the engineer and the builder.',
      },
    ],
    example: {
      label: 'Example architecture practice',
      cards: [
        { day: 0, time: '08:30', channel: 'instagram', cp: 'On site this morning: the roof timbers are going up at the village hall.', shot: 'A timber building frame going up' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'From drawing to model. This one goes to the client on Friday, so they can see how the building sits on the site.', shot: 'An architect’s scale model on a table' },
        { day: 4, time: '16:00', channel: 'facebook', cp: 'Thinking about an extension? Check whether you need planning permission before you pay for drawings.', shot: 'Building drawings with a pencil on top' },
      ],
    },
    faq: [
      ['Can an architectural designer use this guide?', 'Yes, for the post ideas. Just don’t call yourself or the business an architect unless you’re on the Architects Register.'],
      ['Do we need professional photographs?', 'For the finished building, they help. For the months before that, a phone picture of a model or a wall going up is fine.'],
      ['Can we post a design before it has permission?', 'Ask the client first. If you do, say clearly that it’s a proposal and hasn’t been approved.'],
    ],
  },

  {
    slug: 'recruiters',
    group: 'Professional services and industry',
    one: 'a recruitment agency',
    also: ['recruitment agency', 'employment agency', 'temp agency', 'staffing', 'headhunter'],
    checked: '22/12/2026',
    name: 'Recruitment agencies',
    short: 'Job posts with the pay in, and what the law says to include.',
    title: 'Social media for recruitment agencies | Kanosena',
    description:
      'Write job posts people answer. See what UK jobseekers want in an advert, when they search in 2027, and what the law says an agency must include.',
    h1Html: '<span class="hl">Social media</span> for recruiters',
    lede:
      'A job title and “DM me” won’t do it. Put the pay, the place and the hours in the post, then use the days between vacancies to help people get hired.',
    ideasIntro: 'Posts for candidates, and a few for the people who hire them.',
    ideas: [
      ['One job, properly described', 'Your agency’s full name, the work, the pay, the place, temporary or permanent, and what people need to apply.'],
      ['What the job is really like', 'The early start, the parking, the team. Ask someone who does it.'],
      ['Interview help', 'One question, and what the employer wants to learn from it.'],
      ['Who you’ll speak to', 'Your consultants, the work they cover and their direct number.'],
      ['Advice for employers', 'How long hiring takes you, and what slows it down.'],
      ['Filled', 'Say when a job has gone. It’s polite, and it shows the others are real.'],
    ],
    year: [
      ['January', 'The highest month for “recruitment agency near me” and most job searches.'],
      ['February and March', 'Still busy, including for people who want temporary work.'],
      ['April', 'Pay rates change with the National Minimum Wage. Check every advert that’s still up.'],
      ['August', 'The quiet month for agency searches. Apprenticeship searches go the other way.'],
      ['September and October', 'The second rush. Christmas job searches start climbing.'],
      ['December', 'Searches fall away. Line up your January posts.'],
    ],
    rules: [
      {
        h: 'Name your agency, and say if it’s temporary or permanent',
        p: 'In England, Scotland and Wales, every job advert must give your full business name and make clear which kind of work it is. Northern Ireland has its own rules.',
        src: conductRegulations,
      },
      {
        h: 'If you give the pay, give the rest',
        p: 'An advert that mentions a rate of pay must also say what the work is, where it is, and the least experience, training and qualifications needed.',
        src: conductRegulations,
      },
      {
        h: 'Only advertise jobs that exist',
        p: 'You need the employer’s written authority and the details of the role before you advertise it. Take the post down once the job is filled.',
        src: conductRegulations,
      },
      {
        h: 'Don’t charge people for finding them work',
        p: 'Agencies can’t charge for finding or trying to find someone a job, apart from some work in entertainment and modelling. If you sell something else, such as CV writing, don’t make it a condition.',
        src: conductRegulations,
      },
      {
        h: 'Watch for words that shut people out',
        p: 'Job adverts must not discriminate. Phrases such as “recent graduate” or “highly experienced” can put people off because of their age, so use them only when the job really needs it.',
        src: ['Discrimination in recruitment (GOV.UK)', 'https://www.gov.uk/employer-preventing-discrimination/recruitment'],
      },
    ],
    example: {
      label: 'Example recruitment agency',
      cards: [
        { day: 0, time: '08:00', channel: 'facebook', cp: 'Interview this week? Check the journey the night before, and take two questions to ask them.', shot: 'Two chairs and a table in a plain meeting room' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'Hiring? Put the salary in the advert. It saves time for you and for the people applying.', shot: 'A hand writing notes on a pad' },
        { day: 3, time: '09:00', channel: 'instagram', cp: 'We’re speaking at the college careers day today from 10am. Bring your CV and we’ll read it with you.', shot: 'A busy hall with stands, seen from the back' },
      ],
    },
    faq: [
      ['Do recruiters need more than LinkedIn?', 'It depends on the jobs. LinkedIn suits office and senior roles. For warehouse, care, driving or hospitality work, people nearby may be easier to reach on Facebook.'],
      ['Do we have to put the salary in a job post?', 'Not by law at the moment, though the government has said it plans to change that. If you do mention pay, you must also give the work, the place and the minimum requirements.'],
      ['Can we post a candidate’s success story?', 'Yes, with their clear permission and their new employer’s. Don’t hint that everyone gets the same result.'],
    ],
  },

  {
    slug: 'manufacturers',
    group: 'Professional services and industry',
    one: 'a manufacturer',
    also: ['factory', 'engineering firm', 'fabricator', 'machine shop', 'maker', 'CNC'],
    checked: '22/12/2026',
    name: 'Manufacturers and engineers',
    short: 'The shop floor, apprentices and what “Made in Britain” means.',
    title: 'Social media for manufacturers | Kanosena',
    description:
      'Show how it’s made. Post ideas for UK manufacturers, when apprentices look for places in 2027, and the rules on “Made in Britain” and green claims.',
    h1Html: '<span class="hl">Social media</span> for manufacturers',
    lede:
      'Few people ever see inside a factory. A part coming off the machine, or an apprentice’s first good weld, does more for you than a photo of the building.',
    ideasIntro: 'Posts for buyers, future staff and the people who live nearby.',
    ideas: [
      ['From drawing to part', 'The drawing, the raw material and the finished piece, side by side.'],
      ['One machine', 'What it does, how fine it can go and who runs it.'],
      ['Apprentices', 'What they made this month and who’s teaching them.'],
      ['How you check it', 'The gauge, the test, the part that didn’t pass.'],
      ['Room on the schedule', 'The processes you have time for, the sizes you can take and your usual lead time.'],
      ['Shows and open days', 'Which stand, which days, and what you’ll have on it.'],
    ],
    yearIntro: 'National Apprenticeship Week dates from Amazing Apprenticeships.',
    year: [
      ['January', '“Made in Britain” and factory job searches are both higher than usual.'],
      ['8 to 14 February', 'National Apprenticeship Week in England. Let an apprentice write the post. Scotland’s week is separate.'],
      ['Spring', 'Show season for many trades. Share your stand number early.'],
      ['August and September', 'The highest months for “apprenticeships near me”, around exam results.'],
      ['Late September', 'National Manufacturing Day was on 24 September in 2026. Check Make UK for the 2027 date.'],
      ['December', 'Say when the works shuts, and the last date for orders.'],
    ],
    yearSrc: [['National Apprenticeship Week 2027 (Amazing Apprenticeships)', 'https://www.amazingapprenticeships.com/naw/'], manufacturingDay],
    rules: [
      {
        h: 'Say “made in Britain” only if it was',
        p: 'The advertising regulator says not to suggest a product was made here if it wasn’t, and flags and emblems count as part of that. Keep the evidence. If you assemble parts made abroad, say that instead.',
        src: ['Country of origin and location claims (ASA)', 'https://www.asa.org.uk/advice-online/distance-selling-location.html'],
      },
      {
        h: 'The Made in Britain mark is for members',
        p: 'It’s a registered mark. Members can use it only on products made in Great Britain or Northern Ireland, and can be suspended for using it on anything else.',
        src: ['Code of conduct (Made in Britain)', 'https://www.madeinbritain.org/apply/code-of-conduct'],
      },
      {
        h: 'Prove a green claim before you post it',
        p: '“Sustainable” and “eco-friendly” need evidence that covers the product’s whole life. The guidance applies most fully when you sell to the public, but misleading claims to other businesses are against the law too.',
        src: ['Making environmental claims on goods and services (CMA)', 'https://www.gov.uk/government/publications/green-claims-code-making-environmental-claims/environmental-claims-on-goods-and-services'],
      },
      {
        h: 'Ask before you show a customer’s part',
        p: 'A drawing on the bench or a part on the bed can give away someone’s design. Check your agreement, and look at the background of every photo.',
      },
      {
        h: 'Look at the guards, gloves and glasses',
        p: 'If someone isn’t working the way your own safety rules say, don’t post the picture. Put it right first.',
      },
    ],
    example: {
      label: 'Example manufacturer',
      cards: [
        { day: 0, time: '07:30', channel: 'facebook', cp: 'The new milling machine is in. The first parts came off it this morning.', shot: 'A milling machine cutting metal' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'Four apprentices started on the shop floor this week, each with their own mentor.', shot: 'A workbench with tools laid out in order' },
        { day: 4, time: '15:00', channel: 'facebook', cp: 'Our next open day is on the last Friday of the month. See how a part goes from drawing to finished piece.', shot: 'A clean factory floor' },
      ],
    },
    faq: [
      ['Is social media worth it if we only sell to other businesses?', 'It can help with hiring, and it gives buyers something to look at when they check you out. We found no good UK figures on how many orders it brings in, so start small.'],
      ['Who should take the pictures?', 'Whoever’s nearest the machine. Agree what can’t be shown, then let the shop floor send you one photo a week.'],
      ['Can we call our product British if some parts are imported?', 'Be exact. “Assembled in Leeds from parts made in Germany” is safer than a flag. If you’re not sure, ask Trading Standards.'],
    ],
  },

  {
    slug: 'mortgage-brokers',
    group: 'Professional services and industry',
    one: 'a mortgage broker',
    also: ['mortgage adviser', 'mortgage advisor', 'remortgage', 'first-time buyer mortgages', 'protection adviser'],
    checked: '22/12/2026',
    name: 'Mortgage brokers',
    short: 'First-time buyers, deals that are ending and FCA rules.',
    title: 'Social media for mortgage brokers | Kanosena',
    description:
      'What a UK mortgage broker can post for first-time buyers and people whose deal is ending, when they search in 2027, and the FCA rules to follow.',
    h1Html: '<span class="hl">Social media</span> for mortgage brokers',
    lede:
      'Buying a home is full of things nobody explains. Take them one at a time: what a lender looks at, which papers to find, when to ring about a deal that’s ending.',
    ideasIntro: 'Posts for people buying, moving or coming to the end of a deal.',
    ideas: [
      ['Papers to dig out', 'Payslips, bank statements, proof of deposit. What you need, and how recent it has to be.'],
      ['What lenders look at', 'One thing at a time: overtime, a new job, childcare, an old missed payment.'],
      ['When a deal ends', 'How early to start, and what happens if someone does nothing.'],
      ['Self-employed buyers', 'How many years of accounts, and what counts as income.'],
      ['What you charge', 'Your fee, when it’s due and whether the lender pays you too.'],
      ['From offer to keys', 'Who’s waiting for whom. People ring you because they don’t know.'],
    ],
    year: [
      ['January', 'The highest month for mortgage broker and remortgage searches.'],
      ['March', 'A second rise, as the spring market starts and first-time buyers look.'],
      ['Spring and summer', 'Moving season. Explain delays before people worry about them.'],
      ['September', 'People who waited for the summer to pass start again.'],
      ['November', 'A good time to reach anyone whose deal ends in spring.'],
      ['December', 'The quietest month for searches. Give your closing dates.'],
    ],
    rules: [
      {
        h: 'Fair, clear and not misleading',
        p: 'That’s the FCA’s rule for a mortgage promotion, and it covers a caption as much as a leaflet. A headline that’s true only for a few people isn’t clear.',
        src: ['Mortgages and home finance rules, chapter 3A (FCA)', 'https://api-handbook.fca.org.uk/files/sourcebook/MCOB.pdf'],
      },
      {
        h: 'Every post has to comply by itself',
        p: 'A link to the full details doesn’t rescue a post that leaves them out. If your post needs a warning, such as the one about losing your home, it has to be there without a tap. Ask your compliance team or network which ones do.',
        src: socialPromotions,
      },
      {
        h: 'Check a lender’s post before you share it',
        p: 'Reposting makes you responsible for it too. Something approved for brokers to read may not be right for the public.',
        src: ['Social media and financial promotion rules (Mortgage Solutions)', 'https://www.mortgagesolutions.co.uk/better-business/2026/11/18/social-media-might-appear-informal-but-financial-promotion-rules-arent-ryder/'],
      },
      {
        h: 'Rates go out of date by lunchtime',
        p: 'Post a rate or a monthly payment and the FCA’s rules also ask for the APRC, just as prominent, and a representative example. You’d have to take it down the moment it goes, too. Most brokers are better off explaining than quoting.',
        src: ['Rules on figures in mortgage adverts, 3A.5 (FCA)', 'https://handbook.fca.org.uk/handbook/mcob3a/mcob3as5'],
      },
      {
        h: 'Keep people’s numbers out of the comments',
        p: 'Someone will post their salary and ask what they can borrow. Hide it, and ask them to ring.',
      },
    ],
    example: {
      label: 'Example mortgage broker',
      cards: [
        { day: 0, time: '12:30', channel: 'facebook', cp: 'Buying your first home? Start by finding your last three months of bank statements. Many lenders ask for them, and some want more.', shot: 'A set of keys on a kitchen table' },
        { day: 2, time: '18:00', channel: 'instagram', cp: 'Self-employed? Keep your tax calculations and your accounts in one folder. It’s the first thing we’ll ask you for.', shot: 'A folder of papers beside a laptop' },
        { day: 4, time: '10:00', channel: 'facebook', cp: 'Not sure when your mortgage deal ends? Look at your mortgage offer, log in to your lender’s website, or ring and ask them.', shot: 'An envelope and a pair of glasses on a table' },
      ],
    },
    faq: [
      ['Can a mortgage broker advertise on Facebook?', 'Yes. If a post promotes a mortgage or your advice on one, it has to meet the FCA’s rules, and an appointed representative needs it approved the way their network asks.'],
      ['Can we post when a client gets their keys?', 'With their clear permission, yes. Leave out the address, the price, the lender and anything about their credit history.'],
      ['Can we say “whole of market”?', 'Only if it’s true of your firm. If you work from a panel of lenders, say so.'],
    ],
  },

  {
    slug: 'care-homes',
    group: 'Health, care and pets',
    one: 'a care home',
    also: ['nursing home', 'residential care', 'dementia care', 'respite care', 'home care agency'],
    checked: '22/12/2026',
    name: 'Care homes',
    short: 'Ordinary days, honest fees and photos with real consent.',
    title: 'Social media for care homes | Kanosena',
    description:
      'Show families an ordinary day in a UK care home. Post ideas, who chooses and how, and the rules on fees, ratings, reviews and photos of residents.',
    h1Html: '<span class="hl">Social media</span> for care homes',
    lede:
      'Most families start looking when something has gone wrong, and they have questions they feel awkward asking. Show an ordinary Tuesday, and answer the awkward ones in public.',
    ideasIntro: 'Posts for whoever in the family is doing the looking.',
    ideas: [
      ['An ordinary day', 'Breakfast, the garden, the quiz nobody agrees about. Not only the parties.'],
      ['Who’s on shift', 'A carer, a cook, a night nurse. What they do, and how long they’ve been with you.'],
      ['A question families ask', 'Can we visit at any time? Can he bring his chair? What happens at night?'],
      ['Fees, plainly', 'What a week costs, what’s in it and where to read the rest.'],
      ['Today’s menu', 'The real one, with how you handle soft diets and likes and dislikes.'],
      ['Come and look round', 'When, who’ll show them, and that they can come back unannounced.'],
    ],
    year: [
      ['January', 'Searches for care homes rise after families have spent Christmas together.'],
      ['Spring', 'The garden and the first trips out.'],
      ['June', 'Care Home Open Week was in mid June in 2026. Look out for the 2027 dates.'],
      ['July', 'The month “respite care” searches are highest, as carers plan a break.'],
      ['October and November', 'Care home searches rise again before winter.'],
      ['December', 'Visiting over the holidays, and who to ring for an urgent place.'],
    ],
    rules: [
      {
        h: 'A photo needs the resident’s own yes',
        p: 'Assume someone can decide until it’s shown they can’t, and help them to. If they can’t, a photo has to be in their best interests, not yours, and a relative can’t simply sign for them. For most posts, hands, a garden or a table will do. This is the law in England and Wales.',
        src: ['Making decisions about health and welfare (GOV.UK)', 'https://www.gov.uk/government/publications/health-and-social-care-workers-mental-capacity-act-decisions/making-decisions-about-your-health-welfare-or-finances'],
      },
      {
        h: 'Show the real weekly fee',
        p: 'Advice from the Competition and Markets Authority (CMA) says self-funding residents should be able to see up-to-date weekly fees, no more than one click from your home page. Quoting only your cheapest room can mislead people.',
        src: careHomeAdvice,
      },
      {
        h: 'Show your current rating, and only that one',
        p: 'In England you must by law show your latest Care Quality Commission rating in the home and on your website. Take the old one down everywhere, including old posts. Use the Commission’s own graphics without changing them, and don’t say it “endorses” you. Most homes in Wales must display their rating too.',
        src: ['Regulation 20A: display of ratings (CQC)', 'https://www.cqc.org.uk/guidance-regulation/providers/regulations-service-providers-and-managers/health-social-care-act/regulation-20a'],
      },
      {
        h: 'Don’t pick only the kind reviews',
        p: 'The CMA’s advice says reviews must come from real residents or their families, and warns against hiding bad ones or highlighting good ones that don’t match your inspection report. Link to where all of them are.',
        src: careHomeAdvice,
      },
      {
        h: 'Be careful with “outstanding”',
        p: 'The same advice says not to describe your care as “outstanding” or “superb” when your latest inspection says otherwise. Describe what you do.',
        src: careHomeAdvice,
      },
    ],
    example: {
      label: 'Example care home',
      cards: [
        { day: 1, time: '10:00', channel: 'facebook', cp: 'Can you visit at teatime? Yes, and you can stay for it. Tell us by lunchtime and we’ll lay another place.', shot: 'A table laid for tea with a pot and cups' },
        { day: 3, time: '14:30', channel: 'facebook', cp: 'New rooms can feel bare. Bring the armchair, the lamp and the photos from the hall. We’ll help you put them up.', shot: 'An armchair beside a window with a lamp' },
        { day: 5, time: '11:00', channel: 'instagram', cp: 'This morning’s job in the kitchen: two trays of cheese scones. They’ll be gone by lunch.', shot: 'A tray of scones cooling in a kitchen' },
      ],
    },
    faq: [
      ['Can a family member agree to a photo of a resident?', 'Not automatically. If the resident can decide, only they can say yes. If they can’t, it has to be a proper best interests decision, and someone with a health and welfare power of attorney may be the one to make it.'],
      ['Should we post about someone who has died?', 'Only if the family asks you to and has seen the words. Many would rather you sent a card.'],
      ['Do these rules cover all of the UK?', 'The CMA’s consumer advice does. Inspections don’t: Scotland, Wales and Northern Ireland each have their own regulator, and Scotland and Northern Ireland have their own laws on making decisions for someone.'],
    ],
  },

  {
    slug: 'opticians',
    group: 'Health, care and pets',
    one: 'an optician',
    also: ['optometrist', 'optical practice', 'eye tests', 'glasses', 'contact lenses', 'hearing tests'],
    checked: '22/12/2026',
    name: 'Opticians',
    short: 'Eye tests, frames and who gets a free NHS test.',
    title: 'Social media for opticians | Kanosena',
    description:
      'Post ideas for UK opticians: eye problems, new frames and NHS tests, with what people do first, 2027 search trends and the rules on price claims.',
    h1Html: '<span class="hl">Social media</span> for opticians',
    lede:
      'Lots of people don’t know you can look at a red or sore eye, or that their child’s test is free. Tell them, and show the frames in between.',
    ideasIntro: 'Posts that get people in before they squint.',
    ideas: [
      ['When to come to you first', 'A red eye, a sore lid, something in it. Say that sudden floaters or flashes are urgent.'],
      ['Who gets a free test', 'Under 16s, people aged 60 or over, people with diabetes. One group in each post.'],
      ['Frames on a real face', 'A colleague wearing them, with the price of the frame and lenses.'],
      ['What that machine does', 'The puff of air, the photo of the back of the eye. Take the worry out of it.'],
      ['Small repairs', 'Screws, nose pads, a bent arm. Say if you do them while people wait.'],
      ['Children’s first test', 'What age, how long, and that they don’t need to know their letters.'],
    ],
    yearIntro: 'The NHS groups in this guide are for England. Scotland, Wales and Northern Ireland each have their own rules.',
    year: [
      ['January', 'The highest month for “eye test” searches.'],
      ['March', 'A smaller rise in eye test and varifocal searches.'],
      ['June to August', 'Prescription sunglasses, swimming goggles and hay fever eyes.'],
      ['Late August', 'Tests before children go back to school.'],
      ['October', 'The highest month for “contact lenses” searches.'],
      ['November and December', 'Driving in the dark. It’s often when people notice a change.'],
    ],
    rules: [
      {
        h: 'Nothing misleading, confusing or unlawful',
        p: 'That’s the General Optical Council’s standard for advertising by the optical businesses it registers. It covers a post as well as a poster.',
        src: ['Standards for Optical Businesses, 2.2 (GOC)', 'https://optical.org/en/standards/standards-for-optical-businesses/2-2-you-ensure-compliance-with-relevant-regulations'],
      },
      {
        h: '“Optician” and “optometrist” are protected',
        p: 'The titles are protected by the Opticians Act, and you need the General Optical Council’s agreement to put one in a business name. Check job titles before you introduce someone in a post.',
        src: ['Regulated words in business names (GOV.UK)', 'https://www.gov.uk/government/publications/incorporation-and-names/annex-c-other-regulated-words-and-expressions'],
      },
      {
        h: 'Compare prices only if people can check them',
        p: 'In November 2025 the Advertising Standards Authority (ASA) upheld complaints about an advert for low-cost glasses. People couldn’t check the comparison, and the minimum order and delivery costs weren’t clear enough.',
        src: ['Ruling on a glasses advert, November 2025 (ASA)', 'https://www.asa.org.uk/rulings/select-specs-ltd-a25-1300448-select-specs-ltd.html'],
      },
      {
        h: 'Say who a free test is for',
        p: 'In England the NHS pays for some people, not all. They include children under 16, people aged 60 or over, and people with diabetes or glaucoma. “Free eye tests” with no detail will bring you arguments at the desk.',
        src: ['Free NHS eye tests and optical vouchers (NHS)', 'https://www.nhs.uk/nhs-services/opticians/free-nhs-eye-tests-and-optical-vouchers/'],
      },
      {
        h: 'Don’t claim lenses help with dyslexia',
        p: 'The Association of Optometrists says practices should avoid saying or hinting that they can diagnose or treat learning difficulties such as dyslexia.',
        src: ['Advertising standards (Association of Optometrists)', 'https://www.aop.org.uk/advice-and-support/clinical/scope-of-practice/advertising-standards'],
      },
    ],
    example: {
      label: 'Example optician',
      cards: [
        { day: 0, time: '09:00', channel: 'facebook', cp: 'Glasses slipping down your nose? Bring them in. We’ll adjust them while you wait.', shot: 'A pair of glasses and a tiny screwdriver on a cloth' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'New on the shelf: round frames in dark green. Yes, they’ll take varifocals.', shot: 'A row of frames on a wooden shelf' },
        { day: 4, time: '15:30', channel: 'facebook', cp: 'Your child doesn’t need to read to have an eye test. We use pictures instead.', shot: 'A picture chart for young children on a wall' },
      ],
    },
    faq: [
      ['Can opticians advertise free eye tests?', 'Yes, if you say who gets one. In England that’s certain groups on the NHS. If you’re paying for it yourself as an offer, give the terms and the end date.'],
      ['Can we show a photo of someone’s eye?', 'With their written permission, and with nothing that identifies them. Warn people first if it isn’t pretty.'],
      ['Should we answer eye questions in the comments?', 'Give general help on when to seek care, not a diagnosis. For sudden sight loss or an injury, tell people where to go straight away.'],
    ],
  },

  {
    slug: 'funeral-directors',
    group: 'Professional services and industry',
    one: 'a funeral director',
    also: ['undertaker', 'funeral home', 'funeral celebrant', 'memorial mason', 'cremation'],
    checked: '22/12/2026',
    name: 'Funeral directors',
    short: 'Calm answers, clear prices and what not to post.',
    title: 'Social media for funeral directors | Kanosena',
    description:
      'Gentle, useful posts for a UK funeral director: common questions, prices and the people behind the door, with the CMA rules on showing your price list.',
    h1Html: '<span class="hl">Social media</span> for funeral directors',
    lede:
      'People read your page long before they need you, and again on the worst day. Answer the practical questions quietly, show who’ll pick up the phone, and never sound as if you’re selling.',
    ideasIntro: 'Posts that would still feel right to someone who lost a parent this morning.',
    ideas: [
      ['What to do first', 'Who to ring at home, in hospital or at night. One situation in each post.'],
      ['Things you’re allowed to do', 'Choose the music, carry the coffin, wear yellow, have no service at all.'],
      ['Who answers the phone', 'A name, a face and that someone is there at three in the morning.'],
      ['What things cost', 'A link to your price list and one line that explains a term on it.'],
      ['Talking about it early', 'A question to ask a parent over a cup of tea.'],
      ['After the funeral', 'Local bereavement groups, ashes, headstones and how long each takes.'],
    ],
    year: [
      ['January', 'Searches about funeral costs are highest. Keep prices and phone numbers easy to find.'],
      ['March', 'Mothering Sunday, on 07/03/2027, is hard for many people. Say something kind or say nothing.'],
      ['May', 'Dying Matters Awareness Week is usually in May. Check Hospice UK for the dates.'],
      ['June', 'Father’s Day, on 20/06/2027. The same care applies.'],
      ['September', 'A smaller rise in searches about funeral costs.'],
      ['December', 'Your hours, any remembrance service and who to ring for support.'],
    ],
    rules: [
      {
        h: 'Your price list has to be where you advertise',
        p: 'By law, funeral directors must show a Standardised Price List inside each branch, in its window, and one click from the home page of their website. If you don’t have a website, it has to be wherever you market online, which includes a Facebook Page.',
        src: funeralOrder,
      },
      {
        h: 'Never pay for an introduction',
        p: 'The same order bans payments or gifts that encourage hospitals, hospices or care homes to refer people to you. Take care that a thank-you post doesn’t look like one.',
        src: funeralOrder,
      },
      {
        h: 'Funeral plans are regulated',
        p: 'Only a provider authorised by the Financial Conduct Authority (FCA), or its appointed representative, can sell a new funeral plan. If that’s you, have your provider approve posts about plans. If it isn’t, don’t promote them.',
        src: ['Funeral plan providers (FCA)', 'https://www.fca.org.uk/news/news-stories/funeral-plan-providers-firms-not-authorised-29-july-2022'],
      },
      {
        h: '“Independent” and “family-owned” must be true',
        p: 'You should be able to show that you’re legally separate from any larger funeral group. “Family-run” and “family-owned” mean different things, so use the right one.',
        src: ['Funeral services (ASA)', 'https://www.asa.org.uk/advice-online/funeral-services.html'],
      },
      {
        h: 'Don’t use fear or shock',
        p: 'The ASA accepts that a funeral business will mention death, but adverts mustn’t cause distress without good reason. Avoid guilt, countdowns and jokes that a grieving person might meet by chance.',
        src: ['Harm and offence: death (ASA)', 'https://www.asa.org.uk/advice-online/offence-death.html'],
      },
    ],
    example: {
      label: 'Example funeral director',
      cards: [
        { day: 1, time: '10:00', channel: 'facebook', cp: 'You don’t have to wear black, and you don’t have to have hymns. Tell us what they were like and we’ll start there.', shot: 'A vase of yellow flowers on a plain table' },
        { day: 3, time: '14:00', channel: 'facebook', cp: 'When someone dies at home and it was expected, ring their GP surgery first, or 111 if it’s closed. There’s no need to rush. If it wasn’t expected, ring 999. We’re here at any hour after that.', shot: 'A telephone on a hall table in soft light' },
        { day: 5, time: '10:30', channel: 'instagram', cp: 'The garden behind our chapel is open to anyone who’d like to sit for a while. You don’t need to ask.', shot: 'A bench in a small, quiet garden' },
      ],
    },
    faq: [
      ['Should a funeral director be on social media at all?', 'Yes, if you keep it useful. A page with your hours, your prices and a few calm answers helps people who’d rather look than ring.'],
      ['Can we post about a funeral we arranged?', 'Only when the family has asked for it or agreed in writing, and has seen the words and pictures. Never show mourners, the coffin or a name without that.'],
      ['Should we turn comments off?', 'You can leave them on if someone checks them every day. Answer kindly, take personal details to the phone and hide anything hurtful.'],
      ['Is there anything different in Scotland?', 'Yes. Scotland has its own Funeral Director Code of Practice as well, and everyone in the trade there has to follow it.'],
    ],
  },

  {
    slug: 'tutors',
    group: 'Childcare and education',
    one: 'a tutor',
    also: ['private tutor', 'tuition centre', 'maths tutor', '11 plus tutor', 'music teacher', 'language teacher'],
    checked: '22/12/2026',
    name: 'Tutors and tuition centres',
    short: 'Exam dates, how you teach and proof parents can trust.',
    title: 'Social media for tutors and tuition centres | Kanosena',
    description:
      'Fill lessons through the year. Post ideas for UK tutors, 2027 exam dates, when parents search, and the rules on DBS checks, results and pupil photos.',
    h1Html: '<span class="hl">Social media</span> for tutors',
    lede:
      'Parents can’t sit in on your lessons before they choose you. Work one problem on camera, explain how you’d start with a nervous child, and they’ll have a fair idea.',
    ideasIntro: 'Posts that show how you teach.',
    ideas: [
      ['One question, worked through', 'Your hand, a pen and the step where most people go wrong.'],
      ['What a first lesson is like', 'How you find the gaps, and what you tell the parent afterwards.'],
      ['Help for parents', 'How to test spellings, what a grade boundary is, when to stop revising.'],
      ['Exam boards and dates', 'Which boards you teach, and when papers start.'],
      ['Spaces', 'The day, the time, the subject and the level. Update it as they go.'],
      ['Your checks and training', 'Your qualifications, your DBS certificate and where you teach.'],
    ],
    yearIntro: 'School dates are for England. A level and GCSE dates also cover Wales and Northern Ireland, though some papers there differ. Scotland has its own exams and dates.',
    year: [
      ['January', 'After mock exams. The second-highest time for tutor searches.'],
      ['March to May', 'Exam help. “GCSE maths tutor” searches peak in May.'],
      ['10 to 13 May', 'Key stage 2 tests (SATs) in England.'],
      ['10 May to 22 June', 'GCSE and A level exams. Keep posts calm and short.'],
      ['12 and 19 August', 'A level and GCSE results. Be ready for resit questions.'],
      ['September', 'The busiest month for “tutor near me”. Have your spaces up by late August.'],
    ],
    yearSrc: [
      ['Key stage 2 test dates (GOV.UK)', 'https://www.gov.uk/guidance/primary-assessments-future-dates'],
      ['GCSE and A level key dates, June 2027 (JCQ)', 'https://www.jcq.org.uk/wp-content/uploads/sites/2/2026/05/Key_Dates_June2027_FINAL.pdf'],
      ['Results days (AQA)', 'https://www.aqa.org.uk/exams-administration/results-days'],
    ],
    rules: [
      {
        h: 'You can now get an enhanced DBS check yourself',
        p: 'Since 21 January 2026, self-employed tutors in England and Wales have been able to apply for one through an umbrella body. If you mention it, say which check it is and when it was done. In Northern Ireland, apply to AccessNI the same way.',
        src: ['DBS checks for self-employed people (GOV.UK)', 'https://www.gov.uk/guidance/dbs-checks-for-self-employed-people-and-personal-employees'],
      },
      {
        h: 'In Scotland, you must join the PVG scheme',
        p: 'Tutoring children there, online or in person, without being in the Protecting Vulnerable Groups (PVG) scheme has been an offence since 1 July 2025.',
        src: ['Regulated roles and PVG (Disclosure Scotland)', 'https://www.disclosure.gov.scot/news/2025/02/regulated-roles-and-pvg'],
      },
      {
        h: 'You need evidence for what a review claims',
        p: '“She went from a 4 to a 7 because of you” is a claim about results, even in a parent’s words. The advertising rules want proof beyond the quote. “He stopped dreading maths” is safer.',
        src: testimonials,
      },
      {
        h: 'Say exactly what you’re qualified in',
        p: 'The Tutors’ Association asks its members to describe their qualifications and experience properly, and not to pretend they know what’s in an exam. It’s a good rule for everyone else too.',
        src: tutorCode,
      },
      {
        h: 'Don’t befriend your pupils',
        p: 'The same code tells members not to add pupils as friends on social media, or message them except about lessons and with a parent’s agreement. Keep one business page and talk to the parents.',
        src: tutorCode,
      },
      {
        h: 'Show the work, not the child',
        p: 'A page of working with no name on it tells parents plenty. If you do want a photo of a pupil, get a parent’s written yes and ask the child as well.',
      },
    ],
    example: {
      label: 'Example tutor',
      cards: [
        { day: 0, time: '17:00', channel: 'facebook', cp: 'Dividing fractions, the bit everyone forgets: you only flip the second one. Write “keep, change, flip” at the top of the page.', shot: 'A page of handwritten fractions with a pencil' },
        { day: 2, time: '19:30', channel: 'instagram', cp: 'What happens in a first lesson? We do five questions together, and I watch how you get there. No marks and no test.', shot: 'A desk with a lamp, a notebook and two chairs' },
        { day: 6, time: '18:00', channel: 'facebook', cp: 'I have a space for Year 10 maths on Thursdays at 5pm, online or at your kitchen table. Message me with the exam board.', shot: 'A laptop showing a blank whiteboard page' },
      ],
    },
    faq: [
      ['Can a tutor post pupils’ results?', 'You can share a true result with written permission and no name. Don’t suggest that other pupils will get the same, and don’t post only the best ones as if they were typical.'],
      ['Where do tutors find pupils?', 'Mostly through people who already know them. Local Facebook groups can help too, but read each group’s rules on adverts first.'],
      ['Should I show my prices?', 'It saves everyone a message. Give the price for a lesson, how long it is and what happens if someone cancels.'],
    ],
  },
];

export const professionResearch = {
  'nurseries-and-childminders': {
    lead: 'Write posts a parent would forward to someone at the gate. Parents ask other parents first, and about one in five hear about childcare on social media.',
    facts: [
      ['Word of mouth leads, social media counts', 'In a 2025 survey of 4,953 parents in England with children aged 14 or under, 43% got information about childcare by word of mouth, 36% from school and 22% from social media.', parents],
      ['Many parents still can’t find enough', 'In the same survey, 33% of parents whose children were all under five said there was too little information about local childcare. Opening hours, ages and spaces are worth repeating.', parents],
      ['Looking peaks twice', 'UK Google searches for “nursery near me” are highest in January and September, and lowest in December.', ownSearches],
    ],
    plan: [
      ['Where', 'Start with your Facebook Page, because parents share it. Add Instagram if someone will take photos of the room and the food each week.'],
      ['How often', 'Two posts a week: one from inside the setting, and one useful to any parent nearby.'],
    ],
    dates: [
      ['April funded places', 'Apply by 31/03/2027', 'Mid February', 'Who can apply, and how to get a code'],
      ['September places', 'September 2027', 'Early January', 'Ages, days and how to visit'],
      ['Open days', 'May and June', 'Late April', 'What parents will see and who they’ll meet'],
      ['September funded places', 'Apply by 31/08/2027', 'Early July', 'Apply before you go on holiday'],
      ['January starters', 'January 2028', 'October', 'Spaces left, by age'],
    ],
    drafts: [
      ['A place coming up', 'We’ll have a space in our [room name] from [month], for a child aged [age range], on [days]. Ring [name] on [number] to come and look round.', 'The empty room, tidy', 'As soon as you know', 'Take it down when it’s filled. Check your staff ratios allow it.'],
      ['Funded hours reminder', 'If you work and your child turns [age] before [date], you may be able to get funded hours from [term]. Apply on GOV.UK by [deadline]. Ask us what our sessions cost on top: [link].', 'The coat pegs or the garden gate', 'Six weeks before the deadline', 'Copy the dates from GOV.UK. Extras must be optional for funded hours.'],
      ['On the menu', 'This week the children are having [meal], [meal] and [meal]. Everything is cooked by [who]. We already cater for [real dietary needs].', 'A plate of the real food', 'Monday', 'Check it with whoever cooks.'],
      ['Meet the key person', '[First name] looks after the [room name] and has been with us since [year]. They trained in [real qualification] and are happiest when [true detail].', 'Them setting up, with no children in shot', 'When someone joins', 'Ask them first, and check the qualification.'],
      ['What settling in looks like', 'Before your child starts, you’ll have [number] visits. On the first, [what happens]. By the last, [what happens]. Bring [items].', 'A comfort toy on a small chair', 'July and December', 'Only describe what you always do.'],
      ['What we got up to', 'Today we [activity], using [materials]. To try it at home you need [items]. It’s good practice for [skill].', 'The finished craft, with no names on it', 'Any week', 'No faces, name labels or uniforms.'],
    ],
  },

  'law-firms': {
    lead: 'Explain what you do before anyone rings. People go back to a solicitor they’ve used or ask someone they trust, and about four in ten compare a few.',
    facts: [
      ['Past clients and family come first', 'In a 2026 survey of 3,802 people in England and Wales who had used a legal service, 21% chose a provider they or their family had used before and 18% followed a recommendation from family or friends.', legalChoice],
      ['Four in ten compare', 'In the same survey, 42% shopped around, and 11% found their provider by searching the internet. Prices and names that are easy to find help those people.', legalChoice],
      ['There’s no January rush for divorce', 'We looked at UK Google searches for “divorce solicitor”. They stay at much the same level from January to April and are a little higher in May and October. “Make a will” is different: it’s highest in March.', ownSearches],
    ],
    plan: [
      ['Where', 'Start with Facebook for wills, family and home moves. Instagram suits team news. Business clients are more likely to look on LinkedIn, which we’re still adding.'],
      ['How often', 'Two posts a week. One explains something, and one introduces a person or answers a practical question.'],
    ],
    dates: [
      ['Wills', 'January to March', 'Early January', 'What to think about before the first meeting'],
      ['Spring home moves', 'March to May', 'Early February', 'How long conveyancing takes, and why'],
      ['New tax year', '06/04/2027', 'Mid March', 'Which figures have changed, with a GOV.UK link'],
      ['Lasting powers of attorney', 'June and July', 'Late May', 'What one does, and who should have one'],
      ['Back from summer', 'September and October', 'Late August', 'Family law first meetings, and how to book'],
    ],
    drafts: [
      ['One stage of a house move', 'Buying a home? After [stage] comes [next stage]. That’s when we [what you do]. It usually takes about [your real time], and the thing that slows it down most is [real reason].', 'Keys, or a set of papers with no names', 'Tuesday morning', 'Use your own typical times, and say they vary.'],
      ['What to bring to a will meeting', 'Coming in to make a will? Bring [document], [document] and a note of [information]. The meeting takes about [length], and you’ll speak to [name], our [job title].', 'A notebook and pen', 'January to March', 'Check the job title, and only say “solicitor” if they are one.'],
      ['How we charge', 'For [service] we charge [fixed fee or range], [plus or including] VAT. That covers [what’s included]. It doesn’t cover [what isn’t]. The full list is at [link].', 'Your reception', 'Once a month', 'It must match your website word for word.'],
      ['A term explained', '“[Legal term]” means [plain meaning]. It matters when [situation]. This is general information. If it affects you, talk to a solicitor about your own case.', 'The word written on a card', 'Any week', 'Ask a qualified colleague to read it first.'],
      ['Someone new on the team', '[Name] has joined us as [exact job title], working on [area of law] with [colleague]. You can reach them on [number].', 'Them at their desk, with no files in view', 'Their first week', 'Check nothing on the desk or screen can be read.'],
      ['When you might not need us', 'You can do [task] yourself on [official site] for [official fee]. Come to us if [situation], because [real reason].', 'A laptop on a kitchen table', 'Any week', 'Check the official fee on the day you post.'],
    ],
  },

  garages: {
    lead: 'Show the fault, explain the fix and charge what you said. Drivers put a proper repair ahead of a cheap one.',
    facts: [
      ['Fixing it properly beats being cheap', 'In a survey of 2,000 UK drivers published in August 2026, 42% put reliability and correct repairs first when choosing a garage. 19% put cost first.', ['Motorists and garages (Tempcover, in Professional Motor Mechanic)', 'https://pmmonline.co.uk/news/trust-between-uk-motorists-and-garages-explored/']],
      ['Clear work and prices matter most', 'In a separate survey of 2,000 drivers published in October 2025, 47% said transparent work and pricing mattered most to them, and 28% struggled to find a garage they fully trust.', ['Driver challenges with garages (FixMyCar, in Professional Motor Mechanic)', 'https://pmmonline.co.uk/?p=43676']],
      ['Two rushes you can see coming', 'UK Google searches for “MOT near me” are highest in September and October. “Car air con regas” is even sharper: June runs at more than three times its monthly average.', ownSearches],
    ],
    plan: [
      ['Where', 'Start with Facebook, where local people ask each other for a good garage. Keep your opening hours and phone number right on Google.'],
      ['How often', 'Two posts a week: something from the workshop, and a reminder or a check people can do.'],
    ],
    dates: [
      ['Spring MOTs', 'March', 'Early February', 'Book ahead, and what often fails'],
      ['Air conditioning', 'May to July', 'Mid April', 'How to tell if it needs a regas'],
      ['Holiday checks', 'July and August', 'Late June', 'Tyres, coolant and towing'],
      ['Autumn MOTs', 'September and October', 'Early August', 'Come in early and keep the same date'],
      ['Winter batteries', 'November to January', 'Mid October', 'A battery test and what it costs'],
    ],
    drafts: [
      ['The part we changed', 'This [part] came off a [make and model] today. It should be [what good looks like]. This one was [what was wrong], which is why the driver noticed [symptom].', 'The old part beside the new one', 'The day you do it', 'Ask the owner, and keep the number plate out.'],
      ['MOT slots', 'We have [number] MOT slots in [week]. The test is [your fee], and it takes about [time]. Book on [number] or at [link].', 'The MOT bay', 'Four weeks before the rush', 'Your fee can’t be more than the official maximum.'],
      ['A light on the dash', 'If you see [warning light], it can mean [cause] or [cause]. You [can or can’t] keep driving. We’ll plug it in and tell you for [price].', 'The dashboard light', 'Any week', 'If in doubt, tell people to stop and ring.'],
      ['We told them not to bother', 'A customer asked us to replace [part]. We checked, and it has about [amount] left. We’ll look again in [time]. That’s how we work.', 'You with the part, still fitted', 'When it really happens', 'Only post a true one, with the owner’s yes.'],
      ['What’s in a service', 'Our [service name] is [total price] for [type of car]. We change [items] and check [items]. If we find anything else, we [what you do] before any work starts.', 'The checklist on a clipboard', 'Any week', 'Include VAT. Hide customer details on the sheet.'],
      ['Meet the technician', '[First name] has been fixing cars since [year] and trained in [real qualification]. Ask them about [subject].', 'Them at the bench', 'Twice a year', 'Check the qualification is current.'],
    ],
  },

  'therapists-and-counsellors': {
    lead: 'Make two things easy to see: that you’re qualified, and that what people tell you stays with you. Confidentiality matters to almost everyone, and only about one in four people check a register.',
    facts: [
      ['Confidentiality matters to nearly everyone', 'In a 2026 survey of 5,058 UK adults for BACP, 91% of those who’d had therapy said confidentiality was an important factor. Show it by never hinting at a client.', therapyViews],
      ['Few people check', 'In the same survey, only 26% of people who’d seen a therapist checked their qualifications and whether they were on a register. Tell people how to check yours.', therapyViews],
      ['January, then October', 'UK Google searches for “therapist near me” are highest in January, rise again in October and are lowest in December.', ownSearches],
    ],
    plan: [
      ['Where', 'One page you can keep up is enough. Instagram suits short, calm posts. Facebook is easier for people to pass on to a relative.'],
      ['How often', 'Once a week is fine. A steady page looks better than a busy month and then silence.'],
    ],
    dates: [
      ['New year enquiries', 'January', '27 December', 'What a first session is like'],
      ['Awareness week', 'May 2027', 'Late April', 'One thing you’d like people to know'],
      ['Exam season', 'May and June', 'Mid April', 'If you see young people, how it works'],
      ['Autumn enquiries', 'September and October', 'Late August', 'Your free times and fees'],
      ['Your winter break', 'Late December', 'Early December', 'Dates you’re away, and who to call'],
    ],
    drafts: [
      ['A space has opened', 'I have a space on [day] at [time], [in person in area or online]. Sessions are [length] and cost [fee]. If you’d like to talk first, [how to get in touch].', 'Your empty room', 'When it’s true', 'Take it down once it’s filled.'],
      ['Before a first session', 'If you’re coming to see me for the first time, here’s what happens. You’ll [arrival]. I’ll ask [question]. You don’t have to [reassurance]. At the end we’ll [what you agree].', 'The door or the chair', 'January', 'Describe what you really do.'],
      ['What my training means', 'I’m [exact title], trained in [real course] and registered with [body]. That means [what the body requires]. You can check me at [link].', 'A shelf of books', 'Every few months', 'Check that your registration is current.'],
      ['How I work', 'I work in a [approach] way. In a session that means [what it looks like]. It may suit you if [preference]. It may not if [honest limit].', 'A notebook, closed', 'Any week', 'Don’t say it treats or cures a condition.'],
      ['If you need help now', 'I can’t reply to urgent messages here. If you’re in crisis, contact [service] on [number], at any time. If someone is in danger, call [emergency number].', 'A plain colour, with the words large', 'Pin it, and check it monthly', 'Ring or look up every number before you post it.'],
      ['A question I’m often asked', '“[General question]” The answer is [short answer]. Everyone’s different, so ask me about [topic] when we talk.', 'A window or a plant', 'Any week', 'It must be a question many people ask, never one client’s.'],
    ],
  },

  builders: {
    lead: 'Show a real site, real progress and your real name. More than half of homeowners who’ve used a builder say recommendations mattered most, and your posts are what they find when they look you up.',
    facts: [
      ['Word of mouth wins', 'In a February 2026 survey, 834 UK homeowners who had used a builder were asked what mattered most. 55% put recommendations from friends, neighbours and family in their top three, and 23% put online reviews.', builderChoice],
      ['Trust stops projects', 'In the same research, 19% of 1,233 homeowners had put off building work in the last five years because they couldn’t find a builder they trusted.', builderChoice],
      ['Lofts are a January idea', 'UK Google searches for “loft conversion” peaked in January in each of the four years we checked. “House extension” is highest in January and March.', ownSearches],
    ],
    plan: [
      ['Where', 'Use Facebook for updates that neighbours will share, and Instagram for finished rooms. Photos do most of the work on both.'],
      ['How often', 'One post a week from each live site, and one that answers a question about cost or time.'],
    ],
    dates: [
      ['Loft planning', 'January and February', '27 December', 'What a loft involves, from survey to stairs'],
      ['Spring starts', 'March and April', 'Late January', 'Your next start date'],
      ['Summer builds', 'May to August', 'March', 'How you keep a family living at home'],
      ['Finished by Christmas', 'Start by September', 'July', 'What can honestly be done in time'],
      ['Next year’s diary', 'January to March 2028', 'October', 'Months still open'],
    ],
    drafts: [
      ['Week by week', 'Week [number] on our [type of project] in [town]. This week we [work done]. Next week [what’s next]. We’re [on time or honest reason for delay].', 'The same spot as last week', 'Friday afternoon', 'Get the owner’s yes, and don’t name the street.'],
      ['What you can’t see', 'Before the plaster goes on, here’s what’s behind it: [insulation], [pipes or cables] and [detail]. We photograph it all and give the owners a copy.', 'The open wall', 'First fix', 'Only say you hand over photos if you do.'],
      ['What moved the price', 'This job was quoted at [stage]. Then we found [problem]. We stopped, explained [options] and the owners chose [choice] before we carried on.', 'The problem you found', 'After it’s settled', 'Agree the wording with the owners. Leave their figures out.'],
      ['Our next start date', 'We can start a [type of project] in [month]. Before then we’d need to [visit, drawings, quote]. If you’re planning one, call [name] on [number].', 'A finished project', 'Two to three months before', 'Give a date you can keep.'],
      ['Three questions to ask us', 'Ask us who’ll be on site: it’s [answer]. Ask when you pay: it’s [stages]. Ask what isn’t included: [honest list].', 'The team by the van, plate hidden', 'January', 'Your quotes must say the same.'],
      ['Back for a visit', 'We finished this [room] in [month and year]. We went back to see how it’s holding up. The owners say they use it most for [their words].', 'The room in use', 'Any quiet month', 'Use their real words, with permission.'],
    ],
  },

  vets: {
    lead: 'Be the practice people nearby already know. Location matters most to owners, a friend’s word comes next, and half of them only look at one practice.',
    facts: [
      ['Near, then recommended', 'The competition regulator’s survey asked 1,757 UK pet owners who’d joined their practice in the last ten years why they chose it. 68% gave its location, 44% a recommendation and 17% online reviews. The survey ran in November 2024.', vetChoice],
      ['Half looked at one practice', 'In the same group, 51% considered only one practice. Most were choosing for routine care or before they needed any, so a healthy week is a good time to be seen.', vetChoice],
      ['Summer is flea season online', 'UK Google searches for “flea treatment for cats” peak in August. “Vets near me” is highest in July and August.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook first, because warnings and lost-pet posts get shared in local groups. Use Instagram if a nurse enjoys taking photos.'],
      ['How often', 'Two or three posts a week: a seasonal warning, something about the practice, and a patient if the owner agrees.'],
    ],
    dates: [
      ['New price rules', '23/03/2027', 'Early March', 'Where your price list is and how to read it'],
      ['Easter', '26/03 to 29/03/2027', 'Mid March', 'Chocolate, and who’s on call'],
      ['Heat and grass seeds', 'June to August', 'Late May', 'What to check after a walk'],
      ['Fleas', 'July to September', 'Mid June', 'Treating the home as well as the pet'],
      ['Fireworks', 'Late October to 5 November', 'Early September', 'Ask us early if your pet is frightened'],
    ],
    drafts: [
      ['Watch out for', 'We’ve seen [number] pets with [problem] this week. Look for [sign] and [sign]. If you spot either, [what to do] and ring us on [number].', 'The hazard, not a hurt animal', 'The week it starts', 'Use your real number, and have a vet check the advice.'],
      ['What a consultation costs', 'A standard consultation here is [total price] and lasts about [length]. If your pet needs more, we’ll [how you agree costs]. Our full price list is at [link].', 'The consulting room', 'March, then every few months', 'It must match the published list, with VAT in.'],
      ['Who owns us', '[Practice name] is owned by [owner or group]. The vets you’ll see are [names]. Out of hours, your call goes to [provider] at [place].', 'The team outside, or the front door', 'Twice a year', 'Name the group if you’re part of one.'],
      ['A patient, with permission', '[Pet’s name] came in with [problem]. We [what you did], and [he or she] went home after [time]. [Owner’s first name] said we could share this.', 'The pet, well again', 'When they’re better', 'Get the owner’s yes in writing. Name no medicines.'],
      ['Ask a nurse', 'Our nurses run [clinic] on [days]. They can help with [task], [task] and [task]. It costs [price or nothing]. Book on [number].', 'Scales, or a nurse’s hands at work', 'Any quiet week', 'Use “veterinary nurse” only for registered nurses.'],
      ['Before the fireworks', 'If your pet hates bangs, start now. Make a den in [place], shut the curtains and [tip]. If last year was bad, book in by [date] so there’s time to help.', 'A dog bed under a table', 'Early September', 'Don’t name or hint at a prescription medicine.'],
    ],
  },
  banks: {
    lead: 'Post help, not products. Fewer than one in five account holders visit a branch each month, so opening hours, scam warnings and a friendly face are worth more than another rate.',
    facts: [
      ['Few customers come in', 'In 2024, 18% of people with a day-to-day account visited a branch at least once a month. In 2017 it was 40%. The figures are from the FCA’s Financial Lives survey.', ['Access to Banking Review 2026 (GOV.UK)', 'https://assets.publishing.service.gov.uk/media/6b00158c2c7ef31e8b2078fa/ACCESS_TO_BANKING_REVIEW_REPORT_2026.pdf']],
      ['Most payment scams start online', 'Of the 2025 cases where someone was tricked into sending money themselves, 66% began online. A warning in the same place can reach people first.', ['Annual Fraud Report 2026 (UK Finance)', 'https://www.ukfinance.org.uk/news-and-insight/press-release/fraud-report-2026-press-release']],
      ['August is student account month', 'UK Google searches for “student bank account” run at about three times their monthly average in August. Searches for “switch bank account” are highest in November.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook first, for local news and warnings people pass on. Instagram if you have a branch team happy to be seen.'],
      ['How often', 'Two posts a week. Keep a scam warning ready to go out the same day.'],
    ],
    dates: [
      ['New year budgets', 'January', 'Late December', 'How to see where your money goes in the app'],
      ['End of the tax year', '05/04/2027', 'Early March', 'What an ISA is, checked by compliance'],
      ['Students leaving home', 'August and September', 'Early July', 'What to bring to open an account'],
      ['Switching season', 'October and November', 'Mid September', 'What happens to direct debits when you move'],
      ['Shopping scams', 'From 26/11/2027', 'Early November', 'One warning, repeated each week'],
    ],
    drafts: [
      ['A scam we’re seeing', 'People near [place] are getting [calls or texts] saying [what they claim]. It isn’t us. We’ll never ask you for [what you never ask for]. If you’ve had one, ring [number].', 'A plain card with the warning on it', 'The day you hear of it', 'Don’t show a real message with someone’s details in it.'],
      ['Branch hours', 'From [date], our [branch] is open [days and hours]. It’s usually quietest at [time]. For cash and cheques when we’re shut, try [Post Office or hub].', 'The front door', 'Two weeks before, then the day before', 'Match the sign, the website and Google.'],
      ['One job in the app', 'Lost your card? Open the app, tap [menu], then [button]. You can turn it back on if it turns up in your coat. No app? Ring [number].', 'A phone showing a test account', 'Any week', 'Never use a real account in the picture.'],
      ['We’re at the hub', 'You’ll find [name] from [bank] at [hub or library] on [day], [times]. They can help with [tasks]. They can’t do [task], so ring us for that.', 'The colleague outside the building', 'The day before', 'Say what can’t be done there.'],
      ['Planned maintenance', 'Our [service] will be off from [time] to [time] on [date]. [What still works] will work as normal. Take out any cash you need before then.', 'A simple text card', 'A week before, then that morning', 'Post again when it’s back.'],
      ['Meet someone on the counter', '[Name] has worked at our [branch] for [length of time]. Ask them about [task]. They’re in on [days].', 'Them at the counter, with the screen turned away', 'Once a month', 'No customers or screens in view.'],
    ],
  },

  'financial-advisers': {
    lead: 'Show people what working with you is like. People who’ve used an adviser tend to trust them, but few check who they’re listening to.',
    facts: [
      ['People who use advisers trust them', 'In a June 2026 survey for Aviva, 81% of people who had used a financial adviser found them trustworthy. Financial influencers scored 56%.', ['Financial information online (Aviva)', 'https://www.aviva.co.uk/financial-advice/knowledge-centre/financial-information-online/']],
      ['Most don’t check credentials', 'In a 2026 survey of 2,000 UK credit card holders, 76% said they wouldn’t check a financial professional’s credentials before following advice. Show them how.', ['Britons fail to check credentials (Zable, in The Intermediary)', 'https://theintermediary.co.uk/2026/07/76-of-britons-fail-to-check-credentials-before-following-financial-advice/']],
      ['Pension questions come early in the year', 'UK Google searches for “pension advice” run about a quarter above average from January to March, and are lowest in December.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook reaches people nearing retirement and their families. Many advisers also use LinkedIn, which we’re still adding, so post there by hand for now.'],
      ['How often', 'One good post a week that’s been approved beats three that haven’t.'],
    ],
    dates: [
      ['New year questions', 'January to March', 'Early January', 'What happens at a first meeting'],
      ['End of the tax year', '05/04/2027', 'Mid February', 'Your last day for new paperwork'],
      ['Pensions and Inheritance Tax', '06/04/2027', 'Early February', 'What changes, with a GOV.UK link'],
      ['After the summer', 'September', 'Mid August', 'What a yearly review covers'],
      ['Christmas closing', 'December', 'Late November', 'Last appointments, and who to ring'],
    ],
    drafts: [
      ['Your first meeting', 'A first meeting with us takes about [length] and costs [amount or nothing]. You’ll meet [name]. Bring [documents]. We’ll ask about [topics], and you can say no at the end.', 'The meeting room, set for two', 'January', 'Say if there’s a charge.'],
      ['A word explained', '“[Term]” means [plain meaning]. You might see it when [situation]. This is general information, not advice about your own money.', 'The word written by hand', 'Any week', 'Have it approved, as you would a leaflet.'],
      ['How we charge', 'We charge [fee type] for [service]. For [typical job] that’s usually [range]. You’ll have the exact figure in writing before you decide anything.', 'A printed fee sheet', 'Once a quarter', 'It must match your client agreement.'],
      ['Look us up', 'You can check us on the Financial Services Register. Search for [firm name] or [reference number]. It shows [what it shows]. Do the same for anyone who contacts you out of the blue.', 'The register open on a laptop', 'Twice a year', 'Check your own entry first.'],
      ['The tax year is ending', 'If you want us to deal with [task] before [tax year end], we need [paperwork] by [your cut-off date]. After that we can’t promise it’ll be done in time.', 'A desk calendar', 'Mid February', 'Don’t push people to rush a decision.'],
      ['Exam passed', '[Name] has passed [exact qualification]. That means they can now [what they can do]. Well done from all of us.', 'Them, with permission', 'The week it happens', 'Use the qualification’s proper name.'],
    ],
  },

  architects: {
    lead: 'Show how you solve a problem, from first sketch to finished room. We found no good UK survey of how people choose an architect, so these facts are about when and how often they hire one.',
    facts: [
      ['One in four renovators hired one', 'In a 2025 survey of UK homeowners on Houzz, 25% of the 508 who had renovated in 2024 hired an architect. That was five points up on the year before.', ['UK Houzz and Home study 2025 (Houzz)', 'https://st.hzcdn.com/static/econ/2025HHUK.pdf']],
      ['Home projects are half of planning', 'Councils in England decided 36,800 householder applications from July to September 2026. That was half of all their decisions, and 91% were granted.', ['Planning applications in England, July to September 2026 (GOV.UK)', 'https://www.gov.uk/government/statistics/planning-applications-in-england-july-to-september-2026/planning-applications-in-englandjuly-to-september-2026-statistical-release']],
      ['Fees first, then permission', 'UK Google searches for “architect fees” and “loft conversion” are highest in January. “Planning permission” is highest in March.', ownSearches],
    ],
    plan: [
      ['Where', 'Instagram for drawings, models and finished rooms. Add Facebook if you do extensions and lofts for local families.'],
      ['How often', 'One or two a week. A single project can fill a month.'],
    ],
    dates: [
      ['Loft and extension plans', 'January to March', 'Late December', 'How a small project runs, stage by stage'],
      ['Planning searches', 'March', 'Mid February', 'What needs permission, with a link to the council'],
      ['Finished photographs', 'May to July', 'Early April', 'Ask past clients if you can visit'],
      ['Planning next year', 'September and October', 'Late August', 'How long drawings and permission take'],
      ['Models and details', 'November', 'Late October', 'One drawing a week'],
    ],
    drafts: [
      ['Before we drew anything', 'The clients at [place] told us [problem]. The room faced [direction] and [other limit]. So the first thing we moved was [change].', 'The room as it was', 'The start of a set of posts', 'Get the clients’ yes to words and pictures.'],
      ['The version we dropped', 'This was our [first or second] idea for [project]. We liked [feature]. It didn’t work because [reason]. What we built instead is [solution].', 'The old sketch', 'Any week', 'Never blame the client or the council.'],
      ['On site', 'At [project] this week: [what went in]. It’ll do [job] once [next stage] is finished. Built by [builder].', 'The work, with safety gear on', 'The day of the visit', 'Ask the builder, and hide the address.'],
      ['A detail', 'Look at where the [part] meets the [part]. We made the gap [size] so that [reason]. Made by [maker] in [material].', 'A close-up in side light', 'Midweek', 'Credit the maker by name.'],
      ['How long it takes', 'For a [project type] we usually allow [time] for drawings, [time] for permission and [time] on site. The part people forget is [stage].', 'Drawings pinned to a wall', 'January', 'Use your own past projects.'],
      ['One year later', 'We went back to [project] after [time]. They use [room] for [use], which we didn’t expect. If we did it again we’d change [detail].', 'The room as it’s lived in', 'A year after finishing', 'Tidy nothing without asking.'],
    ],
  },

  recruiters: {
    lead: 'Put the pay in the post. Four in ten jobseekers say they won’t apply without it, and a job post that hides it wastes your week as well as theirs.',
    facts: [
      ['Pay decides it', 'In an August 2026 survey of 1,043 UK jobseekers, 41% said they wouldn’t apply without salary information, and 66% called pay the most important part of a job advert.', ['Candidate Behaviour Barometer 2026 (CV-Library, in Onrec)', 'https://www.onrec.com/node/129440']],
      ['Posts won’t fill every job', 'Of 791 UK organisations that tried to recruit, 14% named unpaid posts on sites such as Facebook among their most effective methods. Use posts beside your job boards, not in place of them.', ['Resourcing and talent planning report 2026 (CIPD)', 'https://www.cipd.org/globalassets/media/knowledge/knowledge-hub/reports/2026-pdfs/9218-resource-and-talent-planning-2026-report-web.pdf']],
      ['Two rushes a year', 'UK Google searches for “recruitment agency near me” are highest in January and October, and nearly a third below average in August.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for local, shift and temporary work. LinkedIn matters for office and senior roles. We’re still adding it, so post those there yourself for now.'],
      ['How often', 'Three a week: two jobs and one piece of help. Take filled jobs down the same day.'],
    ],
    dates: [
      ['New year job hunt', 'January', 'Late December', 'What you’re hiring for, with the pay'],
      ['Minimum wage changes', 'April', 'Mid March', 'New rates on every live advert'],
      ['Autumn rush', 'September and October', 'Mid August', 'What employers are asking for this year'],
      ['Christmas temps', 'October and November', 'Early September', 'Shifts, dates and hourly pay'],
      ['Getting ready for January', 'December', 'Early December', 'CV checks before the holidays'],
    ],
    drafts: [
      ['A job that’s open', '[Job title] in [place]. [Temporary or permanent]. [Pay] for [hours]. You’ll need [minimum experience, training and qualifications]. The work is [what they’ll do]. Apply by [how]. [Full business name].', 'The place of work, if the employer agrees', 'As soon as it’s confirmed', 'Have the employer’s written yes.'],
      ['This one’s gone', 'We’ve filled the [job title] job in [place]. Thanks to everyone who applied. We’ll reply to all of you by [day]. We have [number] more like it.', 'The old post, marked filled', 'The day it’s filled', 'Only promise replies you’ll send.'],
      ['A question they’ll ask', 'At a [type of job] interview you’ll probably be asked “[question]”. They want to know [what it shows]. Have [example] ready.', 'A notebook with the question on it', 'Sunday evening', 'Ask a client which question they use.'],
      ['A day in the job', 'A [job title] shift at [type of employer] starts at [time]. The hard part is [honest detail]. The good part is [honest detail]. Would it suit you?', 'Gloves, boots or a headset, with no logo', 'Midweek', 'Check it with someone who does it.'],
      ['For employers', 'We’ve been looking for [job title] for [time]. What’s stopping people is [reason]. The last one we filled offered [change].', 'You at your desk', 'Tuesday morning', 'Don’t make the employer easy to guess.'],
      ['Who to ring', '[Name] looks after [type of work] in [area]. Ring them on [number] between [times]. They’d rather have a call than a perfect CV.', 'Them on the phone', 'Once a month', 'Check the number works.'],
    ],
  },

  manufacturers: {
    lead: 'Show the work and the people doing it. Nearly half of UK adults know the Made in Britain mark, but most say labels don’t make it clear what’s made here.',
    facts: [
      ['People can’t tell what’s made here', 'In a YouGov survey of 2,095 UK consumers published in May 2026, 54% said labels on non-food goods don’t clearly show when something is made in Britain. 49% knew the Made in Britain mark.', ['Britons struggling to find UK-made goods (The Manufacturer)', 'https://www.themanufacturer.com/articles/britons-struggling-to-find-uk-made-goods-on-shelves-despite-rising-demand/']],
      ['Parents are coming round', 'In a 2023 survey of 2,436 people, 44% of parents would encourage a son to work in manufacturing and 36% a daughter. In 2018 it was 24% and 14%. Post for parents as well as school leavers.', ['Perceptions of manufacturing (Savanta for Make UK)', 'https://www.makeuk.org/news-and-events/news/2023/12/07/public-believes-manufacturing-is-critical-to-the-uk-economy']],
      ['Apprentices look in August', 'UK Google searches for “apprenticeships near me” are about 30% above average in August, when results come out, and stay high in September.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for jobs, apprentices and the people who live near you. Instagram for how it’s made. Trade buyers are more likely to be on LinkedIn, which we’re still adding.'],
      ['How often', 'Once a week is enough if it’s a real photo from the shop floor.'],
    ],
    dates: [
      ['National Apprenticeship Week', '08/02/2027 to 14/02/2027', 'Mid January', 'An apprentice’s own words'],
      ['Trade shows', 'Your show dates', 'Six weeks before', 'Stand number, and what you’ll bring'],
      ['Summer shutdown', 'July or August', 'Early June', 'Last order date and restart date'],
      ['A level and GCSE results', '12/08/2027 and 19/08/2027', 'Mid July', 'Apprentice places, pay and how to apply'],
      ['Christmas orders', 'November', 'Early October', 'Last date for delivery before you close'],
    ],
    drafts: [
      ['How it’s made', 'This starts as [raw material]. First we [process], then we [process]. It takes [time] and has to be within [tolerance]. It ends up in [use].', 'Three stages in a row', 'Midweek', 'Ask the customer if it’s their design.'],
      ['Our apprentice’s month', '[Name] is in year [year] of a [apprenticeship]. This month they learned to [skill]. [Mentor] is teaching them. The hardest bit was [their words].', 'Them with the piece they made', 'National Apprenticeship Week, then monthly', 'Get their yes, and a parent’s if they’re under 18.'],
      ['Time on the machine', 'We have room for [process] from [date]. We work in [materials], up to [size]. Usual lead time is [time]. Send a drawing to [email].', 'The machine, running', 'When it’s true', 'Take it down when you’re full.'],
      ['Why this one failed', 'This [part] looks fine. It’s [amount] out, so it won’t leave the building. We check [how often] with [tool].', 'The gauge on the part', 'Any week', 'Use your own scrap, not a customer’s order.'],
      ['Find us at the show', 'We’re on stand [number] at [show], [dates]. We’re bringing [item], and [name] can talk about [topic]. Come and pick it up.', 'The item on a bench', 'Six weeks before, then that morning', 'Check the stand number.'],
      ['We’re taking on an apprentice', 'We have [number] place for a [job] apprentice. [Pay] for [hours], with [college] on [day]. You’ll need [requirements]. Apply at [link] by [date].', 'The bench they’d work at', 'Mid July', 'Say the pay and the hours.'],
    ],
  },
  'mortgage-brokers': {
    lead: 'Explain one step at a time, for the person who’s too embarrassed to ask. Most people with a recent mortgage used a broker, so your job is to be the one they’ve already heard of.',
    facts: [
      ['Six in ten use a broker', 'In a February 2026 survey of 2,059 UK adults, six in ten of those who had taken out a mortgage in the past five years used a broker.', ['Should you use a mortgage broker? (Which?)', 'https://www.which.co.uk/news/article/should-you-use-a-broker-to-get-a-mortgage-a4Hfu2W2oWa9']],
      ['It’s the reassurance they value', 'A lender’s 2026 survey asked 500 UK adults who had recently bought, remortgaged or spoken to a broker. 84% said brokers give them a sense of security.', ['Broker survey, June 2026 (Santander)', 'https://www.santander.co.uk/about-santander/media-centre/press-releases/mortgage-brokers-continue-to-score-with-homeowners']],
      ['January is your month', 'UK Google searches for “mortgage broker near me” run more than a third above average in January, and are lowest in December.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for home movers and people whose deal is ending. Instagram if you help a lot of first-time buyers.'],
      ['How often', 'Two a week: one explainer, and one that shows who you are.'],
    ],
    dates: [
      ['New year plans', 'January', 'Late December', 'The papers to find before you ring'],
      ['Spring market', 'March to May', 'Early February', 'What an agreement in principle is'],
      ['Moving season', 'June to August', 'Mid May', 'Who’s waiting for whom, and why'],
      ['After the summer', 'September', 'Mid August', 'Starting again if a sale fell through'],
      ['Deals ending in spring', 'November', 'Late October', 'How to find your end date, and when to ring'],
    ],
    drafts: [
      ['Papers to find', 'Before we talk, find [document], [document] and [document]. They need to cover the last [period]. Can’t find one? [What to do]. Ring [number] when you’re ready.', 'A neat pile of papers with nothing readable', 'January', 'Hide names, addresses and account numbers.'],
      ['Your deal is ending', 'If your deal ends in [month], start looking in [month]. If you do nothing, your lender will usually [what happens]. We’ll need [information] to start.', 'A calendar with one month circled', 'Once a month', 'Have the wording and any warning approved.'],
      ['Self-employed', 'Working for yourself? Most lenders we use want [number] years of [document]. If you’ve got less, [what’s possible]. It depends on the lender, so ask before you give up.', 'A van, a workbench or a laptop', 'Any week', 'Check it’s still true, and have it approved with any warning.'],
      ['What we charge', 'We charge [fee] and it’s due when [stage]. The lender [does or doesn’t] pay us as well. If you don’t go ahead, you owe [amount or nothing].', 'You at your desk', 'Once a quarter', 'Match your terms, and have it approved with any warning.'],
      ['What’s taking so long', 'Offer accepted? Now [who] does [task]. It usually takes about [your real time]. The most common hold-up is [reason], and you can help by [action].', 'A row of terraced houses', 'Moving season', 'Say times vary.'],
      ['A word explained', '“[Mortgage term]” means [plain meaning]. You’ll see it on [document]. It matters because [reason].', 'The word on a sticky note', 'Any week', 'Keep it general, and have it checked.'],
    ],
  },

  'care-homes': {
    lead: 'Show what an ordinary day looks like, and answer the questions families feel awkward asking. People who pay for care themselves lean on online searches and word of mouth.',
    facts: [
      ['Directories, search and word of mouth', 'In a 2026 survey of 1,000 families who support or organise someone’s care, 55% used NHS or council directories, 40% online search and 38% word of mouth. Among those paying for it themselves, search (50%) and word of mouth (48%) came first.', familyCare],
      ['Reputation comes before cost', 'In the same survey, 30% said reputation shaped their final choice and 29% said safety. 25% said cost. The survey covered all kinds of care, not only care homes.', familyCare],
      ['Two times of year to be ready', 'UK Google searches for “care homes near me” are a little higher in January and October. “Respite care near me” is highest in July.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook. It’s where families, staff and neighbours will look for you, and relatives like to see what’s going on.'],
      ['How often', 'Two or three small posts a week. Let the staff take the pictures, and one person check them.'],
    ],
    dates: [
      ['After Christmas', 'January', 'Late December', 'How to start the conversation, and who to ring'],
      ['Carers’ holidays', 'June to August', 'Early May', 'What a respite stay includes'],
      ['Open days', 'Your own date', 'Four weeks before', 'Who’ll show you round, and tea'],
      ['Before winter', 'October and November', 'Mid September', 'Rooms, vaccines and visiting'],
      ['Holiday visiting', 'December', 'Late November', 'Meal times, parking and overnight stays'],
    ],
    drafts: [
      ['A question families ask', 'People often ask us [question]. The answer is [honest answer]. If your [relative] is different, tell us and we’ll [what you’d do].', 'The front door, open', 'Sunday afternoon', 'Ask the manager to read it first.'],
      ['Who’s on nights', '[Name] works nights here. Between [time] and [time] they [what they do]. If your [relative] can’t sleep, they’ll [what happens].', 'The staff member, with permission', 'Midweek', 'No residents or care notes in view.'],
      ['What a week costs', 'A [room type] here costs from [amount] to [amount] a week if you’re paying yourself. That includes [what’s in it]. It doesn’t include [what isn’t]. Full list: [link].', 'An empty room, made up', 'Once a quarter', 'Never show only the lowest fee.'],
      ['Today’s lunch', 'It’s [dish] or [dish] today, then [pudding]. [Cook’s name] makes the soft version from the same food. [Resident’s comment, if they’re happy to share it].', 'The plate, before it goes out', 'About noon', 'Quote a resident only if they can decide for themselves and have said yes.'],
      ['Come and see us', 'We’re showing people round on [day] between [times]. [Name] will meet you. You can also turn up on another day without telling us. We’re at [address].', 'The lounge or garden', 'Two weeks before', 'Warn residents, it’s their home.'],
      ['We’re hiring', 'We need a [job] for [shifts]. It pays [amount]. You’ll be working with [name]. No experience? [What training you give]. Ring [number].', 'The team’s tea mugs', 'When it’s true', 'Give the pay and the hours.'],
    ],
  },

  opticians: {
    lead: 'Tell people what you can help with besides glasses. Only four in ten would come to you first with an eye problem, and a third shop around before they choose.',
    facts: [
      ['Many still go to the GP', 'In a survey of 2,014 UK people in early 2026, 41% said they’d go to an optician first with an eye problem. 23% would go to their GP and 13% to a pharmacy.', opticalSurvey],
      ['Younger people shop around', 'In the same survey, 33% of people who’d had a recent sight test compared practices first. Among 16 to 44 year olds it was 49%. Of those who bought glasses, 83% did so where they had the test.', opticalSurvey],
      ['New year, new glasses', 'UK Google searches for “eye test near me” run about 30% above average in January. “Contact lenses” is highest in October.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for families and older patients, Instagram for frames.'],
      ['How often', 'Two a week: one about eyes, one about what’s on the shelf.'],
    ],
    dates: [
      ['January tests', 'January', 'Late December', 'How long since your last one?'],
      ['Hay fever', 'May to July', 'Late April', 'What helps, and when to come in'],
      ['Back to school', 'Late August', 'Mid July', 'Free NHS tests for under 16s'],
      ['Contact lens searches', 'October', 'Mid September', 'What a first fitting involves'],
      ['Dark evenings', 'From 31/10/2027', 'Early October', 'Glare when you’re driving'],
    ],
    drafts: [
      ['Come to us first', 'Got [eye problem]? You can come here before the GP. We’ll [what you do], and it’s [free on the NHS or your price]. If you have [warning sign], don’t wait for us: go to [where].', 'The front of the practice', 'Monday morning', 'Ask an optometrist to check the advice.'],
      ['Is your test free?', 'You can have a free NHS sight test in England if you’re [group] or [group]. Bring [proof]. Not sure? Ring [number] and we’ll go through the list.', 'The test chart', 'Once a month', 'Copy the groups from the NHS page.'],
      ['New frames', 'These came in on [day]: [brand or style] in [colour]. The frame is [price], and [lens type] lenses add [price]. [Name] is wearing them.', 'A colleague, by the window', 'Payday week', 'Give the price people will really pay.'],
      ['What this machine does', 'This is the [machine]. It [what it does] and takes [time]. It [does or doesn’t] touch your eye. We use it because [reason].', 'The machine, with no patient', 'Any week', 'If it costs extra, say so.'],
      ['Mended while you wait', 'Lost a screw? We can usually [repair] in [time] for [price or nothing], even if you didn’t buy them here. We can’t mend [what you can’t].', 'Tiny screws on a cloth', 'Midweek', 'Warn that old frames can snap.'],
      ['A child’s first test', 'Bring your child from about age [age]. It takes [time]. We’ll ask them to [what they do]. If they’ve had enough, we stop and you come back.', 'The children’s frames', 'School holidays', 'No children in the picture without a parent’s yes.'],
    ],
  },

  'funeral-directors': {
    lead: 'Be useful, quiet and easy to reach. Nearly half of people who die have already said which funeral director they want, so it helps to be known kindly long before you’re needed.',
    facts: [
      ['Many choices are already made', 'In a 2025 survey of 1,500 people who had arranged a funeral in the past four years, 46% said the person who died had named the funeral director they wanted.', costOfDying],
      ['Four in ten compare prices', 'In the same survey, 39% compared prices, and most of those did it online. A clear price list helps people who can’t face ringing round.', costOfDying],
      ['Wishes often go unsaid', 'Over half of the people arranging a funeral didn’t know whether the person wanted to be buried or cremated. A gentle post can start that conversation.', costOfDying],
      ['Cost questions rise in January', 'UK Google searches for “funeral cost” are about a quarter above average in January, with a smaller rise in September.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook, because it’s where local families and community groups are. Leave paid adverts alone on days such as Mothering Sunday.'],
      ['How often', 'Once a week is plenty. Pause everything if there’s been a local tragedy.'],
    ],
    dates: [
      ['Cost questions', 'January', 'Early January', 'What’s on the price list, in plain words'],
      ['Mothering Sunday', '07/03/2027', 'The day itself', 'One kind line, or nothing'],
      ['Talking about wishes', 'May', 'Late April', 'A question to ask someone you love'],
      ['Father’s Day', '20/06/2027', 'The day itself', 'One kind line, or nothing'],
      ['Remembrance services', 'December', 'Mid November', 'When, where and that anyone can come'],
    ],
    drafts: [
      ['Who to ring first', 'If someone dies [at home or in a care home] and it was expected, the first person to ring is [who]. You can take your time. If it wasn’t expected, ring the emergency services first. When you’re ready, we’re on [number], day or night.', 'A plain card with the number on it', 'Any week', 'Check the local process with a GP or hospital.'],
      ['You’re allowed to', 'You can [choice people don’t know about]. A family we helped chose [example, with their agreement]. If you’ve got an idea, ask. We’ll tell you honestly if it can’t be done.', 'Flowers, a song sheet or a colourful scarf', 'Midweek', 'Never identify a family by accident.'],
      ['Who’ll answer', 'If you ring at night you’ll speak to [name]. They’ve worked here for [length of time]. They’ll ask for [information], and the rest can wait until morning.', 'Them, in everyday clothes', 'Once a quarter', 'No hearse or coffin behind them.'],
      ['A line on our price list', 'Our price list says “[term]”. That means [plain meaning], and it costs [amount]. You don’t have to have it. The whole list is here: [link].', 'The price list, readable', 'January', 'It must match the list in your window.'],
      ['A question to ask', 'Next time you’re having a cup of tea with [mum, dad or a friend], ask: “[gentle question].” Write the answer down and tell someone where it is.', 'Two mugs on a table', 'Sunday afternoon', 'Read it as if you’d had bad news today.'],
      ['Afterwards', 'If you’re finding it hard, [local group] meets at [place] on [day]. You don’t need to book, and it [costs or is free]. You can go months or years later.', 'The door of the hall', 'Once a month', 'Ask the group before you post.'],
    ],
  },

  tutors: {
    lead: 'Teach something small in public. Parents find it hard to tell from a search who’s any good, so let them see how you explain things.',
    facts: [
      ['Nearly three in ten have had a tutor', 'In a 2025 survey of secondary school pupils aged 11 to 17 in England and Wales, 29% of the 2,958 who were asked had had private tuition at some point. In London it was 45%.', ['Private Tutoring 2026 (Sutton Trust)', 'https://www.suttontrust.com/wp-content/uploads/2026/02/Private-Tutoring-2026.pdf']],
      ['Parents ask other parents', 'Researchers spoke to 42 parents in England who had paid for tuition. Many relied on recommendations, and one said of searching online: “how do I trust them?” It’s a small study, but a useful one.', ['Parental choice of private tuition (British Educational Research Journal)', 'https://discovery.ucl.ac.uk/id/eprint/10216416/1/British%20Educational%20Res%20J%20-%202025%20-%20Holloway%20-%20Parental%20choice%20of%20private%20tuition%20%20Valuing%20attention%20%20judging%20quality%20and.pdf']],
      ['September, then January', 'UK Google searches for “tutor near me” run more than half as high again as usual in September. January is next.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook, where parents ask each other. Instagram suits short worked examples.'],
      ['How often', 'Two a week in term time. One can be the same question you explained in a lesson.'],
    ],
    dates: [
      ['After the mocks', 'January', 'Early January', 'What to do with a disappointing grade'],
      ['Exam season', '10/05/2027 to 22/06/2027', 'Late February', 'One topic a week, and last spaces'],
      ['Results days', '12/08/2027 and 19/08/2027', 'Early August', 'What a resit involves'],
      ['New school year', 'September', 'Mid August', 'Days and times you have free'],
      ['11 plus next year', 'September onwards', 'Early September', 'What the test covers where you live'],
    ],
    drafts: [
      ['One question', 'Try this: [question]. Most people [common mistake]. Do [first step] first, then [second step]. The answer’s in the comments.', 'Your handwriting, large', 'Teatime on a weekday', 'Check the answer twice.'],
      ['The first lesson', 'In a first lesson I [what you do]. It lasts [time] and costs [price]. Afterwards I tell the parent [what you share]. If I’m not the right tutor, I’ll say so.', 'The desk, set for two', 'Late August', 'Only offer what you’ll really do.'],
      ['Spaces this term', 'I have [number] spaces for [subject] at [level], on [days and times]. Lessons are [online or place] and cost [price]. I teach [exam board]. Message me with [information].', 'A timetable with gaps', 'When a space opens', 'Take it down when they’re gone.'],
      ['For parents', 'If your child says “[common complaint]”, try [small thing to do]. It takes [time]. Don’t [common mistake], even though it’s tempting.', 'A kitchen table with homework on it', 'Sunday evening', 'Use your own experience, not a child’s story.'],
      ['My checks', 'I have a [type] DBS check from [month and year]. I trained in [qualification], and I’ve taught [subject] for [length of time]. Ask me for [references] before you decide.', 'You, at your desk', 'Twice a year', 'Don’t post the certificate itself.'],
      ['Results are out', 'Not the grade you wanted in [subject]? If a university place depends on it, ring them and your school today. If not, take a day off first. After that you can [option] or [option]. The deadline for [resit entry] is [date].', 'A mug and a closed book', 'Results week', 'Check the date with the school or exam board.'],
    ],
  },
};
