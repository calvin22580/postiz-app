// OURS (2026-12-22): the second set of trade and profession guides. The same
// two shapes as trades.mjs and industries.mjs, whose rules apply here too, plus:
// - group: where it sits in the "find yours" list;
// - one: the singular with its article, for question headings;
// - also: other names people type;
// - shot: a line describing the photo that suits each example post (no faces,
//   no seasons), in place of kick, big and art.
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

export const professions = [
  {
    slug: 'nurseries-and-childminders',
    group: 'Health, care and pets',
    one: 'a nursery',
    also: ['nursery', 'childminder', 'pre-school', 'playgroup', 'childcare', 'day nursery'],
    checked: '22/12/2026',
    name: 'Nurseries and childminders',
    short: 'Funded hours, open days and keeping children’s photos private.',
    title: 'Social media for nurseries and childminders | Kanosena',
    description:
      'What a UK nursery or childminder can post without showing a child’s face, when parents look for places in 2027, and the DfE and Ofsted rules to know.',
    eyebrow: 'For nurseries, pre-schools and childminders',
    h1Html: '<span class="hl">Social media</span> for nurseries and childminders',
    lede:
      'Parents want to picture their child’s day with you. Show the room, the food and the garden, say when places come up, and keep the children themselves off the page.',
    ideasIntro: 'Posts that answer what parents ask on a visit.',
    ideas: [
      ['Places coming up', 'The age group, the days and the start date. Parents plan months ahead.'],
      ['The room before anyone arrives', 'Paint out, blocks stacked, coats pegs empty. It shows the day without showing a child.'],
      ['What’s for lunch', 'This week’s menu, and how you handle allergies.'],
      ['Funded hours, explained', 'Who can apply, by when, and what your setting charges extra for.'],
      ['Meet a key person', 'Their name, their room and what they trained in, with their agreement.'],
      ['Settling in', 'How many visits, who stays and what to bring on the first morning.'],
    ],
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
        p: 'In England, extras such as meals and nappies must be voluntary for funded hours, and can’t be a condition of the place. Your charges for them should be on your website, so link to them.',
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
        { day: 2, time: '12:15', channel: 'instagram', cp: 'Lentil bolognese today, with peas the children helped to shell. We’ll talk through any allergies before your child’s first lunch.', shot: 'A small bowl of pasta and peas on a child-height table' },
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
    group: 'Professional services',
    one: 'a law firm',
    also: ['solicitor', 'solicitors', 'lawyer', 'conveyancer', 'conveyancing', 'wills', 'family law'],
    checked: '22/12/2026',
    name: 'Law firms',
    short: 'Plain-English explainers, fees and what the SRA expects.',
    title: 'Social media for law firms and solicitors | Kanosena',
    description:
      'What a UK law firm can post about wills, conveyancing and family law, when people search in 2027, and the SRA rules on publicity and confidentiality.',
    eyebrow: 'For solicitors, conveyancers and small law firms',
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
        p: 'Solicitors must not make unsolicited approaches to members of the public, except to current or former clients. The SRA’s guidance includes approaches made online that target people individually. So answer questions people bring to you, and don’t message someone because they posted about a divorce.',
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
    eyebrow: 'For independent garages and MOT centres',
    h1Html: '<span class="hl">Social media</span> for garages',
    lede:
      'Drivers worry about paying for work they didn’t need. Show the worn part, say what it cost to put right, and remind people about their MOT before everyone else does.',
    ideasIntro: 'Posts that show drivers how you work.',
    ideas: [
      ['The worn part', 'The old brake pad next to the new one. No sales pitch needed.'],
      ['MOT reminders', 'Post before the September rush, while you still have slots.'],
      ['What that light means', 'One dashboard light, what it can mean and whether it’s safe to drive.'],
      ['Checks people can do', 'Tyre tread, washer fluid, bulbs. Each one saves a failed test.'],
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
        p: 'The published MOT fees are maximums. Test stations can charge less, and can’t add a fee for paying by card.',
        src: ['MOT testing guide: accounts and fees (DVSA)', 'https://www.gov.uk/guidance/mot-testing-guide/l-accounts-and-fees'],
      },
      {
        h: 'Get the “month minus a day” rule right',
        p: 'Drivers can have an MOT up to a month, minus a day, before it runs out and keep the same renewal date. It’s a good reason to book early, as long as you quote it exactly.',
        src: ['When to get an MOT (GOV.UK)', 'https://www.gov.uk/getting-an-mot/when-to-get-an-mot'],
      },
      {
        h: 'Only say “guaranteed” with the terms',
        p: 'The same code says not to use “guarantee” or “warranty” in an advert unless the full terms are set out there or given in writing first.',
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
    eyebrow: 'For counsellors, psychotherapists and private practices',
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
    eyebrow: 'For builders, extension and renovation firms',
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
    eyebrow: 'For independent veterinary practices',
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
      ['March', 'Small practices must publish price lists from 23/03/2027. Easter chocolate too.'],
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
        p: 'Medicines classed as POM-V can’t be advertised to the public, and hinting at them doesn’t get round it. Talk about the problem and invite people to ask. A plain price list is allowed if every product gets equal space.',
        src: ['Advertise veterinary medicines legally (VMD)', 'https://www.gov.uk/guidance/advertise-veterinary-medicines-legally'],
      },
      {
        h: 'Keep “specialist” for specialists',
        p: 'Only vets on the RCVS specialist list may use the title. Others can say they have a particular interest in a field.',
        src: ['Titles, advertising and endorsement (RCVS)', 'https://www.rcvs.org.uk/veterinary-professionals/conduct-and-guidance/supporting-guidance/23-protection-of-title-advertising-and-endorsement'],
      },
      {
        h: 'Prove a saving before you claim one',
        p: 'If you say a pet care plan saves money, extra rules cover how you work it out. Check them before the post goes out.',
        src: ['What vets need to do after the CMA’s report (GOV.UK)', 'https://www.gov.uk/guidance/what-veterinary-businesses-and-vets-need-to-do-following-the-cmas-final-vets-report'],
      },
      {
        h: 'Ask before you post a patient',
        p: 'A pet’s name and illness can identify the owner. Get a yes from them, and don’t post an animal that’s still poorly.',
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
      ['Do the new price rules apply to social media posts?', 'They’re about your website and your premises. If a post mentions a price, link to the list and keep the two the same.'],
      ['How do we reply to an angry comment about a bill?', 'Thank them, say you’d like to talk it through and give a name and number. Don’t discuss the animal or the account in public.'],
    ],
  },
];

export const professionResearch = {
  'nurseries-and-childminders': {
    lead: 'Parents ask other parents first. Social media comes behind friends and school, so write posts a parent would forward to someone at the gate.',
    facts: [
      ['Word of mouth leads, social media counts', 'In a 2025 survey of 4,953 parents in England, 43% got information about childcare by word of mouth, 36% from school and 22% from social media.', parents],
      ['Many parents still can’t find enough', 'In the same survey, 33% of parents of children under five said there was too little information about local childcare. Opening hours, ages and spaces are worth repeating.', parents],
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
      ['Funded hours reminder', 'If your child turns [age] before [date], you may be able to get funded hours from [term]. Apply on GOV.UK by [deadline]. Ask us what our sessions cost on top: [link].', 'The coat pegs or the garden gate', 'Six weeks before the deadline', 'Copy the dates from GOV.UK. Extras must be optional for funded hours.'],
      ['On the menu', 'This week the children are having [meal], [meal] and [meal]. Everything is cooked by [who]. We already cater for [real dietary needs].', 'A plate of the real food', 'Monday', 'Check it with whoever cooks.'],
      ['Meet the key person', '[First name] looks after the [room name] and has been with us since [year]. They trained in [real qualification] and are happiest when [true detail].', 'Them setting up, with no children in shot', 'When someone joins', 'Ask them first, and check the qualification.'],
      ['What settling in looks like', 'Before your child starts, you’ll have [number] visits. On the first, [what happens]. By the last, [what happens]. Bring [items].', 'A comfort toy on a small chair', 'July and December', 'Only describe what you always do.'],
      ['What we got up to', 'Today we [activity], using [materials]. To try it at home you need [items]. It’s good practice for [skill].', 'The finished craft, with no names on it', 'Any week', 'No faces, name labels or uniforms.'],
    ],
  },

  'law-firms': {
    lead: 'People go back to a solicitor they’ve used, or ask someone they trust. The rest compare a few. Your posts help both groups understand what you do before they ring.',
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
    lead: 'Drivers go back to a garage that explained things and charged what it said. Use posts to show that to people who haven’t met you yet.',
    facts: [
      ['Fixing it properly beats being cheap', 'In a survey of 2,000 UK drivers published in August 2026, 42% put reliability and correct repairs first when choosing a garage. 19% put cost first.', ['Motorists and garages (Tempcover, in Professional Motor Mechanic)', 'https://pmmonline.co.uk/news/trust-between-uk-motorists-and-garages-explored/']],
      ['Clear work and prices matter most', 'In a separate survey of 2,000 drivers in October 2025, 47% said transparent work and pricing mattered most to them, and 28% struggled to find a garage they fully trust.', ['Driver challenges with garages (FixMyCar, in Professional Motor Mechanic)', 'https://pmmonline.co.uk/?p=43676']],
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
    lead: 'Some clients come through a doctor, some through a friend, and some find you alone late at night. Make it easy for all of them to see that you’re qualified, and that what they say stays with you.',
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
    lead: 'More than half of homeowners go by a recommendation. Then they look you up, so make sure they find a real site, real progress and your real name.',
    facts: [
      ['Word of mouth wins', 'In a February 2026 survey, 834 UK homeowners who had used a builder were asked how they chose. 55% said recommendations from friends, neighbours and family, and 23% said online reviews.', builderChoice],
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
    lead: 'Being nearby matters most, and a friend’s word comes next. Half of owners only ever look at one practice, so the aim is to be the one they already know.',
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
};
