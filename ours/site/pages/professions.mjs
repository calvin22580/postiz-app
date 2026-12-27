// OURS (2026-12-22): the second set of trade and profession guides. The same
// two shapes as trades.mjs and industries.mjs, whose rules apply here too, plus:
// - also: other names people type;
// - photo and alt: a picture for each example post, from public/photos (no
//   faces, no seasons).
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
const fundraisingCode = ['Code of Fundraising Practice (Fundraising Regulator)', 'https://www.fundraisingregulator.org.uk/sites/default/files/fr-code/Code%20of%20Fundraising%20Practice%20-%20English_0.pdf'];
const ricsLogo = ['Use of the RICS logo and designation by firms (RICS)', 'https://www.rics.org/content/dam/ricsglobal/documents/standards/Rules%20for%20the%20use%20of%20the%20RICS%20logo%20and%20designation%20by%20firms%20-%20February%202022.pdf'];
const ricsSocial = ['Use of social media: guidance for members (RICS)', 'https://rics.org/content/dam/ricsglobal/documents/regulation/Use-of-social-media-guidance_Sept2024.pdf'];
const surveyViews = ['Consumer views of home surveys 2026 (Yonder for RICS)', 'https://www.rics.org/content/dam/ricsglobal/documents/reports/Consumer-Views-of-Home-Surveys-Report.pdf'];
const underinsurance = ['Small business, big risk, January 2026 (Public First for the ABI)', 'https://www.abi.org.uk/globalassets/files/publications/public/gi/smallbusinessbigrisktacklingsmeunderinsurancejanuary2026.pdf'];
const usedVehicles = ['Selling used vehicles (Business Companion)', 'https://www.businesscompanion.info/en/quick-guides/goods/selling-used-vehicles'];
const adiCode = ['Driving instructor code of practice (DVSA)', 'https://www.gov.uk/government/publications/driving-instructor-code-of-practice/approved-driving-instructor-adi-code-of-practice'];
const instructorSurvey = ['Working as a driving instructor survey 2025 (DVSA)', 'https://www.gov.uk/government/publications/working-as-a-driving-instructor-survey-2025-results/working-as-a-driving-instructor-survey-2025-results'];
const cosmeticGuidance = ['Guidance on cosmetic interventions (CAP and BCAP)', 'https://www.asa.org.uk/static/2d213b66-cbf9-4a08-98a343cfe4cfce6c/Cosmetic-interventions-AG-Final.pdf'];
const practitionerSurvey = ['Practitioner survey 2026 (Professional Standards Authority)', 'https://www.professionalstandards.org.uk/news-and-updates/news/health-risk-blind-spot-uk-public-booking-baby-scans-fillers-and-therapy'];
const hearingAdvice = ['Hearing amplifiers and hearing aids (ASA)', 'https://www.asa.org.uk/advice-online/hearing-amplifiers-and-hearing-aids.html'];
const hearingSurvey = ['EuroTrak UK 2025 (Anovum for BIHIMA)', 'https://www.bihima.com/wp-content/uploads/2025/07/Anovum_EuroTrak_UK_2025.pdf'];
const pharmacyFirst = ['How is Pharmacy First working for patients? (Healthwatch England)', 'https://nds.healthwatch.co.uk/sites/default/files/reports_library/20250630%20How%20is%20Pharmacy%20First%20working%20for%20patients.pdf'];
const greenHeating = ['Marketing green heating and insulation: checklists (CMA)', 'https://www.gov.uk/government/publications/marketing-green-heating-and-insulation-products/product-and-pricing-checklists-and-videos'];
const energyAttitudes = ['Public Attitudes Tracker, spring 2026 (DESNZ)', 'https://www.gov.uk/government/statistics/desnz-public-attitudes-tracker-spring-2026/desnz-public-attitudes-tracker-heat-and-energy-use-in-the-home-spring-2026-uk'];
const cyberSurvey = ['Cyber security breaches survey 2025/2026 (GOV.UK)', 'https://www.gov.uk/government/statistics/cyber-security-breaches-survey-20252026/cyber-security-breaches-survey-20252026'];
const cyberEssentials = ['Cyber Essentials terms and conditions (IASME)', 'https://iasme.co.uk/cyber-essentials/terms-and-conditions/'];
const rentersGuide = ['Guide to the Renters’ Rights Act (GOV.UK)', 'https://www.gov.uk/government/publications/guide-to-the-renters-rights-act/guide-to-the-renters-rights-act'];
const landlordSurvey = ['English Private Landlord Survey 2026 (GOV.UK)', 'https://www.gov.uk/government/statistics/english-private-landlord-survey-2026-main-report/english-private-landlord-survey-2026-main-report'];
const childPhotos = ['Photographing and filming children (NSPCC)', 'https://learning.nspcc.org.uk/online-safety/photographing-filming-children'];
const sportPhotos = ['Photography in sports and activities (NSPCC)', 'https://sport.nspcc.org.uk/help-and-advice/topics/photographing-and-filming-children-in-sport/'];
const osteopathSurvey = ['Public and patient perceptions 2023 (YouGov for the General Osteopathic Council)', 'https://www.osteopathy.org.uk/wp-content/uploads/2026/06/GOsC-public-and-patients-perceptions-survey-2023.pdf'];
const activeChildren = ['Active Lives Children and Young People Survey 2025-26 (Sport England)', 'https://sportengland-production-files.s3.eu-west-2.amazonaws.com/s3fs-public/2026-12/Active-Lives-Children-and-Young-People-Survey-academic-year-2025-26-report_.pdf?VersionId=R7g2uxVaUeKTvJDkwX2ilYI90W3Q_5sS'];
const localFood = ['Attitudes and access to local food, May 2026 (Consumer Council for Northern Ireland)', 'https://www.consumercouncil.org.uk/sites/default/files/2026-05/106662%20Consumer%20Council%20-%20Attitudes%20and%20Access%20to%20Local%20Food%20Report%20v5%20for%20website.pdf'];
const butcherLabels = ['Labelling of meat (Business Companion)', 'https://www.businesscompanion.info/en/quick-guides/food-and-drink/food-labelling-for-butchers'];
const alcoholCode = ['Alcohol, section 18 of the CAP Code (ASA)', 'https://www.asa.org.uk/type/non_broadcast/code_section/18.html'];
const holidayHabits = ['Holiday Habits 2026-27 (ABTA)', 'https://www.abta.com/news/ai-catches-social-media-source-holiday-inspiration-traditional-sources-still-have-biggest-say'];
const atolTerms = ['ATOL terms from April 2026 (Civil Aviation Authority)', 'https://www.caa.co.uk/media/ppejhwoa/20260121-ors3-april-26-changes.pdf'];
const savingsClaims = ['Promotional savings claims (ASA)', 'https://www.asa.org.uk/advice-online/promotional-savings-claims.html'];
const bedBuying = ['Bed-buying survey 2026 (National Bed Federation)', 'https://www.bedfed.org.uk/latest-nbf-research-confirms-squeeze-on-consumer-spending/'];
const youngDrivers = ['Young people and driving careers (Opinion Matters for Samsara)', 'https://www.samsara.com/uk/blog/driving-careers-appeal-to-gen-z-but-recruitment-hurdles-persists'];
const parentVoice = ['Parent Voice Project report 1 (Public First)', 'https://theparentvoiceproject.org.uk/wp-content/uploads/Parent%20Voice%20Project%20Report%201.pdf'];
const schoolPhotos = ['Photos, videos and CCTV in schools (DfE)', 'https://www.gov.uk/guidance/data-protection-in-schools/taking-and-using-photos-and-videos-and-using-cctv-in-schools'];
const bestClaims = ['Claims to be the “best” (ASA)', 'https://www.asa.org.uk/advice-online/types-of-claims-best.html'];
const physioViews = ['How many Britons is physiotherapy helping? (YouGov)', 'https://yougov.com/en-gb/articles/49154-how-many-britons-is-physiotherapy-helping'];
const hotelFactors = ['What decides a UK hotel booking (YouGov)', 'https://yougov.com/en-gb/articles/52566-top-booking-factors-for-uk-travellers-and-the-dealbreakers-that-end-a-stay'];
const artistIncome = ['UK Artists’ Livelihoods report 2025', 'https://visualartists.ie/wp-content/uploads/2026/01/2025.11.27-Artists-Livelihoods-Report_Final.pdf'];
const whoOwnsCopyright = ['Ownership of copyright works (GOV.UK)', 'https://www.gov.uk/guidance/ownership-of-copyright-works'];
const acceptingReturns = ['Accepting returns and giving refunds (GOV.UK)', 'https://www.gov.uk/accepting-returns-and-giving-refunds'];
const brandEndorsements = ['Social media endorsements: guidance for brands (CMA)', 'https://www.gov.uk/government/publications/reviews-and-social-media-endorsements-guidance-for-businesses-and-brands/social-media-endorsements-guidance-for-brands'];
const fakeReviews = ['Fake reviews: short guide for businesses (CMA)', 'https://www.gov.uk/government/publications/fake-reviews-cma208/short-guide-for-businesses-publishing-consumer-reviews-and-complying-with-consumer-protection-law'];
const ticketPrices = ['Ticket pricing (ASA)', 'https://www.asa.org.uk/advice-online/ticket-pricing-1.html'];
const weddingReport = ['UK Wedding Report 2026 (Bridebook)', 'https://partners.bridebook.com/uk/wedding-report-2026'];
const doctorsOnline = ['Using social media as a medical professional (GMC)', 'https://www.gmc-uk.org/professional-standards/the-professional-standards/using-social-media-as-a-medical-professional/using-social-media-as-a-medical-professional'];

// OURS (2026-12-22): visitors see every guide, but Google is offered these
// twelve at a time. To open the next step, raise `released` and rebuild. Do it
// about two weeks apart, once most of the last step is indexed. Guides that lean
// on LinkedIn are in the last one, because we can't post there yet.
const released = 1;
const steps = [
  ['law-firms', 'aesthetic-clinics', 'architects', 'charities', 'banks', 'mortgage-brokers', 'pubs', 'travel-agents', 'opticians', 'therapists-and-counsellors', 'builders', 'osteopaths-and-chiropractors'],
  ['visitor-attractions', 'financial-advisers', 'car-dealers', 'nurseries-and-childminders', 'insurance-brokers', 'letting-agents', 'vets', 'tutors', 'garages', 'care-homes', 'funeral-directors', 'driving-instructors'],
  ['recruiters', 'it-support', 'hauliers-and-couriers', 'manufacturers', 'surveyors', 'audiologists', 'pharmacies', 'solar-and-heat-pump-installers', 'childrens-classes', 'butchers-and-farm-shops', 'kitchen-and-bathroom-showrooms', 'bed-and-furniture-shops'],
  // Written 23/12/2026.
  ['schools', 'artists-and-makers', 'physiotherapists', 'hotels', 'musicians-and-bands', 'authors', 'private-clinics', 'theatres', 'clothing-brands', 'wedding-venues'],
];
export const unreleased = steps.slice(released).flat();

export const professions = [
  {
    slug: 'nurseries-and-childminders',
    group: 'Childcare, education and charities',
    one: 'a nursery',
    also: ['nursery', 'childminder', 'pre-school', 'playgroup', 'childcare', 'day nursery'],
    related: ['childrens-classes', 'tutors'],
    checked: '22/12/2026',
    name: 'Nurseries and childminders',
    short: 'Funded hours, open days and keeping children’s photos private.',
    title: 'Social media for nurseries and childminders | Kanosena',
    description:
      'What a UK nursery or childminder can post without showing a child’s face, when parents look for places in 2027, and the DfE and Ofsted rules to know.',
    h1Html: '<span class="hl">Social media</span> for nurseries and childminders',
    lede:
      'Parents want to picture their child’s day with you. Show the room, the food and the garden, say when places come up, and keep the children themselves off the page.',
    ideasIntro: 'Think of what parents ask as they put their coats back on.',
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
        { day: 0, time: '07:45', channel: 'facebook', cp: 'The toddler room is ready for the morning: stacking toys on the table, books in the corner and the garden door open. Come and see it on a visit.', photo: 'nurseries-and-childminders-1', alt: 'Wooden stacking toys and puzzles on a low table' },
        { day: 2, time: '12:15', channel: 'instagram', cp: 'Pasta bows today, with cheese the children helped to grate. We’ll talk through any allergies before your child’s first lunch.', photo: 'nurseries-and-childminders-2', alt: 'A bowl of pasta bows beside a small pot of grated cheese' },
        { day: 4, time: '18:30', channel: 'facebook', cp: 'Not sure if you can get funded hours? Bring your questions when you visit and we’ll go through what’s covered and what costs extra.', photo: 'nurseries-and-childminders-3', alt: 'Small coats and a bag on a row of black pegs' },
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
    also: ['legal', 'solicitor', 'solicitors', 'lawyer', 'conveyancer', 'conveyancing', 'wills', 'family law'],
    related: ['estate-agents', 'accountants'],
    checked: '22/12/2026',
    name: 'Law firms',
    short: 'Plain-English explainers, fees and what the SRA expects.',
    title: 'Social media for law firms and solicitors | Kanosena',
    description:
      'What a UK law firm can post about wills, conveyancing and family law, when people search in 2027, and the SRA rules on publicity and confidentiality.',
    h1Html: '<span class="hl">Social media</span> for law firms',
    lede:
      'Most people meet a solicitor a few times in their life and don’t know what happens next. Explain one stage at a time, say who they’ll speak to, and keep every client out of it.',
    ideasIntro: 'Your readers are buying a home, making a will or going through a separation. They may never have needed a lawyer before.',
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
        { day: 0, time: '08:30', channel: 'facebook', cp: 'Buying your first home? Our plain-English guide explains what a conveyancer does at each stage.' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'Two trainee solicitors join us this week. They start with our family and property teams.' },
        { day: 4, time: '16:00', channel: 'facebook', cp: 'Making a will? Before we meet, write down what you own and who you’d like to look after things.' },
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
    group: 'Cars and driving',
    one: 'a garage',
    also: ['garage', 'mechanic', 'MOT centre', 'car repairs', 'tyres', 'bodyshop'],
    related: ['car-dealers', 'driving-instructors'],
    checked: '22/12/2026',
    name: 'Garages and MOT centres',
    short: 'MOT rushes, honest repairs and prices with VAT in.',
    title: 'Social media for garages and MOT centres | Kanosena',
    description:
      'Plan posts for a UK garage around MOT season, air con and winter checks. See what drivers say they trust, posts to fill in and the pricing rules.',
    h1Html: '<span class="hl">Social media</span> for garages',
    lede:
      'Drivers worry about paying for work they didn’t need. Show the worn part, say what it cost to put right, and remind people about their MOT before everyone else does.',
    ideasIntro: 'Drivers can’t see under the car. You can show them.',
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
        { day: 0, time: '07:30', channel: 'facebook', cp: 'New brake pads going on this morning. If yours are squealing, bring the car in and we’ll show you what’s left on them.', photo: 'garages-1', alt: 'A hand fitting a brake caliper over a disc' },
        { day: 2, time: '12:30', channel: 'facebook', cp: 'MOT due soon? You can have it done up to a month, minus a day, before it runs out and keep the same date. Ring us to pick a morning.', photo: 'garages-2', alt: 'The back of a white car raised on a garage lift' },
        { day: 4, time: '16:30', channel: 'instagram', cp: 'Before you set off this weekend, look at your tyres. Put a 20p in the grooves. If you can see its outer band, get them checked.', photo: 'garages-3', alt: 'The tread of a car tyre, close up' },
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
    also: ['counsellor', 'counselling', 'therapy', 'psychotherapist', 'psychologist', 'CBT', 'couples counselling'],
    related: ['osteopaths-and-chiropractors', 'tutors'],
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
        { day: 1, time: '19:00', channel: 'instagram', cp: 'You don’t need to know where to start. In a first session I’ll ask what brought you here, and you can say as much or as little as you like.', photo: 'therapists-and-counsellors-1', alt: 'Two armchairs either side of a small table with flowers' },
        { day: 3, time: '12:30', channel: 'facebook', cp: 'I have a space on Thursday evenings, in person or online. Sessions are 50 minutes. My fee and cancellation terms are on my website.', photo: 'therapists-and-counsellors-2', alt: 'A quiet room with a lamp on, a sofa and an armchair' },
        { day: 5, time: '09:30', channel: 'facebook', cp: 'Choosing a counsellor? Ask what they trained in and which register they’re on, then look them up. I’m happy to be checked.', photo: 'therapists-and-counsellors-3', alt: 'An open notebook and a mug beside a laptop' },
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
    related: ['architects', 'kitchen-and-bathroom-showrooms'],
    checked: '22/12/2026',
    name: 'Builders',
    short: 'Long projects, stage by stage, and contracts signed at home.',
    title: 'Social media for builders: what to post | Kanosena',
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
        { day: 0, time: '07:15', channel: 'facebook', cp: 'Week three of a kitchen extension. The trench is dug, the inspector has been, and the concrete went in this morning.', photo: 'builders-1', alt: 'A foundation trench with timber boards beside a house' },
        { day: 3, time: '12:15', channel: 'instagram', cp: 'We found an old drain where the new wall was going. We stopped, showed the owners, agreed the cost in writing and moved it.', photo: 'builders-2', alt: 'A deep trench with a spade and loose bricks beside it' },
        { day: 5, time: '10:00', channel: 'facebook', cp: 'Planning an extension? Ask any builder three things: who’ll be on site each day, when payments are due, and what isn’t in the price.', photo: 'builders-3', alt: 'A floor plan with a tape measure and a pen on it' },
      ],
    },
    faq: [
      ['What can I post when every job takes months?', 'Post the stage you’re at. Groundworks, walls, roof, first fix, plaster and snagging are six posts from one house.'],
      ['Can I show a customer’s home?', 'Ask them first, and again when it’s finished. Leave out the address, the number and anything that shows when they’re away.'],
      ['How is this different from the tradespeople guide?', 'It’s for builders and construction firms whose projects run for weeks or months. If most of your jobs take a day or two, use the guide for tradespeople.'],
    ],
  },

  {
    slug: 'vets',
    group: 'Health, care and pets',
    one: 'a vet practice',
    also: ['vet', 'veterinary practice', 'veterinary surgery', 'animal hospital', 'vet nurse'],
    related: ['pet-businesses', 'pharmacies'],
    checked: '24/12/2026',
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
        src2: ['Guide for small veterinary businesses (GOV.UK)', 'https://www.gov.uk/guidance/small-veterinary-businesses-complying-with-the-cmas-order'],
      },
      {
        h: 'Never promote a prescription-only medicine to owners',
        p: 'Medicines classed as POM-V or POM-VPS can’t be advertised to pet owners. Talk about the problem, don’t name a product, and invite people to ask. A price list is allowed if it includes every product in the category, all shown the same way.',
        src: ['Advertise veterinary medicines legally (VMD)', 'https://www.gov.uk/guidance/advertise-veterinary-medicines-legally'],
      },
      {
        h: 'Take care with “specialist” and “Dr”',
        p: 'Only vets on the RCVS specialist list may use “specialist”. Others can say they’re experienced in a field. A vet can use “Dr”, but add “veterinary surgeon” or “MRCVS” after the name so nobody takes them for a medical doctor.',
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
        { day: 0, time: '08:00', channel: 'facebook', cp: 'Back from a walk in long grass? Check between your dog’s toes and inside the ears. If they keep licking one spot or shaking their head, give us a ring.', photo: 'vets-1', alt: 'A fluffy white dog giving its paw to someone' },
        { day: 2, time: '12:45', channel: 'instagram', cp: 'Cats have their own waiting room here, with shelves so carriers stay off the floor. Cover yours with a towel that smells of home.', photo: 'vets-2', alt: 'A ginger cat lying in an open carrier' },
        { day: 4, time: '17:30', channel: 'facebook', cp: 'We’re owned by the vets who work here. Our consultation fee and price list are on our website, so you can see what a visit costs first.', photo: 'vets-3', alt: 'A brick building with a pale front door' },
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
    related: ['mortgage-brokers', 'charities'],
    checked: '22/12/2026',
    name: 'Banks, building societies and credit unions',
    short: 'Branch news, scam warnings and the FCA’s rules for posts.',
    title: 'Social media for banks and credit unions | Kanosena',
    description:
      'What a UK bank, building society or credit union can post: branch news, scam warnings and plain help, with 2027 dates and the FCA rules on each post.',
    h1Html: '<span class="hl">Social media</span> for banks',
    lede:
      'Most customers rarely come in, so a post may be the only time they hear from a real person. Use it for opening hours, scam warnings and help with everyday jobs, and leave the products to compliance.',
    ideasIntro: 'Useful things to say when you’re not selling anything.',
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
        { day: 0, time: '09:00', channel: 'facebook', cp: 'If someone rings and says they’re from your bank, hang up. Then call us on the number on the back of your card.' },
        { day: 2, time: '12:30', channel: 'facebook', cp: 'We’re at the library on Thursday from 10am, helping people get started with online banking. Bring your questions.' },
        { day: 4, time: '16:00', channel: 'instagram', cp: 'Our high street branch now opens on Saturday mornings, from 9am to 1pm.' },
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
    also: ['IFA', 'independent financial adviser', 'financial advice', 'wealth manager', 'pension adviser', 'financial planner'],
    related: ['mortgage-brokers', 'accountants'],
    checked: '22/12/2026',
    name: 'Financial advisers',
    short: 'Pensions in plain words, tax year dates and approval first.',
    title: 'Social media for financial advisers and IFAs | Kanosena',
    description:
      'What a UK financial adviser can post without giving advice in public: plain explanations, 2027 tax and pension dates, and the FCA rules to check first.',
    h1Html: '<span class="hl">Social media</span> for financial advisers',
    lede:
      'People often put off seeing an adviser because they don’t know what will happen or what it costs. Answer that in public. Save anything about their own money for the meeting.',
    ideasIntro: 'Explain how things work, without telling anyone what to do.',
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
        { day: 0, time: '08:00', channel: 'facebook', cp: 'First meeting with us? Bring your questions and any pension letters you have. There’s nothing else to prepare.' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'Before you deal with any financial firm, look it up on the FCA’s Financial Services Register. It’s free to check.' },
        { day: 4, time: '16:30', channel: 'instagram', cp: 'We’ve moved. You’ll find us above the bakery on Mill Street, with step-free access at the back.' },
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
    related: ['builders', 'surveyors'],
    checked: '22/12/2026',
    name: 'Architects',
    short: 'Projects from sketch to site, and who may use the title.',
    title: 'Social media for architects: what to post | Kanosena',
    description:
      'Turn drawings, models and site visits into posts for a UK architecture practice, with 2027 search trends and the rules on using the title “architect”.',
    h1Html: '<span class="hl">Social media</span> for architects',
    lede:
      'One project gives you months of posts: the sketch, the model, the frame going up, the first morning in the finished room. Show the thinking as well as the photograph.',
    ideasIntro: 'It’s all on your desk already.',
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
        { day: 0, time: '08:30', channel: 'instagram', cp: 'On site this morning: the roof timbers are going up at the village hall.' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'From drawing to model. This one goes to the client on Friday, so they can see how the building sits on the site.' },
        { day: 4, time: '16:00', channel: 'facebook', cp: 'Thinking about an extension? Check whether you need planning permission before you pay for drawings.' },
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
    also: ['recruiter', 'recruitment consultant', 'recruitment agency', 'employment agency', 'temp agency', 'staffing', 'headhunter'],
    related: ['manufacturers', 'care-homes'],
    checked: '22/12/2026',
    name: 'Recruitment agencies',
    short: 'Job posts with the pay in, and what the law says to include.',
    title: 'Social media for recruitment agencies | Kanosena',
    description:
      'Write job posts people answer. See what UK jobseekers want in an advert, when they search in 2027, and what the law says an agency must include.',
    h1Html: '<span class="hl">Social media</span> for recruiters',
    lede:
      'A job title and “DM me” won’t do it. Put the pay, the place and the hours in the post, then use the days between vacancies to help people get hired.',
    ideasIntro: 'Mostly for candidates, with a few for the people who hire them.',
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
        { day: 0, time: '08:00', channel: 'facebook', cp: 'Interview this week? Check the journey the night before, and take two questions to ask them.' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'Hiring? Put the salary in the advert. It saves time for you and for the people applying.' },
        { day: 3, time: '09:00', channel: 'instagram', cp: 'We’re speaking at the college careers day today from 10am. Bring your CV and we’ll read it with you.' },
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
    related: ['recruiters', 'hauliers-and-couriers'],
    checked: '22/12/2026',
    name: 'Manufacturers and engineers',
    short: 'The shop floor, apprentices and what “Made in Britain” means.',
    title: 'Social media for manufacturers: what to post | Kanosena',
    description:
      'Show how it’s made. Post ideas for UK manufacturers, when apprentices look for places in 2027, and the rules on “Made in Britain” and green claims.',
    h1Html: '<span class="hl">Social media</span> for manufacturers',
    lede:
      'Few people ever see inside a factory. A part coming off the machine, or an apprentice’s first good weld, does more for you than a photo of the building.',
    ideasIntro: 'You have three readers: buyers, future staff and the people who live nearby.',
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
        { day: 0, time: '07:30', channel: 'facebook', cp: 'The new milling machine is in. The first parts came off it this morning.' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'Four apprentices started on the shop floor this week, each with their own mentor.' },
        { day: 4, time: '15:00', channel: 'facebook', cp: 'Our next open day is on the last Friday of the month. See how a part goes from drawing to finished piece.' },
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
    related: ['estate-agents', 'surveyors'],
    checked: '22/12/2026',
    name: 'Mortgage brokers',
    short: 'First-time buyers, deals that are ending and FCA rules.',
    title: 'Social media for mortgage brokers: what to post | Kanosena',
    description:
      'What a UK mortgage broker can post for first-time buyers and people whose deal is ending, when they search in 2027, and the FCA rules to follow.',
    h1Html: '<span class="hl">Social media</span> for mortgage brokers',
    lede:
      'Buying a home is full of things nobody explains. Take them one at a time: what a lender looks at, which papers to find, when to ring about a deal that’s ending.',
    ideasIntro: 'Someone is buying, someone is moving and someone’s deal ends in June.',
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
        { day: 0, time: '12:30', channel: 'facebook', cp: 'Buying your first home? Start by finding your last three months of bank statements. Many lenders ask for them, and some want more.', photo: 'mortgage-brokers-1', alt: 'A bunch of door keys on a wooden table' },
        { day: 2, time: '18:00', channel: 'instagram', cp: 'Self-employed? Keep your tax calculations and your accounts in one folder. It’s the first thing we’ll ask you for.', photo: 'mortgage-brokers-2', alt: 'Folders, a calculator and a laptop on a desk' },
        { day: 4, time: '10:00', channel: 'facebook', cp: 'Not sure when your mortgage deal ends? Look at your mortgage offer, log in to your lender’s website, or ring and ask them.', photo: 'mortgage-brokers-3', alt: 'A pair of glasses beside a yellow envelope' },
      ],
    },
    faq: [
      ['Can a mortgage broker or adviser advertise on Facebook?', 'Yes. If a post promotes a mortgage or your advice on one, it has to meet the FCA’s rules, and an appointed representative needs it approved the way their network asks.'],
      ['Can we post when a client gets their keys?', 'With their clear permission, yes. Leave out the address, the price, the lender and anything about their credit history.'],
      ['Can we say “whole of market”?', 'Only if it’s true of your firm. If you work from a panel of lenders, say so.'],
    ],
  },

  {
    slug: 'care-homes',
    group: 'Health, care and pets',
    one: 'a care home',
    also: ['nursing home', 'residential care', 'dementia care', 'respite care', 'home care agency', 'carer'],
    related: ['audiologists', 'charities'],
    checked: '22/12/2026',
    name: 'Care homes',
    short: 'Ordinary days, honest fees and photos with real consent.',
    title: 'Social media for care homes: what to post | Kanosena',
    description:
      'Show families an ordinary day in a UK care home. Post ideas, who chooses and how, and the rules on fees, ratings, reviews and photos of residents.',
    h1Html: '<span class="hl">Social media</span> for care homes',
    lede:
      'Most families start looking when something has gone wrong, and they have questions they feel awkward asking. Show an ordinary Tuesday, and answer the awkward ones in public.',
    ideasIntro: 'Picture the daughter or son who’s doing the looking, late in the evening.',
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
        p: 'In England you must by law show your latest Care Quality Commission rating, with the date it was given, in the home and on your website. Take the old one down everywhere, including old posts. Use the Commission’s own graphics without changing them, and don’t say it “endorses” you. Most homes in Wales must display their rating too.',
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
        { day: 1, time: '10:00', channel: 'facebook', cp: 'Can you visit at teatime? Yes, and you can stay for it. Tell us by lunchtime and we’ll lay another place.', photo: 'care-homes-1', alt: 'A blue and white teapot and cups on a table' },
        { day: 3, time: '14:30', channel: 'facebook', cp: 'New rooms can feel bare. Bring the armchair, the lamp and the photos from the hall. We’ll help you put them up.', photo: 'care-homes-2', alt: 'A blue armchair and a lamp by a window' },
        { day: 5, time: '11:00', channel: 'instagram', cp: 'This morning’s job in the kitchen: two trays of cheese scones. They’ll be gone by lunch.', photo: 'care-homes-3', alt: 'Three scones on a wooden board' },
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
    related: ['audiologists', 'pharmacies'],
    checked: '22/12/2026',
    name: 'Opticians',
    short: 'Eye tests, frames and who gets a free NHS test.',
    title: 'Social media for opticians: what to post | Kanosena',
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
        { day: 0, time: '09:00', channel: 'facebook', cp: 'Wondering what this is? It’s a trial frame. We slot lenses in and out until the letters are sharp, and that tells us what to order for you.', photo: 'opticians-1', alt: 'A metal trial frame in a case of test lenses' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'New on the shelf: round frames in tortoiseshell and black. Yes, they’ll take varifocals.', photo: 'opticians-2', alt: 'Round glasses on two wooden shelves' },
        { day: 4, time: '15:30', channel: 'facebook', cp: 'Your child doesn’t need to read to have an eye test. With this chart, they point to where the gap is in each ring.', photo: 'opticians-3', alt: 'A pair of glasses on an eye test chart made of broken rings' },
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
    related: ['law-firms', 'charities'],
    checked: '22/12/2026',
    name: 'Funeral directors',
    short: 'Calm answers, clear prices and what not to post.',
    title: 'Social media for funeral directors: what to post | Kanosena',
    description:
      'Gentle, useful posts for a UK funeral director: common questions, prices and the people behind the door, with the CMA rules on showing your price list.',
    h1Html: '<span class="hl">Social media</span> for funeral directors',
    lede:
      'People read your page long before they need you, and again on the worst day. Answer the practical questions quietly, show who’ll pick up the phone, and never sound as if you’re selling.',
    ideasIntro: 'Read each one as if you’d lost a parent this morning. These should still feel right.',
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
        { day: 1, time: '10:00', channel: 'facebook', cp: 'You don’t have to wear black, and you don’t have to have hymns. Tell us what they were like and we’ll start there.', photo: 'funeral-directors-1', alt: 'Daffodils in a glass jar on a wooden table' },
        { day: 3, time: '14:00', channel: 'facebook', cp: 'When someone dies at home and it was expected, ring their GP surgery first. If it’s closed, ring 111, or the out-of-hours GP in Northern Ireland. There’s no need to rush. If it wasn’t expected, ring 999. We’re here at any hour after that.', photo: 'funeral-directors-2', alt: 'A yellow dial telephone on a small wooden cabinet' },
        { day: 5, time: '10:30', channel: 'instagram', cp: 'The garden behind our chapel is open to anyone who’d like to sit for a while. You don’t need to ask.', photo: 'funeral-directors-3', alt: 'A wooden bench by an old garden wall' },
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
    group: 'Childcare, education and charities',
    one: 'a tutor',
    also: ['private tutor', 'tuition centre', 'maths tutor', '11 plus tutor', 'music teacher', 'language teacher'],
    related: ['childrens-classes', 'driving-instructors'],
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
        { day: 0, time: '17:00', channel: 'facebook', cp: 'Factorising, the bit everyone forgets: take out whatever every term shares first. Then look for one square minus another.', photo: 'tutors-1', alt: 'A page of handwritten algebra with a pencil across it' },
        { day: 2, time: '19:30', channel: 'instagram', cp: 'What happens in a first lesson? We do five questions together, and I watch how you get there. No marks and no test.', photo: 'tutors-2', alt: 'An open squared exercise book with pencils and glasses' },
        { day: 6, time: '18:00', channel: 'facebook', cp: 'I have a space for Year 10 maths on Thursdays at 5pm, online or at your kitchen table. Message me with the exam board.', photo: 'tutors-3', alt: 'An open laptop and a lamp on a wooden desk' },
      ],
    },
    faq: [
      ['Can a tutor post pupils’ results?', 'You can share a true result with written permission and no name. Don’t suggest that other pupils will get the same, and don’t post only the best ones as if they were typical.'],
      ['Where do tutors find pupils?', 'Mostly through people who already know them. Local Facebook groups can help too, but read each group’s rules on adverts first.'],
      ['Should I show my prices?', 'It saves everyone a message. Give the price for a lesson, how long it is and what happens if someone cancels.'],
    ],
  },

  {
    slug: 'charities',
    group: 'Childcare, education and charities',
    one: 'a charity',
    also: ['charity', 'community group', 'food bank', 'hospice', 'voluntary group', 'social enterprise', 'charity shop'],
    related: ['visitor-attractions', 'childrens-classes'],
    checked: '22/12/2026',
    name: 'Charities and community groups',
    short: 'Where the money went, volunteers and the fundraising rules.',
    title: 'Social media for charities and community groups | Kanosena',
    description:
      'Plan a year of posts for a small UK charity: what makes people trust you, when volunteers look, posts to fill in, and the rules on appeals and raffles.',
    h1Html: '<span class="hl">Social media</span> for charities',
    lede:
      'Supporters want to know what happened to their money. Show one thing you did this week and what it cost, and you’ve answered them before they ask.',
    ideasIntro: 'For whoever looks after the page between everything else.',
    ideas: [
      ['Where a donation went', 'One amount, one receipt, one result.'],
      ['A volunteer’s shift', 'What they did, how long it took and who they had a cuppa with.'],
      ['What you need this week', 'Tins, drivers, a ladder. Say when you’ve got enough, too.'],
      ['How to get help', 'Who you’re for, when you’re open and whether people need to be referred.'],
      ['Thank you', 'The shop that saved you its boxes, the choir that passed a hat round.'],
      ['Come and see', 'An open morning, an annual meeting or a stall at the fair.'],
    ],
    yearIntro: 'The fundraising code covers the whole UK. Charity law differs in each nation.',
    year: [
      ['January', 'The busiest month of the year for people looking to volunteer.'],
      ['April', 'If your year ends in March, say what last year’s donations paid for.'],
      ['6 May', 'Local elections in many places. Post about your cause, never about a candidate.'],
      ['7 to 13 June', 'Volunteers’ Week. It starts on the first Monday in June, so the dates move each year.'],
      ['September', 'Clubs, groups and rotas start again.'],
      ['November and December', 'Christmas appeals, and your closing dates for donated goods.'],
    ],
    yearSrc: [
      ['Volunteers’ Week 2027 dates', 'https://volunteersweek.org/news-stories/volunteers-week-2027-date-confirmation'],
    ],
    rules: [
      {
        h: 'Say you’re a registered charity',
        p: 'In England and Wales, if your income was over £10,000 last year, your fundraising material must say you’re a registered charity. That includes asking for goods, not only money. Include your number.',
        src: ['Charity fundraising: trustee duties (Charity Commission)', 'https://www.gov.uk/government/publications/charity-fundraising-a-guide-to-trustee-duties-cc20/charities-and-fundraising'],
      },
      {
        h: 'Scotland and Northern Ireland differ',
        p: 'In Scotland, your name and charity number must be on your website’s home page, adverts and appeals. In Northern Ireland, the law for registered charities sets no income threshold, so say it in every appeal.',
        src: ['Publicising charitable status (OSCR)', 'https://www.oscr.org.uk/managing-a-charity/trustee-duties/publicising-charitable-status/'],
        src2: ['Charities Act (Northern Ireland) 2008, section 19', 'https://www.legislation.gov.uk/nia/2008/12/section/19'],
      },
      {
        h: 'Say what happens if you raise too much, or too little',
        p: 'If you ask for money for a new minibus, you have to explain what you’ll do with it if you miss the target or go past it. One line in the appeal is enough.',
        src: fundraisingCode,
      },
      {
        h: 'Get a clear yes before you tell someone’s story',
        p: 'Anyone who could be recognised must agree first, knowing where it’ll be used. If you’ve changed a name or a detail, say so. For a photo of a child under 13, ask a parent or guardian.',
        src: fundraisingCode,
      },
      {
        h: 'Check before you raffle online',
        p: 'A raffle is a lottery in law. In England, Scotland and Wales, you need a licence or a registration with the local council to sell tickets online, and that includes in a group. You can post about a raffle at your event without one, if tickets are only sold there on the day.',
        src: ['Fundraising and lotteries on social media (Gambling Commission)', 'https://www.gamblingcommission.gov.uk/public-and-players/guide/page/fundraising-and-lotteries-on-social-media'],
      },
      {
        h: 'Campaign for your cause, not a party',
        p: 'You can speak up about an issue that’s part of your purpose. You can’t support or oppose a party or a candidate, and that covers your social media.',
        src: ['Charities, elections and referendums (Charity Commission)', 'https://www.gov.uk/government/publications/speaking-out-guidance-on-campaigning-and-political-activity-by-charities-cc9/charities-elections-and-referendums'],
      },
      {
        h: 'Have a short social media policy',
        p: 'The Charity Commission says any charity that uses social media should have one: who can post, what to do if something goes wrong, and how you keep people safe.',
        src: ['Charities and social media (Charity Commission)', 'https://www.gov.uk/government/publications/charities-and-social-media/charities-and-social-media'],
      },
    ],
    example: {
      label: 'Example community charity',
      cards: [
        { day: 1, time: '10:00', channel: 'facebook', cp: 'We’re short of tinned fruit, rice and washing powder this week. We have plenty of pasta, thank you. Drop-off is at the church hall until noon. We’re a registered charity.', photo: 'charities-1', alt: 'Unlabelled tins stacked beside bags of food' },
        { day: 3, time: '18:30', channel: 'facebook', cp: 'Could you drive a van on alternate Tuesdays? It’s about two hours, we pay for the fuel and there’s always someone with you.', photo: 'charities-2', alt: 'The back of a van loaded with boxes and crates of vegetables' },
        { day: 5, time: '09:30', channel: 'instagram', cp: 'Your donations bought this fridge. It means we can now give out fresh fruit and vegetables, not only tins.', photo: 'charities-3', alt: 'An open fridge with jars, fruit, peppers and tomatoes' },
      ],
    },
    faq: [
      ['What should a small charity post about?', 'What you did, what you need and how to get help. Three plain posts a week beat one big campaign you can’t keep up.'],
      ['Can we post photos of people we help?', 'Only if they’ve clearly agreed and understand who’ll see it. Hands, a table or a stack of boxes often tell the story without a face.'],
      ['How do we ask for money without nagging?', 'Name the thing, name the price and say when you’ve reached it. Then show people what they bought.'],
    ],
  },

  {
    slug: 'surveyors',
    group: 'Home and property',
    one: 'a surveyor',
    also: ['surveyor', 'chartered surveyor', 'building surveyor', 'home survey', 'party wall surveyor', 'valuer'],
    related: ['estate-agents', 'mortgage-brokers'],
    checked: '22/12/2026',
    name: 'Surveyors',
    short: 'Survey levels in plain English, and what RICS lets you say.',
    title: 'Social media for surveyors: what to post | Kanosena',
    description:
      'Posts for UK surveyors: explain survey levels, show what you look for and be known before a buyer needs you. Includes a 2027 plan and the RICS rules.',
    h1Html: '<span class="hl">Social media</span> for surveyors',
    lede:
      'Buyers don’t book surveys often, and aren’t always sure what each level covers. Explain one level, one crack or one line of a report at a time.',
    ideasIntro: 'Things you say to buyers every week, written down once.',
    ideas: [
      ['The three levels', 'What each one is for, and a house it would suit.'],
      ['One defect', 'A slipped tile, a blocked airbrick, a crack that’s usually harmless. What it means and who to ask.'],
      ['What’s in the bag', 'Damp meter, ladder, binoculars, torch. What each one can and can’t tell you.'],
      ['Reading a report', 'What the ratings mean, and what to do first with a long one.'],
      ['A valuation isn’t a survey', 'Who it’s for, and what it leaves out.'],
      ['Local houses', 'The terraces, the clay, the flat roofs. What you often find round here.'],
    ],
    yearIntro: 'Written for England, Wales and Northern Ireland. In Scotland the seller’s Home Report includes a survey, so posts for sellers matter more there.',
    year: [
      ['January', 'People start looking. Explain what happens after an offer is accepted.'],
      ['January to March', 'RICS plans to publish the second edition of its Home Survey Standard. Follow the current one until it takes effect.'],
      ['March to May', 'The highest months for “home buyers survey” searches.'],
      ['July', 'Good light for roof photos. Offer to explain long reports.'],
      ['October', 'Gutters, damp and what to check before winter.'],
      ['December', 'The quietest month. Write next year’s explainers.'],
    ],
    yearSrc: [
      ['Home Survey Standard: September 2026 update (RICS)', 'https://www.rics.org/news-insights/home-survey-standard-2nd-edition-september-2026-update'],
      ['Selling a home (Citizens Advice Scotland)', 'https://www.citizensadvice.org.uk/scotland/family_parent/housing_scotland/selling_a_home_scotland.htm'],
    ],
    rules: [
      {
        h: '“Regulated by RICS” is for registered firms',
        p: 'Registered firms must put it on their business paperwork, and RICS recommends it on all adverts for surveying services. People can’t use it about themselves, and other firms can’t use it at all.',
        src: ricsLogo,
      },
      {
        h: 'Take care with “chartered surveyors”',
        p: 'A firm can use it only if it meets the RICS conditions, including that at least half of its partners or directors are chartered. A sole practitioner has to be chartered themselves.',
        src: ricsLogo,
      },
      {
        h: 'Trainees need a different title',
        p: 'Someone still qualifying can’t call themselves a chartered surveyor, even with “candidate” or “pending” added. “Trainee surveyor” is fine, and that goes for their own LinkedIn too.',
        src: ['Practice alert: designations and candidates, February 2026 (RICS)', 'https://www.rics.org/content/dam/ricsglobal/documents/regulation/Practice-Alert_Designations-and-Candidates_February-2026.pdf'],
      },
      {
        h: 'Keep the client’s house out of it',
        p: 'RICS tells members not to share anything that should be confidential to a client. Crop a defect tightly, leave out the street, and ask both your client and the owner. Nobody wants their hall ceiling on Facebook.',
        src: ricsSocial,
      },
      {
        h: 'Be open about who you recommend',
        p: 'Praising a builder who pays you for referrals could mislead people, and RICS uses that very example. The same goes for an agent. Say so, or don’t post it.',
        src: ricsSocial,
      },
      {
        h: 'Give a home buyer the full price',
        p: 'If you show a fee to home buyers, include VAT and anything else they can’t avoid. If it depends on the house, say what it depends on.',
        src: fullPrices,
      },
    ],
    example: {
      label: 'Example surveying practice',
      cards: [
        { day: 1, time: '08:00', channel: 'facebook', cp: 'A mortgage valuation is for your lender. It’s a limited check, and may not mention faults that are costly to fix. A survey is for you.', photo: 'surveyors-1', alt: 'A clipboard and pencil beside a tape measure' },
        { day: 3, time: '12:30', channel: 'instagram', cp: 'We carry binoculars so we can look at the chimney from the pavement. Slipped flashing is easy to miss and lets the rain in.', photo: 'surveyors-2', alt: 'A brick chimney with four pots against a blue sky' },
        { day: 4, time: '16:00', channel: 'facebook', cp: 'Got your report and it runs to fifty pages? Start with anything marked 3, then ring the surveyor. Talking it through is part of the job.', photo: 'surveyors-3', alt: 'A tall stack of clipped papers beside a pair of glasses' },
      ],
    },
    faq: [
      ['Can a surveyor post photos from a survey?', 'Only if your client and the owner both agree, and nobody could tell whose home it is. A close-up of a tile is fine to ask for. A front door isn’t worth the risk.'],
      ['Should I explain things people could look up?', 'Yes. Buyers do look, and most of what they find is general. You can say what it means for a 1930s semi near you.'],
      ['Is it worth posting for estate agents and brokers?', 'Buyers do ask them for names. A clear explainer is something they can pass on, so write it for the buyer and let them share it.'],
    ],
  },

  {
    slug: 'insurance-brokers',
    group: 'Professional services and industry',
    one: 'an insurance broker',
    also: ['insurance broker', 'commercial insurance', 'insurance adviser', 'landlord insurance', 'fleet insurance'],
    related: ['car-dealers', 'financial-advisers'],
    checked: '22/12/2026',
    name: 'Insurance brokers',
    short: 'Cover explained simply, and claims you can stand behind.',
    title: 'Social media for insurance brokers: what to post | Kanosena',
    description:
      'Post ideas for UK insurance brokers: what small firms misunderstand about cover, posts to fill in for 2027, and the FCA rules on savings and status.',
    h1Html: '<span class="hl">Social media</span> for insurance brokers',
    lede:
      'Your best posts answer the question a client asked this morning. What’s covered, what isn’t, and what they should tell you before it changes.',
    ideasIntro: 'Useful to a business owner with two minutes and a van to load.',
    ideas: [
      ['One word of the policy', 'Excess, average, indemnity period. A sentence each.'],
      ['Tell us when…', 'You hire someone, buy a machine, move the stock or start working from home.'],
      ['What it doesn’t cover', 'The exclusion people are most surprised by.'],
      ['What a claim needs', 'Photos, receipts, dates. What to do in the first hour.'],
      ['Who you’ll speak to', 'The person who picks up, and what they know about.'],
      ['Before the renewal', 'What to check, and how early to start.'],
    ],
    year: [
      ['January', 'The highest month for “insurance broker near me”.'],
      ['March', 'The highest month for “insurance broker”. Many firms’ years end now.'],
      ['June', 'Tools in vans, events and temporary staff.'],
      ['September', 'Check sums insured before the busy season.'],
      ['November', 'Burst pipes, storms and empty buildings over the holidays.'],
      ['December', 'The quietest month for searches. Say who’s on call.'],
    ],
    rules: [
      {
        h: 'Every post has to be fair and clear on its own',
        p: 'The Financial Conduct Authority (FCA) applies the same standard to a post as to a brochure. Don’t leave the catch in a link or below “see more”.',
        src: socialPromotions,
      },
      {
        h: 'Take care with “cheaper” and “save”',
        p: 'The FCA says a price claim should match what most people who respond will get, or say clearly how many do. The basis for it, and any big limits, have to be prominent.',
        src: ['Insurance promotions, ICOBS 2.2 (FCA)', 'https://handbook.fca.org.uk/handbook/icobs2/icobs2s2'],
      },
      {
        h: 'Be straight about who you work for',
        p: 'Before someone buys, you have to tell them whether you act for them or for the insurer, and either whether your advice comes from a fair analysis of the market or which insurers you use. Don’t let a post suggest more than that.',
        src: ['Status disclosure, ICOBS 4.1 (FCA)', 'https://handbook.fca.org.uk/handbook/icobs4/icobs4s1'],
      },
      {
        h: 'Mention the exclusion that matters',
        p: 'In 2013 the Advertising Standards Authority (ASA) ruled against a home insurance advert that didn’t say homes flooded in the past ten years were left out. It can also act on adverts that frighten people without good reason.',
        src: ['Insurance (ASA)', 'https://asa.org.uk/advice-online/financial-products-and-services-insurance.html'],
      },
      {
        h: 'Leave clients out of claim stories',
        p: 'Even without a name, a fire on a small estate is easy to place. Talk about the type of claim, or get written permission.',
      },
    ],
    example: {
      label: 'Example insurance broker',
      cards: [
        { day: 0, time: '07:45', channel: 'facebook', cp: 'Taking on your first employee? By law, you’ll usually need employers’ liability insurance from the day they start. Tell us before then, not after.', photo: 'insurance-brokers-1', alt: 'A white hard hat and work gloves on a bench' },
        { day: 2, time: '12:15', channel: 'facebook', cp: '“Average” is a word worth knowing. If you insure £50,000 of stock for £25,000, the insurer may pay only half of a smaller claim too.', photo: 'insurance-brokers-2', alt: 'Cardboard boxes marked fragile on metal shelves' },
        { day: 4, time: '15:30', channel: 'instagram', cp: 'Take ten minutes today to film a walk round your workshop. If you ever need to claim, you’ll be glad you did.', photo: 'insurance-brokers-3', alt: 'Rows of hand tools on a workshop wall' },
      ],
    },
    faq: [
      ['Do posts need to be approved?', 'If a post promotes insurance, treat it as a financial promotion and follow your firm’s sign-off. If you’re an appointed representative, your principal decides.'],
      ['Can I share a client’s review?', 'Yes, if it’s real and they agree. Avoid one that says you’re the cheapest, because then you’d need to prove it.'],
      ['Isn’t insurance too dull for social media?', 'Not when a pipe has burst. Keep each post to one situation your clients recognise.'],
    ],
  },

  {
    slug: 'car-dealers',
    group: 'Cars and driving',
    one: 'a used car dealer',
    also: ['car dealer', 'used cars', 'car sales', 'van sales', 'motorbike dealer', 'car showroom'],
    related: ['garages', 'insurance-brokers'],
    checked: '22/12/2026',
    name: 'Used car dealers',
    short: 'History, honest photos and prices with the fees in.',
    title: 'Social media for used car dealers: what to post | Kanosena',
    description:
      'Sell used cars with posts people believe: what worries UK buyers, six posts to fill in, a 2027 plan for plate changes, and the rules on fees and finance.',
    h1Html: '<span class="hl">Social media</span> for used car dealers',
    lede:
      'Buyers are worried about what you’re not telling them. Photograph the scratch, show the service book and put the real price on it.',
    ideasIntro: 'Every car gives you more than one post.',
    ideas: [
      ['The scratch', 'A close-up of the worst mark, before anyone has to ask.'],
      ['The paperwork', 'Service stamps, MOT history and the number of keys. Cover names, addresses and the V5C reference number.'],
      ['What we did to it', 'New tyres, a belt, a valet. What you fixed before it went on sale.'],
      ['Who it would suit', 'Fits two car seats. Easy to park. Tows a small caravan.'],
      ['How buying works', 'Viewing, test drive, part exchange, what to bring.'],
      ['After you’ve driven off', 'What your warranty covers and who to ring.'],
    ],
    yearIntro: 'Plate dates are for England, Scotland and Wales. Northern Ireland has its own number plates.',
    year: [
      ['January', 'The highest month for “used cars” searches.'],
      ['1 March', 'The 27 plate arrives, and part exchanges come in.'],
      ['May and June', 'Convertibles, estates and cars for holidays.'],
      ['August', 'First cars, after exam results and birthdays.'],
      ['1 September', 'The 77 plate arrives. More part exchanges.'],
      ['December', 'The quietest month for searches. Give your holiday hours.'],
    ],
    yearSrc: [['How number plates work (Auto Trader)', 'https://www.autotrader.co.uk/content/advice/how-does-the-number-plate-system-work']],
    rules: [
      {
        h: 'Put every compulsory fee in the price',
        p: 'An admin fee that everyone has to pay belongs in the advertised price. So does delivery, unless people can collect the car themselves. Then you only have to show what it costs.',
        src: usedVehicles,
      },
      {
        h: 'Tell people about its past',
        p: 'You have to say if a car has been written off by an insurer, or if you know the mileage is wrong.',
        src: usedVehicles,
      },
      {
        h: 'Say if it’s been a hire car',
        p: 'Hire cars, taxis and company cars may have had more wear, so the advert should probably say so. If you know several people drove it, say that too.',
        src: ['Ex-fleet vehicles (ASA)', 'https://www.asa.org.uk/advice-online/motoring-advertising-ex-fleet-vehicles.html'],
      },
      {
        h: 'Never write “sold as seen”',
        p: 'You can’t limit a buyer’s legal rights with it, or with “trade sale”. If you post from a personal profile, make clear that you’re a dealer.',
        src: usedVehicles,
      },
      {
        h: 'A monthly payment needs the full example',
        p: 'Mention a weekly or monthly figure and you need a representative example that’s just as prominent. If you’re not the lender, say clearly that you’re a credit broker.',
        src: ['Car finance advert case study (FCA)', 'https://www.fca.org.uk/publication/documents/transcript-case-study-1-car-finance-video.pdf'],
      },
      {
        h: '“Up to” has to be typical enough',
        p: 'In June 2026 the Advertising Standards Authority (ASA) ruled against an Instagram advert for savings of “up to £17,000”. The dealer couldn’t show that enough of its cars had savings that big, and it wasn’t clear what the saving was measured against.',
        src: ['Ruling on a used car advert, June 2026 (ASA)', 'https://www.asa.org.uk/rulings/motorpoint-ltd-a26-1332053-motorpoint-ltd.html'],
      },
    ],
    example: {
      label: 'Example used car dealer',
      cards: [
        { day: 1, time: '12:00', channel: 'facebook', cp: 'This one has a scuffed front bumper and a chip below the headlight. We’ve photographed both. Ask us for the full list of what we checked.', photo: 'car-dealers-1', alt: 'Scuffs and chipped paint on the front bumper of a blue car' },
        { day: 3, time: '17:30', channel: 'instagram', cp: 'Bring the child seat with you. We’ll help you try it in the car before you decide anything.', photo: 'car-dealers-2', alt: 'The back seat of a car, seen through the open door' },
        { day: 5, time: '09:00', channel: 'facebook', cp: 'You can check a car’s MOT history free on GOV.UK. All you need is the number plate. Please look ours up before you come.', photo: 'car-dealers-3', alt: 'Hands holding a phone in front of a parked car' },
      ],
    },
    faq: [
      ['Should a dealership post every car it gets?', 'No. Your listings do that. Post the ones with a story, and link to the rest.'],
      ['What if someone leaves a bad review?', 'Answer once, calmly, and offer to talk. Buyers read how you reply as well as what was said.'],
      ['Can I mention finance?', 'Only if you’re authorised by the Financial Conduct Authority to arrange it, or you’re an appointed representative of a firm that is. Then keep payments out of short posts unless the full example fits.'],
      ['Can I post a buyer collecting their car?', 'Yes, if they agree. Cover the number plate, and leave their name out unless they’re happy with it.'],
    ],
  },

  {
    slug: 'driving-instructors',
    group: 'Cars and driving',
    one: 'a driving instructor',
    also: ['driving school', 'driving lessons', 'ADI', 'intensive driving course', 'automatic driving lessons'],
    related: ['car-dealers', 'tutors'],
    checked: '22/12/2026',
    name: 'Driving instructors and schools',
    short: 'Fill your diary, explain the new test rules, claim pass rates fairly.',
    title: 'Social media for driving instructors | Kanosena',
    description:
      'Posts for UK driving instructors: when learners look, how full other diaries are, six posts to fill in, and the rules on pass rates, footage and tests.',
    h1Html: '<span class="hl">Social media</span> for driving instructors',
    lede:
      'A photo of someone holding a pass certificate says you’re good. A post about the roundabout everyone hates shows it, and helps the learners who haven’t passed yet.',
    ideasIntro: 'One good lesson can fill a week of posts.',
    ideas: [
      ['One junction', 'The local one that catches people out, on a sketch or from a safe spot on foot.'],
      ['A space in the diary', 'The day, the time, the area and manual or automatic.'],
      ['Nerves', 'What you say to someone whose hands are shaking.'],
      ['Test rules', 'Who books it, how many times it can move and where to.'],
      ['Practice at home', 'What a parent can do on a quiet road, and what to leave to you.'],
      ['A pass', 'With their permission, and what they found hardest.'],
    ],
    yearIntro: 'The rules here are for England, Scotland and Wales. Northern Ireland has its own test and its own register.',
    year: [
      ['January', 'The highest month for people looking for an instructor.'],
      ['Early 2027', 'A new code of practice is due. Every instructor must follow it from the day it starts.'],
      ['March', 'A second rise in searches. Intensive courses for the spring holidays.'],
      ['July', 'Exams are over and there’s time for two lessons a week.'],
      ['September', 'A new school year begins, and more pupils turn 17.'],
      ['31 October', 'The clocks go back. Offer a lesson in the dark.'],
    ],
    yearSrc: [
      ['New driving instructor code of practice (DVSA)', 'https://www.gov.uk/government/publications/driving-instructor-code-of-practice/driving-instructor-code-of-practice-effective-date-to-be-confirmed'],
    ],
    rules: [
      {
        h: 'Explain any pass rate',
        p: 'The code of practice says it shouldn’t be open to misreading. Say what it covers: which months, how many tests, and first attempts or all of them.',
        src: adiCode,
      },
      {
        h: 'Don’t offer to book tests',
        p: 'Since 12 May 2026, only the learner can book, change or cancel their car driving test. A parent can sit with them and help. Take down old posts that promise a quick date.',
        src: ['Driving test booking rules in 2026 (DVSA)', 'https://www.gov.uk/guidance/changes-to-driving-test-booking-rules-in-2026'],
      },
      {
        h: 'Never film inside the car on a test',
        p: 'The examiner will stop the test if you do. Don’t share dashcam film of one without permission from the DVSA and the learner. The new code covers film of lessons too, so ask first.',
        src: ['Filming or recording driving tests (DVSA)', 'https://www.gov.uk/government/publications/filming-or-recording-driving-tests/filming-or-recording-driving-tests'],
        src2: adiCode,
      },
      {
        h: 'Only registered instructors can charge for car lessons',
        p: 'You need a green badge, or a pink one if you’re a trainee. If you’re still training, don’t let a post suggest you’re fully qualified.',
        src: ['Report an illegal driving instructor (GOV.UK)', 'https://www.gov.uk/report-an-illegal-driving-instructor'],
      },
      {
        h: 'Cover the certificate',
        p: 'It has the learner’s details on it. Get a yes in writing before you post them, and from a parent too if they’re under 18.',
      },
    ],
    example: {
      label: 'Example driving school',
      cards: [
        { day: 0, time: '18:00', channel: 'instagram', cp: 'Stalled at the lights? Clutch down, brake on, start it again. Everyone behind you has done it too.', photo: 'driving-instructors-1', alt: 'The dashboard and steering wheel of a right-hand-drive car' },
        { day: 2, time: '17:00', channel: 'facebook', cp: 'I have Wednesdays at 4pm free from next week, in a manual car. I can pick you up from college or home.', photo: 'driving-instructors-2', alt: 'A red and white L plate on dark tarmac' },
        { day: 5, time: '11:00', channel: 'instagram', cp: 'Practising with a parent? Agree the route before you set off, and keep it to half an hour. You’ll both be in a better mood.', photo: 'driving-instructors-3', alt: 'A car key beside a notebook' },
      ],
    },
    faq: [
      ['I’m fully booked. Why post at all?', 'Learners pass and leave, so you always need the next one. One post a week keeps you in mind, and you can say how long the wait is.'],
      ['Should I show my prices?', 'Yes. Give the price, how long the lesson is and any discount for a block, with what happens if they cancel.'],
      ['Which is better, Instagram or Facebook?', 'Try both. Write to the learner on Instagram, and to the parent who may be paying on Facebook. Ask new pupils where they saw you.'],
    ],
  },

  {
    slug: 'aesthetic-clinics',
    group: 'Health, care and pets',
    one: 'an aesthetic clinic',
    also: ['aesthetics clinic', 'skin clinic', 'laser clinic', 'dermal filler', 'chemical peel', 'microneedling', 'cosmetic clinic'],
    related: ['hair-and-beauty-salons', 'dental-practices'],
    checked: '22/12/2026',
    name: 'Aesthetic and skin clinics',
    short: 'Honest results, no pressure, and what you can’t advertise.',
    title: 'Social media for aesthetics and skin clinics | Kanosena',
    description:
      'What an aesthetic clinic can safely post in the UK: consultations, qualifications, real results and a 2027 plan, with the advertising and licence rules.',
    h1Html: '<span class="hl">Social media</span> for aesthetic clinics',
    lede:
      'Few people check who’s treating them. Tell them how to, let them check you, and you’ll look better than the clinic with the countdown clock.',
    ideasIntro: 'Your reader is nervous, and right to be careful.',
    ideas: [
      ['How to check a practitioner', 'The questions to ask any clinic, including yours.'],
      ['What happens at a consultation', 'How long it takes, what you’ll ask and that they can go home and think.'],
      ['When you say no', 'The reasons you’d turn someone away or ask them to wait.'],
      ['Aftercare', 'What’s normal on day one, day three and day seven, and when to ring you.'],
      ['Who’s in the room', 'Their registration, their training and how to look them up.'],
      ['Everyday skin', 'Sun cream, sleep and cleansers. Things that cost very little.'],
    ],
    yearIntro: 'Licensing differs by nation. Scotland’s starts in 2027, England’s has been announced but isn’t in force, and Wales licenses some treatments already.',
    year: [
      ['January', 'New plans. Talk about consultations, not “new year, new you”.'],
      ['March', 'The highest month for “aesthetic clinic near me” and “skin clinic near me”.'],
      ['May', 'Sun protection, and which treatments don’t mix with a holiday.'],
      ['September', 'From the 6th, many skin treatments in Scotland need a council licence, so apply before then. Some clinics registered with Healthcare Improvement Scotland are exempt. Botox and fillers come under a separate Scottish law.'],
      ['October', 'Darker months suit some peels and laser treatments. Explain why.'],
      ['December', 'The quietest month for searches. No party-season rush.'],
    ],
    yearSrc: [
      ['Special procedures licensing (Welsh Government)', 'https://www.gov.wales/new-licensing-rules-special-procedures'],
      ['Licensing of Non-surgical Procedures Order 2026 (Scotland)', 'https://www.legislation.gov.uk/ssi/2026/87/made/data.html'],
      ['Licensing in England: consultation response (DHSC)', 'https://www.gov.uk/government/consultations/licensing-of-non-surgical-cosmetic-procedures/outcome/the-licensing-of-non-surgical-cosmetic-procedures-in-england-consultation-response'],
      ['High-risk cosmetic procedures in England: consultation, October 2026 (DHSC)', 'https://www.gov.uk/government/consultations/restrictions-on-the-performance-of-high-risk-cosmetic-and-wellbeing-procedures-in-england'],
      ['Non-surgical procedures Act 2026: explanatory notes (Scotland)', 'https://www.legislation.gov.uk/asp/2026/13/notes'],
    ],
    rules: [
      {
        h: 'Leave Botox out of every post',
        p: 'It’s prescription-only, so it can’t be advertised to the public. That covers nicknames, hashtags, syringe pictures and before-and-after photos too. Don’t write “anti-wrinkle injections” to get round it, even if you do fillers as well. Offer a consultation about lines and wrinkles instead.',
        src: ['Botulinum toxin products (ASA)', 'https://www.asa.org.uk/advice-online/beauty-and-cosmetics-botulinum-toxin-products.html'],
      },
      {
        h: 'Don’t aim at under-18s',
        p: 'Adverts for cosmetic treatments can’t be directed at anyone under 18, by where they appear or what’s around them. Think about who follows you, and skip school-prom posts.',
        src: ['Targeting rule for cosmetic interventions (ASA)', 'https://www.asa.org.uk/news/new-targeting-rules-for-cosmetic-interventions-advertising-come-into-force-today.html'],
      },
      {
        h: 'Prove every before and after',
        p: 'Keep signed, dated proof that the photos are real, and evidence that the result is what people can expect. No filters or retouching that makes the treatment look better than it is.',
        src: cosmeticGuidance,
      },
      {
        h: 'No countdowns',
        p: 'An offer mustn’t rush someone into a treatment. The guidance rules out countdown clocks and “hurry”. Give people time to think, and keep the price the same while they do.',
        src: cosmeticGuidance,
      },
      {
        h: 'Don’t make it sound trivial',
        p: 'A treatment isn’t a lunch-break treat, so don’t call it “safe” or “easy”. We’d also say what can go wrong and who it doesn’t suit.',
        src: cosmeticGuidance,
      },
    ],
    example: {
      label: 'Example skin clinic',
      cards: [
        { day: 1, time: '12:00', channel: 'instagram', cp: 'Before you book with anyone, ask who’ll treat you, what they’re registered as and what happens if something goes wrong. Ask us too.', photo: 'aesthetic-clinics-1', alt: 'A tidy treatment room with a couch and a desk' },
        { day: 3, time: '18:30', channel: 'instagram', cp: 'A consultation here takes forty minutes and you don’t have to decide on the day. Some people don’t go ahead, and that’s fine.', photo: 'aesthetic-clinics-2', alt: 'Two round chairs and a small table by a big window' },
        { day: 5, time: '10:00', channel: 'facebook', cp: 'One of the simplest things you can do for your skin is wear sun cream. Factor 30 or more, and put it on again after a couple of hours outside.', photo: 'aesthetic-clinics-3', alt: 'Plain white tubes and bottles beside folded towels' },
      ],
    },
    faq: [
      ['Can an aesthetics clinic post before-and-after photos?', 'For a treatment that isn’t prescription-only, yes, with written permission and proof. Same light, same angle, no make-up, and say how long after it was taken.'],
      ['Can I post about fillers?', 'Yes, if you’re honest about risks and don’t rush people. Make sure nobody could read the post as being about a prescription-only treatment.'],
      ['Can I use an influencer?', 'The same rules apply to what they post for you. It must be labelled as an advert, and they can’t mention a prescription-only treatment.'],
    ],
  },

  {
    slug: 'audiologists',
    group: 'Health, care and pets',
    one: 'an audiologist',
    also: ['audiologist', 'hearing aids', 'hearing test', 'hearing centre', 'hearing aid dispenser', 'ear wax removal'],
    related: ['opticians', 'care-homes'],
    checked: '22/12/2026',
    name: 'Audiologists and hearing centres',
    short: 'Help families spot the signs, without overselling.',
    title: 'Social media for audiologists and hearing centres | Kanosena',
    description:
      'Many people wait years before getting hearing aids. Posts a UK hearing centre can use to help sooner, a plan for 2027, and what the rules let you say.',
    h1Html: '<span class="hl">Social media</span> for audiologists',
    lede:
      'The person who sees your post may not be the one who can’t hear. Write for the daughter who’s tired of repeating herself, and the husband who says he’s fine.',
    ideasIntro: 'Small, familiar moments work better than equipment.',
    ideas: [
      ['The signs', 'The television, the restaurant, the phone passed to someone else. If hearing goes suddenly, say to call a GP or 111 that day. In Northern Ireland it’s the GP out-of-hours number instead of 111.'],
      ['What the test is like', 'The booth, the beeps and how long it takes. It doesn’t hurt.'],
      ['NHS or private', 'What each one offers near you, told fairly.'],
      ['Looking after them', 'Changing a filter, drying them out, what to do if one goes quiet.'],
      ['For the family', 'Face them, slow down, turn the tap off first.'],
      ['The first week', 'Why cutlery sounds loud, and why it settles.'],
    ],
    year: [
      ['January', 'A high month for “hearing test” searches, after a noisy Christmas table.'],
      ['3 March', 'World Hearing Day.'],
      ['May', 'Deaf Awareness Week. Share something from a deaf-led charity.'],
      ['July', 'Weddings, holidays and how to keep hearing aids dry.'],
      ['October', 'Longer evenings with the television on.'],
      ['December', 'Batteries, spare parts and holiday hours. Searches are lowest.'],
    ],
    yearSrc: [
      ['Hearing loss, and when to get urgent help (NHS)', 'https://www.nhs.uk/conditions/hearing-loss/'],
    ],
    rules: [
      {
        h: 'Only a registered dispenser can test for a sale',
        p: 'Where hearing aids are sold privately, only someone registered with the Health and Care Professions Council (HCPC), or an approved trainee, can test hearing or prescribe one. For anyone else it’s a criminal offence.',
        src: ['Protected function: hearing aid dispensers (HCPC)', 'https://www.hcpc-uk.org/about-us/who-we-regulate/the-professions/protected-function/'],
      },
      {
        h: 'Take care with “independent”',
        p: 'The Advertising Standards Authority (ASA) says you shouldn’t claim to give independent advice on hearing aids unless you can show you have no links to makers or sellers.',
        src: hearingAdvice,
      },
      {
        h: 'Don’t promise more than it can do',
        p: 'You need evidence for what you say a hearing aid does. It makes sounds louder and clearer, but it doesn’t bring hearing back. Don’t let people confuse a cheap amplifier with a hearing aid.',
        src: hearingAdvice,
      },
      {
        h: 'Only say “low cost” if it’s so',
        p: 'The ASA ruled in 2021 against a “special” hearing aid for pensioners. It wasn’t made for them, and at over £1,000 it wasn’t the cheapest the company sold.',
        src: ['Ruling on a hearing aid advert, November 2021 (ASA)', 'https://www.asa.org.uk/rulings/hidden-hearing-ltd-a21-1113679-hidden-hearing-ltd.html'],
      },
      {
        h: 'Keep patients’ details private',
        p: 'The HCPC’s standards cover what you post. Be accurate, protect people’s privacy and don’t reply to a review in a way that confirms someone is your patient.',
        src: ['Standards of conduct, performance and ethics 2024 (HCPC)', 'https://www.hcpc-uk.org/globalassets/resources/standards/standards-of-conduct-performance-and-ethics-2024.pdf'],
      },
    ],
    example: {
      label: 'Example hearing centre',
      cards: [
        { day: 0, time: '10:30', channel: 'facebook', cp: 'Is the television louder than it used to be? If someone in your house keeps asking for the remote, it might be time for a hearing test.', photo: 'audiologists-1', alt: 'A television remote on a grey sofa' },
        { day: 2, time: '14:00', channel: 'facebook', cp: 'In a hearing test you sit in a quiet room and press a button when you hear a sound. That’s most of it. Bring someone with you if you like.', photo: 'audiologists-2', alt: 'Pink headphones on a stack of books' },
        { day: 4, time: '11:00', channel: 'facebook', cp: 'Talking to someone with hearing loss? Get their attention first, face them and don’t shout. It helps more than you’d think.', photo: 'audiologists-3', alt: 'Two white mugs side by side in the sun' },
      ],
    },
    faq: [
      ['Should a hearing centre use Instagram?', 'Start with Facebook, where families are likely to see it. Add Instagram if you have time to answer messages there too.'],
      ['Should we mention the NHS?', 'Yes. Saying plainly what the NHS offers makes the rest of what you say easier to believe.'],
      ['How do we make posts easy to follow?', 'Put captions on every video, write short sentences and give an email address as well as a phone number.'],
    ],
  },

  {
    slug: 'pharmacies',
    group: 'Health, care and pets',
    one: 'a pharmacy',
    also: ['pharmacy', 'chemist', 'community pharmacy', 'travel clinic', 'flu jab', 'Pharmacy First'],
    related: ['opticians', 'dental-practices'],
    checked: '22/12/2026',
    name: 'Pharmacies',
    short: 'What you can treat, when to come in and which words to avoid.',
    title: 'Social media for pharmacies: what to post | Kanosena',
    description:
      'Many people don’t know what a pharmacist can treat. A year of posts for UK community pharmacies, with fill-in wording and the rules on medicines.',
    h1Html: '<span class="hl">Social media</span> for pharmacies',
    lede:
      'You can save someone a wait at the surgery, if they know to ask. Name one problem you can help with today, and say that there’s a private room.',
    ideasIntro: 'Practical, local and quick to read in a queue.',
    ideas: [
      ['Come to us for…', 'One condition in each post, and who it’s for.'],
      ['The private room', 'A photo of it. Some people don’t know they can ask.'],
      ['Ordering in time', 'How many days you need, and what bank holidays do to it.'],
      ['Old medicines', 'Bring them back. What you can take and what to do with the box.'],
      ['Who’s behind the counter', 'What the pharmacist does, and what the rest of the team can help with.'],
      ['When it’s not for us', 'The signs that need a GP, 111 (in Northern Ireland, the GP out-of-hours number) or 999.'],
    ],
    yearIntro: 'Written for England, where Pharmacy First covers seven conditions, and more at pharmacies with a prescriber. Each has age limits. Scotland, Wales and Northern Ireland run their own services, so change the details.',
    year: [
      ['January', 'The highest month for “travel vaccinations” searches. Coughs and colds too.'],
      ['March', 'Order early for Easter. Good Friday is the 26th.'],
      ['April and May', 'Hay fever, and ordering early for the two May bank holidays.'],
      ['June to August', 'Insect bites, sunburn and travel. Say when a bite needs looking at.'],
      ['September', 'Flu vaccines start for some groups. Check this year’s dates before you post.'],
      ['October', 'Usually when most adults can have their flu vaccine, and most years the peak for searches.'],
      ['December', 'Who’s open over the holidays, and the last day to order.'],
    ],
    yearSrc: [
      ['Pharmacy First (NHS)', 'https://www.nhs.uk/PharmacyFirst'],
      ['Flu vaccination programme 2026/27 (NHS England)', 'https://www.england.nhs.uk/long-read/flu-vaccination-programme-2026-27/'],
    ],
    rules: [
      {
        h: 'Never name a prescription-only medicine',
        p: 'The pharmacy and medicines regulators say there should be no mention of them on social media or in sponsored links. Talk about the condition and the consultation instead.',
        src: ['Advertising a pharmacy service (GPhC and MHRA)', 'https://assets.pharmacyregulation.org/files/2025-03/GPhC-MHRA-webinar.pdf?VersionId=3PZsgdcaY0PWC5GJyWtyPwcsTT6cWJIj'],
      },
      {
        h: 'Weight-loss jabs can’t be hinted at either',
        p: 'Leaving out the brand isn’t enough. Phrases such as “weight-loss injection” and “GLP-1”, and pictures of a pen, count as advertising the medicine.',
        src: ['Weight control and prescription-only medicines (ASA)', 'https://www.asa.org.uk/advice-online/weight-control-prescription-only-medicines.html'],
      },
      {
        h: 'Mind where the link goes',
        p: 'A post that names no medicine can still break the rules if it links to a page promoting a prescription-only one. Check the page and its address before you share it.',
        src: ['Prescription-only medicines (ASA)', 'https://www.asa.org.uk/advice-online/healthcare-prescription-only-medicine.html'],
      },
      {
        h: 'Keep health questions out of the comments',
        p: 'If someone asks about their own medicine, thank them and ask them to ring or come in. Hide anything that gives away their health.',
      },
    ],
    example: {
      label: 'Example village pharmacy',
      cards: [
        { day: 0, time: '09:00', channel: 'facebook', cp: 'Sore throat? You can ask the pharmacist. You don’t need an appointment, and if you need a doctor we’ll tell you.', photo: 'pharmacies-1', alt: 'Shelves of white medicine tubs with orange lids' },
        { day: 2, time: '13:00', channel: 'facebook', cp: 'This is our private room. If you’d rather not talk at the counter, just say “can we go somewhere quiet?”', photo: 'pharmacies-2', alt: 'A small consulting room with a desk and two chairs' },
        { day: 4, time: '10:00', channel: 'instagram', cp: 'Got a drawer full of old tablets? Bring them in and we’ll get rid of them safely. No needles, please. Ask us about those.', photo: 'pharmacies-3', alt: 'A plain brown paper bag on a marble counter' },
      ],
    },
    faq: [
      ['Can a pharmacy advertise flu jabs?', 'You can tell people about the service, who can have it and how to book. Don’t name a vaccine brand. For NHS jabs, the official campaign posters are the safest thing to share.'],
      ['Can we post about medicines you can buy without a prescription?', 'Yes, but don’t say your pharmacist recommends it. That isn’t allowed. Give its name, what it’s for and its active ingredient, and add “Always read the label”.'],
      ['Who should run the page?', 'Anyone who’s good at it, but have a pharmacist read each health post before it goes out.'],
    ],
  },

  {
    slug: 'solar-and-heat-pump-installers',
    group: 'Home and property',
    one: 'a solar or heat pump installer',
    also: ['solar panels', 'solar installer', 'heat pump installer', 'battery storage', 'EV charger installer', 'renewable energy'],
    related: ['tradespeople', 'builders'],
    checked: '22/12/2026',
    name: 'Solar and heat pump installers',
    short: 'Real numbers, fair grant wording and jobs people can see.',
    title: 'Social media for solar and heat pump installers | Kanosena',
    description:
      'Homeowners want installers they can trust. Posts for UK solar and heat pump firms, what changes in March 2027, and the rules on savings and grants.',
    h1Html: '<span class="hl">Social media</span> for solar and heat pump installers',
    lede:
      'It’s a big cheque for something most people don’t fully understand. Show real jobs with real figures, including the ones where you said it wouldn’t work.',
    ideasIntro: 'For a homeowner who’s had three leaflets through the door this month.',
    ideas: [
      ['A job, with its figures', 'The roof, the size, what it made in a year. Ask the owner first.'],
      ['A house that didn’t suit', 'Shade, a small roof, old pipes. What you told them.'],
      ['What the day looks like', 'Scaffolding, noise, how long the power is off.'],
      ['The noise question', 'Stand next to the unit and let people listen.'],
      ['The paperwork', 'Who applies for the grant, and what you hand over at the end.'],
      ['A year on', 'Go back and ask what they’d do differently.'],
    ],
    year: [
      ['January and February', 'People compare quotes. Explain what’s in one.'],
      ['March', 'The highest month for solar searches.'],
      ['31 March', 'The last day of 0% VAT on home energy-saving installations, as the law stands. It’s 5% from 1 April. It’s also the last day to apply for the extra £1,500 heat pump grant in England and Wales, for homes on oil or LPG with no mains gas.'],
      ['June', 'Long days. Show what a real system made this week.'],
      ['September', 'Heating is on people’s minds again.'],
      ['November', 'What panels do in winter, told honestly.'],
    ],
    yearSrc: [
      ['VAT on solar panels and other energy-saving materials (House of Commons Library)', 'https://commonslibrary.parliament.uk/research-briefings/cbp-8602/'],
      ['VAT on energy-saving materials, notice 708/6 (HMRC)', 'https://www.gov.uk/guidance/vat-on-energy-saving-materials-and-heating-equipment-notice-7086'],
      ['Boiler Upgrade Scheme: what you can get (GOV.UK)', 'https://www.gov.uk/apply-boiler-upgrade-scheme/what-you-can-get'],
    ],
    rules: [
      {
        h: 'Say who can get the grant, in the advert',
        p: 'The Advertising Standards Authority (ASA) ruled against a heat pump advert that said “£7,500 grant available” and left out that people have to qualify. A line at the bottom of its website didn’t fix it. The scheme covers England and Wales.',
        src: ['Ruling on a heat pump advert, August 2025 (ASA)', 'https://www.asa.org.uk/rulings/aira-home-uk-ltd-a25-1281128-aira-home-uk-ltd.html'],
      },
      {
        h: 'Back up every saving',
        p: 'A claim about lower bills needs up-to-date evidence from a credible source. Say what you’re comparing with, and what kind of home it’s for.',
        src: greenHeating,
      },
      {
        h: 'Don’t hide the real price',
        p: 'A headline price should include the work most customers will need. Don’t take a grant off it unless most of them will get one. If you do, say so right next to the price, with the amount and that not everyone qualifies.',
        src: greenHeating,
      },
      {
        h: 'Use the MCS mark only if you’re licensed',
        p: 'It’s for certified installers, under its own brand rules. We’d also say so if a partner holds the certificate, so nobody thinks it’s yours.',
        src: ['MCS certification mark (MCS)', 'https://mcscertified.com/?p=2905'],
      },
      {
        h: 'Don’t use a deadline to scare people',
        p: 'It’s fair to say when a tax rate or a grant is due to change. It isn’t fair to suggest they’ll miss out unless they sign tonight.',
      },
    ],
    example: {
      label: 'Example renewables installer',
      cards: [
        { day: 1, time: '18:00', channel: 'facebook', cp: 'We said no to this roof. There’s a big sycamore to the south, and the panels would’ve been in shade by lunchtime.', photo: 'solar-and-heat-pump-installers-1', alt: 'A tiled roof in the shade of tall trees' },
        { day: 3, time: '12:00', channel: 'instagram', cp: 'How loud is a heat pump? We stood next to this one and held a normal conversation. Come and hear it for yourself.', photo: 'solar-and-heat-pump-installers-2', alt: 'A dark grey heat pump against a white wall' },
        { day: 5, time: '10:30', channel: 'facebook', cp: 'Got a quote and can’t make sense of it? Check that it lists the panels, the inverter, the scaffolding and who’s registering it all.', photo: 'solar-and-heat-pump-installers-3', alt: 'A blank sheet of paper with a pen on it' },
      ],
    },
    faq: [
      ['Can I quote what a customer saved?', 'Only with their permission and the bills to prove it. Say how big the home is, what they had before and that other homes will differ.'],
      ['What if people argue in the comments?', 'They will. Answer the ones that ask a real question, with a figure and a source, and leave the rest.'],
      ['Is it worth filming a job?', 'Yes. Half a minute of the inside of the loft tells people more than a drone shot. Ask the owner, and don’t show the address.'],
    ],
  },

  {
    slug: 'it-support',
    group: 'Professional services and industry',
    one: 'an IT support company',
    also: ['IT support', 'managed service provider', 'computer repair', 'cyber security', 'IT consultant', 'tech company'],
    related: ['accountants', 'recruiters'],
    checked: '22/12/2026',
    name: 'IT support and cyber security firms',
    short: 'Plain warnings, quick fixes and badges used properly.',
    title: 'Social media for IT companies and MSPs | Kanosena',
    description:
      'Small firms go to an outside IT company for security advice more than anywhere else. Jargon-free posts, dates for 2027 and the rules on using badges.',
    h1Html: '<span class="hl">Social media</span> for IT support firms',
    lede:
      'Nobody follows a company to read about servers. They’ll read about the fake invoice that fooled a business like theirs, and what to do on Monday.',
    ideasIntro: 'If a friend outside IT wouldn’t follow it, write it again.',
    ideas: [
      ['A scam, taken apart', 'A real fake email with the giveaways circled. Remove anyone’s details.'],
      ['Two-minute fix', 'The printer, the sound on a video call, the full mailbox.'],
      ['When someone leaves', 'The logins to close, and in what order.'],
      ['Would your backup work?', 'How to test one, and how often.'],
      ['Who picks up', 'First names only, if they agree, and the oddest thing they’ve fixed.'],
      ['Before you buy', 'What to ask about a laptop, a contract or a new phone system.'],
    ],
    year: [
      ['January', 'The highest month for “IT support” searches. Contracts and budgets.'],
      ['April', 'New starters: laptops and logins at the start of the tax year.'],
      ['July and August', 'Holiday cover. Fake “it’s the boss” emails.'],
      ['September', 'The second busy month for searches.'],
      ['12 October', 'Extra security updates for Windows 10 at home are due to end. Anyone who hasn’t signed up for them is unprotected now, so post about it early.'],
      ['December', 'How to reach you over the holidays, and what to switch off.'],
    ],
    yearSrc: [
      ['Windows 10 support dates (Which?)', 'https://www.which.co.uk/news/article/windows-10-is-losing-security-support-in-october-2027-aZV723o24RP9'],
    ],
    rules: [
      {
        h: 'Take the badge down when it runs out',
        p: 'You can use the Cyber Essentials mark only while your certificate is valid, and it lasts 12 months. Check old posts, your cover picture and your email footer.',
        src: cyberEssentials,
      },
      {
        h: 'Certified doesn’t mean unbreakable',
        p: 'The scheme’s own terms say a certificate doesn’t mean you’re free of weaknesses. Don’t write “fully secure” or “hack-proof” about yourself or a client.',
        src: cyberEssentials,
      },
      {
        h: 'Only show partner logos you’ve earned',
        p: 'Claiming a membership or approval you don’t have can break the law. Check the level too. Last year’s “gold partner” may not be this year’s.',
        src: logos,
      },
      {
        h: 'Reviews need proof behind them',
        p: 'If a client says you cut their downtime in half, you need the figures to show it. Ask before you name them, because it also tells criminals who looks after their systems.',
        src: testimonials,
      },
      {
        h: 'Don’t post about a client’s bad day',
        p: 'Even without a name, people may work it out. Use a published case instead, or wait until they’ve agreed to every word.',
      },
    ],
    example: {
      label: 'Example IT support firm',
      cards: [
        { day: 0, time: '08:30', channel: 'facebook', cp: 'If a supplier emails to say their bank details have changed, ring them. Use the number you already have, not the one in the email.', photo: 'it-support-1', alt: 'A black desk phone in an office' },
        { day: 2, time: '12:30', channel: 'facebook', cp: 'When did you last open a file from your backup? Pick one today and restore a copy to a new folder. If you can’t, it’s better to find out now.', photo: 'it-support-2', alt: 'A small blue hard drive plugged into a laptop' },
        { day: 4, time: '15:00', channel: 'instagram', cp: 'Someone leaving this week? On their last day: email, shared passwords, the keys, the alarm code and the company phone. Write the list once and keep it.', photo: 'it-support-3', alt: 'A bunch of keys beside a laptop' },
      ],
    },
    faq: [
      ['Do business owners really use Facebook?', 'Plenty do, in the evening and in local groups. Write as you’d talk to them at a networking breakfast.'],
      ['Isn’t it bad to post about scams?', 'Not if you show people what to look for. Skip the scary pictures of hooded figures and give one thing to do.'],
      ['How technical should an IT company or MSP be?', 'One idea and no abbreviations. If you must use one, explain it in the same sentence.'],
    ],
  },
  {
    slug: 'letting-agents',
    group: 'Home and property',
    one: 'a letting agent',
    also: ['letting agent', 'lettings', 'property management', 'landlord services', 'student lettings', 'block management'],
    related: ['estate-agents', 'tradespeople'],
    checked: '22/12/2026',
    name: 'Letting agents',
    short: 'What landlords must do in 2027, and fair adverts for tenants.',
    title: 'Social media for letting agents: what to post | Kanosena',
    description:
      'Landlords in England face new deadlines through 2027. A year of posts for UK letting agents, with the dates by region and the rules on rent and fees.',
    h1Html: '<span class="hl">Social media</span> for letting agents',
    lede:
      'You have two audiences and they read each other’s posts. Be useful to the landlord with a deadline, and fair to the tenant who’s been to six viewings.',
    ideasIntro: 'Some for landlords, some for tenants, all fine for both to see.',
    ideas: [
      ['The next deadline', 'One date, who it applies to and what to have ready.'],
      ['A home to let', 'The rent, the deposit, the date it’s free and what isn’t perfect.'],
      ['What a repair took', 'Reported Monday, fixed Thursday. Say what held it up.'],
      ['How viewings work', 'How many people you show round, and how you choose.'],
      ['A street guide', 'The bus, the bins, where to park. Not who lives there.'],
      ['Moving out well', 'What gets cleaned, what counts as wear and when the deposit comes back.'],
    ],
    yearIntro: 'The registration dates are for England, and go by where the property is. Scotland, Wales and Northern Ireland have their own registers and rules.',
    year: [
      ['14 March', 'Last day to register let properties in the West Midlands, open now. The East of England follows on 14 April.'],
      ['14 May and 14 June', 'The East Midlands, then the South East.'],
      ['14 July and 14 August', 'Yorkshire and the Humber, then the North West.'],
      ['September', 'The highest month for “letting agents” searches. The North East’s date is the 14th.'],
      ['14 October', 'London.'],
      ['14 November', 'The South West, the last region.'],
    ],
    yearSrc: [
      ['Register your rental property: dates by region (Housing Hub, GOV.UK)', 'https://housinghub.campaign.gov.uk/renting-is-changing/get-ready-to-register/'],
    ],
    rules: [
      {
        h: 'Give one rent, and don’t take more',
        p: 'In England you must publish an asking rent, and you can’t ask for, encourage or accept an offer above it. So no “offers over” and no “best and final”.',
        src: rentersGuide,
      },
      {
        h: 'Never write “no DSS” or “no children”',
        p: 'In England, Wales and Scotland you can’t turn people away, or put them off, because they get benefits or have children. There are a few narrow exceptions, such as overcrowding. You can still check that they can afford the rent. In Wales and Scotland it’s a criminal offence.',
        src: rentersGuide,
      },
      {
        h: 'Show your fees with VAT in them',
        p: 'Landlord fees in an advert should include VAT. A £200 fee plus VAT is a £240 fee.',
        src: ['Property fees and VAT (ASA)', 'https://www.asa.org.uk/advice-online/property-fees-and-vat.html'],
      },
      {
        h: 'Link to your fee list',
        p: 'In England and Wales your fees must be on your website. In England, if you advertise on someone else’s site, Facebook included, put them there too or link to them. Name your redress scheme and client money protection scheme with the list.',
        src: ['Duty to publicise fees, Consumer Rights Act 2015, section 83', 'https://www.legislation.gov.uk/ukpga/2015/15/section/83?view=plain'],
      },
      {
        h: 'Give the EPC rating',
        p: 'If the home needs an energy performance certificate, every advert to let it must show the rating, posts included. Copy it from the certificate. The guide is for England and Wales, but Scotland and Northern Ireland have the same duty.',
        src: ['Energy performance certificates guide (GOV.UK)', 'https://www.gov.uk/government/publications/energy-performance-certificates-for-the-construction-sale-and-let-of-dwellings/a-guide-to-energy-performance-certificates-for-the-marketing-sale-and-let-of-dwellings'],
      },
    ],
    example: {
      label: 'Example letting agency',
      cards: [
        { day: 0, time: '09:00', channel: 'facebook', cp: 'To let: two-bedroom terrace on Alder Road, £950 a month, deposit £1,095, EPC rating C, council tax band B. Bus stop at the end of the street. The second bedroom is small, so measure your bed. Our fees are on our website: link below.', photo: 'letting-agents-1', alt: 'A row of old brick cottages with white doors' },
        { day: 2, time: '12:00', channel: 'facebook', cp: 'Landlords: do you know when each of your gas and electrical checks runs out? Put the dates in your phone today. It takes ten minutes.', photo: 'letting-agents-2', alt: 'A pen pointing at a date ringed in red on a desk calendar' },
        { day: 4, time: '16:30', channel: 'instagram', cp: 'Moving out? Take a photo of every room once it’s clean, and one of each meter. It makes getting your deposit back much simpler.', photo: 'letting-agents-3', alt: 'A clean, empty kitchen with grey units' },
      ],
    },
    faq: [
      ['Should a letting agent post every property?', 'Post the ones people will want to talk about, and link to the rest. Take a post down, or say “let”, as soon as the home has gone.'],
      ['Can we post a video tour of a home someone lives in?', 'Only if the tenant agrees. Agree a time, let them move anything private and show them the video first.'],
      ['How do we answer angry comments?', 'Once, politely, with a phone number. Never mention that person’s address, arrears or repair in public.'],
    ],
  },

  {
    slug: 'visitor-attractions',
    group: 'Leisure and events',
    one: 'a visitor attraction',
    also: ['museum', 'farm park', 'zoo', 'historic house', 'castle', 'heritage railway', 'theme park', 'garden', 'days out'],
    related: ['charities', 'travel-agents'],
    checked: '22/12/2026',
    name: 'Museums and visitor attractions',
    short: 'Fill the school holidays, and show the day as it really is.',
    title: 'Social media for museums and attractions | Kanosena',
    description:
      'When families in the UK look for days out, what to post for a museum, farm park or historic house in 2027, and the rules on prices and AI pictures.',
    h1Html: '<span class="hl">Social media</span> for museums and attractions',
    lede:
      'Someone is sitting at breakfast in the rain with two bored children. Tell them you’re open, what it costs for four and whether there’s somewhere to eat a sandwich.',
    ideasIntro: 'The practical ones get used. The lovely ones get shared.',
    ideas: [
      ['Is it on today?', 'Weather, parking and what’s closed. Post it before 9am.'],
      ['The whole cost', 'Four people, parking and a cup of tea. No surprises at the till.'],
      ['One object, one story', 'Who used it, and how it came to you.'],
      ['Before you open', 'Winding the clocks, feeding the goats, lighting the boiler.'],
      ['Step-free and quiet', 'The route, the lift, the calm hour and where to sit down.'],
      ['Rainy day plan', 'What’s indoors, and how long it’ll keep a six-year-old busy.'],
    ],
    yearIntro: 'School holidays differ between councils and nations. Check yours before you plan.',
    year: [
      ['February', 'Half term, and new-season opening dates.'],
      ['12 to 21 March', 'English Tourism Week.'],
      ['26 to 29 March', 'Easter weekend. It’s early, so be ready.'],
      ['May', 'Bank holidays on the 3rd and 31st. Half term starts on the 31st in many areas.'],
      ['July and August', 'The busiest months of the year for “days out” searches.'],
      ['10 to 19 September', 'Heritage Open Days in England.'],
      ['October to December', 'Half term, then Christmas events. Show only what you’ll really have.'],
    ],
    yearSrc: [
      ['English Tourism Week 2027 (VisitBritain)', 'https://www.visitbritain.org/working-us/english-tourism-week'],
      ['Heritage Open Days key dates', 'https://www.heritageopendays.org.uk/get-involved/get-started.html'],
    ],
    rules: [
      {
        h: 'Put the booking fee in the price',
        p: 'If most people have to pay it, it belongs in the price you advertise. If it can’t be worked out in advance, say how it’s calculated.',
        src: ['Ticket pricing (ASA)', 'https://www.asa.org.uk/advice-online/ticket-pricing-1.html'],
      },
      {
        h: 'Don’t let AI draw your event',
        p: 'A picture is a claim. If it shows a snowy village and you have six sheds, it misleads people, and a small “made with AI” note is unlikely to rescue it. Use last year’s photos, if this year will look the same.',
        src: ['Use of generative AI in adverts (ASA)', 'https://www.asa.org.uk/advice-online/use-of-generative-artificial-intelligence-ai.html'],
      },
      {
        h: 'Say what’s shut',
        p: 'If the ride, the wing or the café that people come for is closed, say so before they buy. Leaving out something that matters to their choice can break the law.',
        src: ['Unfair commercial practices (CMA)', 'https://www.gov.uk/government/publications/what-businesses-need-to-know-about-unfair-commercial-practices/what-businesses-need-to-know-about-unfair-commercial-practices'],
      },
      {
        h: 'Get a parent’s yes for photos of children',
        p: 'For under-16s the NSPCC says to ask a parent or carer, and the child too. Leave out names. Wide shots from behind are safer, but still ask.',
        src: childPhotos,
      },
    ],
    example: {
      label: 'Example small museum',
      cards: [
        { day: 1, time: '10:00', channel: 'instagram', cp: 'This toolbox went down the mine every day for thirty-one years. The dent in the lid is from the day its owner sat on it.', photo: 'visitor-attractions-1', alt: 'A battered green metal toolbox with a sagging lid' },
        { day: 4, time: '17:00', channel: 'facebook', cp: 'Coming this weekend? We’re open 10 to 4, parking is free and you can bring your own sandwiches. There’s one step at the door, so ask us for the ramp.', photo: 'visitor-attractions-2', alt: 'A red brick building with arched stone doorways' },
        { day: 6, time: '08:30', channel: 'facebook', cp: 'It’s raining and we’re indoors. The model railway runs on the hour, and most families stay about two hours.', photo: 'visitor-attractions-3', alt: 'A model railway station with tiny passengers' },
      ],
    },
    faq: [
      ['Which platform matters most?', 'Facebook first, for families and local groups, then Instagram for the pictures. That’s also where most attractions already are.'],
      ['How far ahead should we post about the holidays?', 'Three to four weeks for anything people book, then again the night before. Some will decide on the day.'],
      ['Can we share visitors’ photos?', 'Ask first, every time, even if they tagged you. Say where you’ll use it.'],
    ],
  },

  {
    slug: 'osteopaths-and-chiropractors',
    group: 'Health, care and pets',
    one: 'an osteopath or chiropractor',
    also: ['osteopath', 'chiropractor', 'back pain clinic', 'sports injury', 'sports massage'],
    related: ['gyms-and-studios', 'therapists-and-counsellors'],
    checked: '22/12/2026',
    name: 'Osteopaths and chiropractors',
    short: 'Explain what you do, and stick to what you can prove.',
    title: 'Social media for osteopaths and chiropractors | Kanosena',
    description:
      'Fewer than half of UK adults feel sure about osteopaths. Posts that explain what happens, a 2027 plan, and which conditions the rules let you mention.',
    h1Html: '<span class="hl">Social media</span> for osteopaths and chiropractors',
    lede:
      'Your patients trust you. Everyone else isn’t sure what you do. Explain the first visit in ordinary words, and leave the dramatic cracking videos to other people.',
    ideasIntro: 'Calm, clear and checked against the evidence.',
    ideas: [
      ['The first visit', 'What you’ll ask, what they’ll wear and whether it hurts.'],
      ['Check my registration', 'Your number, and how to look it up.'],
      ['When to see someone else', 'The signs that need a GP or A&E, not you.'],
      ['A better way to lift it', 'A suitcase, a toddler, a bag of compost.'],
      ['At your desk', 'One change that costs nothing.'],
      ['How many visits?', 'An honest answer, and when you’d stop.'],
    ],
    year: [
      ['January', 'New exercise plans. Talk about building up slowly.'],
      ['March and April', 'Gardens, spades and heavy bags.'],
      ['August', 'Long drives, suitcases and strange beds.'],
      ['September', 'Back to desks, and to team sports.'],
      ['16 October', 'World Spine Day.'],
      ['December', 'Opening hours. It’s the quietest month for “chiropractor near me”.'],
    ],
    yearSrc: [
      ['World Spine Day', 'https://www.worldspineday.org/'],
    ],
    rules: [
      {
        h: 'Osteopaths: keep to the accepted list',
        p: 'The advertising rules accept claims about things like back pain and simple neck pain that didn’t come from an injury, sciatica, muscle spasms and arthritic pain. For anything not on the full list you need strong clinical evidence.',
        src: ['Osteopathy (ASA)', 'https://www.asa.org.uk/advice-online/health-osteopathy.html'],
      },
      {
        h: 'Chiropractors: a different list',
        p: 'Yours includes neck pain with a mechanical cause, cramp, muscle spasms and minor sports injuries. It leaves out whiplash and frozen shoulder. You can mention sciatica, but not claim to ease its pain.',
        src: ['Chiropractic (ASA)', 'https://www.asa.org.uk/advice-online/health-chiropractic.html'],
      },
      {
        h: 'Don’t claim to treat colic',
        p: 'You can say you see babies, children and pregnant women. Claims about conditions only they get, such as colic or morning sickness, aren’t likely to be accepted.',
        src: ['Osteopathy (ASA)', 'https://www.asa.org.uk/advice-online/health-osteopathy.html'],
      },
      {
        h: 'Take care with “Dr”',
        p: 'Chiropractors who use it must make clear, wherever the public sees it, that they’re a Doctor of Chiropractic and not a medical doctor. The ASA says osteopaths shouldn’t use it unless they’re medically qualified.',
        src: ['Social media toolkit 2025 (General Chiropractic Council)', 'https://www.gcc-uk.org/assets/publications/Social_Media_Toolkit_2025_EN.pdf'],
      },
      {
        h: 'Only registered people can use the title',
        p: 'It’s a criminal offence to call yourself an osteopath or a chiropractor, even by hinting at it, if you’re not on that register. Check what your posts say about new or student colleagues.',
        src: ['Protecting the title (General Osteopathic Council)', 'https://www.osteopathy.org.uk/about-gosc/who-we-are/how-we-protect-the-osteopathic-title/'],
        src2: ['Chiropractors Act 1994, section 32', 'https://www.legislation.gov.uk/ukpga/1994/17/section/32/enacted'],
      },
    ],
    example: {
      label: 'Example osteopathy clinic',
      cards: [
        { day: 0, time: '07:30', channel: 'facebook', cp: 'First visit? We’ll talk for a while before anything else. Wear something comfortable, bring a list of any medicines and ask us anything.', photo: 'osteopaths-and-chiropractors-1', alt: 'A bright treatment room with a blue couch' },
        { day: 2, time: '12:30', channel: 'instagram', cp: 'Been at your desk since nine? Stand up, walk to the kettle and look out of the window. Your next position is your best position.', photo: 'osteopaths-and-chiropractors-2', alt: 'An empty office chair and a mug on a desk by the window' },
        { day: 4, time: '18:00', channel: 'facebook', cp: 'You can look up any osteopath on the General Osteopathic Council’s register. It’s free and takes a minute. Please do, before you book with anyone.', photo: 'osteopaths-and-chiropractors-3', alt: 'Hands typing on a laptop' },
      ],
    },
    faq: [
      ['Can I post a video of a treatment?', 'With the patient’s written permission, and after they’ve seen it. Show the talking and the care as well. A video of clicks alone can scare people off.'],
      ['Can I share what a patient said?', 'Get written consent and keep the original. If they mention a condition you can’t claim to treat, you can’t use that part.'],
      ['Someone has asked about their pain in the comments. What do I say?', 'Thank them, don’t diagnose, and ask them to ring. If it sounds urgent, tell them to call 111, or 999 in an emergency. In Northern Ireland it’s the GP out-of-hours number instead of 111.'],
    ],
  },
  {
    slug: 'childrens-classes',
    group: 'Childcare, education and charities',
    one: 'a children’s class',
    also: ['swimming lessons', 'dance school', 'gymnastics club', 'football coaching', 'drama classes', 'holiday club', 'music lessons', 'baby classes'],
    related: ['nurseries-and-childminders', 'gyms-and-studios'],
    checked: '22/12/2026',
    name: 'Swim schools, dance schools and children’s classes',
    short: 'Fill each term early, without showing a child’s face.',
    title: 'Social media for children’s classes and clubs | Kanosena',
    description:
      'When UK parents look for swimming, dance and holiday clubs, what to post before each term in 2027, and how to share photos without putting a child at risk.',
    h1Html: '<span class="hl">Social media</span> for children’s classes',
    lede:
      'Parents want to know two things: will my child enjoy it, and are they safe with you? You can answer both without a single child’s face.',
    ideasIntro: 'Everything a parent would ask at the door.',
    ideas: [
      ['Spaces this term', 'The age, the day, the time and how many are left.'],
      ['The first class', 'Where to park, what to wear and whether you can stay and watch.'],
      ['Meet the teacher', 'Their training, their checks and what they were like at seven.'],
      ['What they’ll learn', 'One skill, and why it comes before the next one.'],
      ['The shy ones', 'What you do when a child won’t let go of a leg.'],
      ['Second-hand kit', 'A swap box for shoes, goggles and leotards.'],
    ],
    yearIntro: 'Term dates differ by council and nation, so check the schools near you.',
    year: [
      ['January', 'The highest month for “dance classes” and “piano lessons” searches, and a high one for swimming.'],
      ['March', 'Easter is early: Good Friday is the 26th. Get holiday courses out in February.'],
      ['May', 'Places for the second half of summer. Half term starts on the 31st in many areas.'],
      ['July', 'The peak for “holiday clubs near me”, and swimming before the family holiday.'],
      ['September', 'New term. Dance, music and swimming searches all rise again.'],
      ['November and December', 'Shows, and January places while parents have the diary open.'],
    ],
    rules: [
      {
        h: 'Get a yes for every photo',
        p: 'For under-16s, ask a parent or carer before you take it, and ask the child too. At 16 and 17 they can usually say yes for themselves if they understand, but tell their parents too. Write it down. A child whose parents said no still joins in, but stays out of the picture.',
        src: sportPhotos,
      },
      {
        h: 'Never put a name, a place and a face together',
        p: 'Don’t post a child’s full name, the club, the venue or the training time beside their picture. Your page already shows the club’s name, so leave out the rest, and don’t tag them.',
        src: sportPhotos,
      },
      {
        h: 'Take extra care in the pool and the gym',
        p: 'Where children wear very little, don’t show the full face and body. For swimming, show them from the shoulders up or in the water.',
        src: sportPhotos,
      },
      {
        h: 'If parents pay every month, check the new rules',
        p: 'From 1 January 2027, new contracts that renew by themselves need clearer information before people sign up, reminders and an easy way to leave. Rolling monthly fees for classes may well count. Registered childcare may not, so check.',
        src: ['Consumer Subscription Contracts (Cancellation and Information) Regulations 2026', 'https://www.legislation.gov.uk/uksi/2026/1275/made'],
      },
      {
        h: 'Say what the trial costs, and what comes next',
        p: 'If the first class is free, say what the term costs in the same post, with any joining fee or kit they have to buy. If it rolls into a paid place, say that too.',
        src: ['Subscription traps (ASA)', 'https://www.asa.org.uk/advice-online/promotional-marketing-subscription-traps.html'],
      },
    ],
    example: {
      label: 'Example swim school',
      cards: [
        { day: 0, time: '19:30', channel: 'facebook', cp: 'We’ve two spaces in Tuesday’s beginners at 4.30pm, for ages five to seven. You can watch from the side for the whole lesson.', photo: 'childrens-classes-1', alt: 'A lane rope across an empty swimming pool' },
        { day: 2, time: '12:00', channel: 'instagram', cp: 'Before anyone swims a stroke, we teach them to float on their back and call for help. It’s the most useful thing they’ll learn.', photo: 'childrens-classes-2', alt: 'Three coloured rings at the edge of a pool' },
        { day: 5, time: '09:00', channel: 'facebook', cp: 'Grown out of those goggles? There’s a swap box by the door. Leave a pair, take a pair.', photo: 'childrens-classes-3', alt: 'Swimming goggles on a pink towel' },
      ],
    },
    faq: [
      ['What can we post if we can’t show children?', 'Kit, the room, the teacher, a drawing they made. Hands or feet if parents agree, but not in the pool. Most parents will be relieved.'],
      ['Should we have a private group for parents?', 'It’s good for cancelled classes and lost cardigans. The photo rules still apply inside it.'],
      ['Can we film the show?', 'Tell parents before they buy a ticket, get permission for each child and agree where the film will go.'],
    ],
  },

  {
    slug: 'butchers-and-farm-shops',
    group: 'Food, shops and beauty',
    one: 'a butcher or farm shop',
    also: ['butcher', 'farm shop', 'deli', 'greengrocer', 'fishmonger', 'pick your own', 'meat box'],
    related: ['restaurants-and-cafes', 'independent-shops'],
    checked: '22/12/2026',
    name: 'Butchers and farm shops',
    short: 'What’s in, how to cook it and where it came from.',
    title: 'Social media for butchers and farm shops | Kanosena',
    description:
      'What to post when you sell meat, veg and local food: what’s in, how to cook it and Christmas orders, with a 2027 plan and the rules on origin claims.',
    h1Html: '<span class="hl">Social media</span> for butchers and farm shops',
    lede:
      'People would like to buy from you more often. They worry about the price, and they don’t know what to do with a shin. Help with both.',
    ideasIntro: 'You can write most of these from behind the counter.',
    ideas: [
      ['What’s in today', 'Three things and their prices. Before 10am.'],
      ['Feeds four for a tenner', 'The cut, the weight and what to do with it.'],
      ['Ask the butcher', 'How long, how hot and when to take it out.'],
      ['Where it’s from', 'The farm, the breed and how far it travelled.'],
      ['Use the whole thing', 'Bones, fat, the odd-shaped carrots.'],
      ['Order by', 'A date, a phone number and what happens if you miss it.'],
    ],
    year: [
      ['26 to 29 March', 'Easter weekend. Lamb orders open in early March.'],
      ['May and June', 'The barbecue months. “BBQ meat” searches are highest now.'],
      ['June and July', 'Pick your own. Post what’s ripe and what’s been picked over.'],
      ['August', 'The peak month for “farm shop” searches, with people on holiday nearby.'],
      ['October', 'Pumpkins. Most of the year’s searches for pumpkin picking come this month.'],
      ['November and December', 'Christmas orders. “Turkey order” searches start climbing in September.'],
    ],
    rules: [
      {
        h: 'Only say “local” if you can show it',
        p: 'The guidance for butchers in England and Wales says to get words such as “local”, “free-range” and “outdoor-reared” confirmed in writing by your supplier. Say how far, too: “from Hill Farm, six miles away”.',
        src: butcherLabels,
      },
      {
        h: '“Home-made” means made by you',
        p: 'Don’t use “home-made”, “farmhouse” or “traditional” unless it’s accurate. Pies you buy in and bake off aren’t home-made.',
        src: butcherLabels,
      },
      {
        h: 'Protected names are protected',
        p: 'A Cornish pasty has to be made in Cornwall, and a Traditional Cumberland sausage in Cumbria, and both to the registered recipe. Check the list before you name a special.',
        src: ['Protected food and drink names (GOV.UK)', 'https://www.gov.uk/protected-food-drink-names'],
      },
      {
        h: 'Taking orders by message? Cover allergens twice',
        p: 'If you sell online or by phone in England, Wales or Northern Ireland, people must get allergen information before they buy and again when it arrives. The same goes for Scotland.',
        src: ['Allergen guidance for food businesses (Food Standards Agency)', 'https://www.gov.uk/government/publications/allergen-guidance-for-food-businesses/allergen-guidance-for-food-businesses'],
      },
    ],
    example: {
      label: 'Example farm shop',
      cards: [
        { day: 1, time: '09:00', channel: 'facebook', cp: 'In today: beef shin, big bags of carrots and yesterday’s bread at half price. Shin wants stock, a lid and three or four hours in a low oven.', photo: 'butchers-and-farm-shops-1', alt: 'Carrots, beetroot, chard and spring onions in wooden crates' },
        { day: 3, time: '16:00', channel: 'instagram', cp: 'Not sure what to do with a ham hock? Simmer it gently for about three hours, pull it apart and put it in soup. Ask for the recipe card at the till.', photo: 'butchers-and-farm-shops-2', alt: 'Leeks and carrots simmering in a pan' },
        { day: 5, time: '08:00', channel: 'facebook', cp: 'These eggs were laid down the lane at Hill Farm. The shells are different colours because the hens are different breeds.', photo: 'butchers-and-farm-shops-3', alt: 'Six eggs in different colours in a dish' },
      ],
    },
    faq: [
      ['Should I show raw meat?', 'A tidy counter is fine. A cooked plate does better for people who don’t think of themselves as cooks. Keep butchery videos for those who follow you for them.'],
      ['How do I compete with supermarket prices?', 'Show a whole meal and what it cost for each person. Don’t claim you’re cheaper unless you’ve checked that day.'],
      ['Can I take Christmas orders on Facebook?', 'Take the question there and the order by phone, in person or on a form. Messages get lost in December.'],
    ],
  },

  {
    slug: 'pubs',
    group: 'Food, shops and beauty',
    one: 'a pub',
    also: ['pub', 'bar', 'inn', 'gastropub', 'landlord', 'publican', 'brewery', 'taproom'],
    related: ['restaurants-and-cafes', 'butchers-and-farm-shops'],
    checked: '22/12/2026',
    name: 'Pubs',
    short: 'Roasts, quiz nights and beer gardens, and who can be in the photo.',
    title: 'Social media for pubs: what to post | Kanosena',
    description:
      'Post ideas for UK pubs: Sunday roasts, quiz nights, the garden and the dog. With a 2027 plan and the rules on photos of people drinking.',
    h1Html: '<span class="hl">Social media</span> for pubs',
    lede:
      'Someone is deciding where to go tonight. Tell them what’s on, what’s for dinner and whether there’s a table by the fire.',
    ideasIntro: 'Take the photos before you open, while the tables are clean.',
    ideas: [
      ['The board', 'Today’s specials, written up and photographed.'],
      ['A table going spare', 'Sunday at three, seats four. Say how to book it.'],
      ['Quiz night', 'Start time, team size and what the winners get.'],
      ['The garden, right now', 'Is it dry? Is there shade? Is there any room?'],
      ['What’s on the pumps', 'A new guest ale, who brewed it and what it tastes of.'],
      ['The building', 'The beam everyone hits their head on, and how old it is.'],
    ],
    year: [
      ['January and February', 'Quiet nights. Fires, pies, alcohol-free pints and the Six Nations from 5 February.'],
      ['7 March', 'Mother’s Day lunch, and Easter three weeks later.'],
      ['May and June', '“Beer garden” searches are at their highest. Show yours as soon as it’s warm.'],
      ['August', 'Walkers and holidaymakers. The top month for “dog friendly pubs” searches.'],
      ['October', 'The peak month for “Sunday roast” searches. The Men’s Rugby World Cup starts on the 1st, in Australia, so expect morning kick-offs.'],
      ['November and December', 'Party menus, then opening hours for every day of Christmas week.'],
    ],
    rules: [
      {
        h: 'Nobody drinking should look under 25',
        p: 'Anyone shown drinking, or with a big part in the picture, must be 25 or over, and look it. A nineteen-year-old at a family lunch is all right in the background if they’re clearly not drinking.',
        src: alcoholCode,
      },
      {
        h: 'A customer’s photo counts as yours once you share it',
        p: 'The same rule covers pictures you share or like from other people’s accounts. If you can’t be sure how old someone is, post the plate instead.',
        src: ['Alcohol: featuring under-25s (ASA)', 'https://www.asa.org.uk/advice-online/alcohol-featuring-under-25s.html'],
      },
      {
        h: 'Don’t say a drink will cheer anyone up',
        p: 'Adverts can’t suggest that alcohol lifts your mood, solves a problem, makes you more popular or is needed for a good night. “You’ve earned a pint after that week” is closer to the line than it sounds.',
        src: alcoholCode,
      },
      {
        h: 'Check drink offers against your nation’s law',
        p: 'In Scotland, a change to a drink’s price has to last at least 72 hours, which rules out a happy hour, and a drink can’t be a prize unless it’s sealed and taken home. Unlimited drinks for a set price are banned in Scotland and Northern Ireland. England and Wales ban irresponsible promotions, such as drinking games.',
        src: ['Licensing (Scotland) Act 2005, schedule 3', 'https://www.legislation.gov.uk/asp/2005/16/schedule/3'],
        src2: ['Irresponsible Drinks Promotions Regulations (Northern Ireland) 2012', 'https://www.legislation.gov.uk/nisr/2012/435/contents/made'],
        src3: ['Alcohol licensing in England and Wales (GOV.UK)', 'https://www.gov.uk/guidance/alcohol-licensing'],
      },
    ],
    example: {
      label: 'Example pub',
      cards: [
        { day: 1, time: '16:00', channel: 'facebook', cp: 'Quiz tonight at 8. Teams of up to six, and the picture round is all famous bridges. Come at 7 if you want to eat first.', photo: 'pubs-1', alt: 'A pint on a round table by a pub window' },
        { day: 3, time: '11:30', channel: 'instagram', cp: 'Pie of the day is chicken and leek, with chips and roast vegetables. We made fourteen.', photo: 'pubs-2', alt: 'A slice of chicken pie with chips and vegetables' },
        { day: 5, time: '10:00', channel: 'facebook', cp: 'Bringing the dog on Saturday? Use the back bar. It has bare floorboards, there’s a water bowl by the door and nobody minds mud.', photo: 'pubs-3', alt: 'A white dog asleep on wooden floorboards under a chair' },
      ],
    },
    faq: [
      ['Can I post photos from a busy night?', 'Only of people who are happy to be shown and look well over 25. An easier picture is the band, the food or the room before the doors open.'],
      ['Should I post the whole menu?', 'Keep the menu on your website and post one dish. People can’t read a photographed menu on a phone.'],
      ['How do I fill a quiet Tuesday?', 'Give it a reason, such as a quiz, a pie night or a darts league, and post it on the same day each week until people know.'],
    ],
  },

  {
    slug: 'travel-agents',
    group: 'Leisure and events',
    one: 'a travel agent',
    also: ['travel agency', 'holiday company', 'tour operator', 'homeworker', 'cruise agent', 'travel consultant'],
    related: ['bnbs-and-holiday-lets', 'visitor-attractions'],
    checked: '22/12/2026',
    name: 'Travel agents',
    short: 'Places you’ve been, honest prices and the ATOL line.',
    title: 'Social media for travel agents: what to post | Kanosena',
    description:
      'What a UK travel agent can post beyond late deals: places you know, passport reminders and real prices, plus the 2026 ATOL advert rule and a 2027 plan.',
    h1Html: '<span class="hl">Social media</span> for travel agents',
    lede:
      'Anyone can look up a hotel. You can tell them which side gets the sun, how long the transfer takes and what to do when a flight is cancelled.',
    ideasIntro: 'Write about places you or your team have really been.',
    ideas: [
      ['I’ve stayed there', 'One hotel, one thing that’s great and one that isn’t.'],
      ['Who it suits', 'Teenagers, toddlers, bad knees, people who hate buffets.'],
      ['The boring bit, done', 'Passport dates, border checks, transfers, luggage. One tip at a time.'],
      ['Where’s warm in…', 'Pick a month and name three places, with the usual temperature.'],
      ['A trip you fixed', 'A missed connection and what you did about it. No names.'],
      ['One price, explained', 'What’s in it, what isn’t and when you checked it.'],
    ],
    year: [
      ['January', 'The busiest month. “Travel agents” searches run about a third above average.'],
      ['February and March', 'Easter and half term gaps. Easter Sunday is 28 March.'],
      ['June', 'Searches for all-inclusive holidays peak. Families are fixing the summer.'],
      ['July', 'Last-minute month. Say what’s really left, and from which airport.'],
      ['September', 'Couples and retired travellers, once the schools are back. Winter sun and cruises.'],
      ['November and December', 'Black Friday offers, then opening hours for the new year rush.'],
    ],
    rules: [
      {
        h: 'Mention ATOL when a trip is ATOL protected',
        p: 'Since 1 April 2026, ATOL holders have had to refer to ATOL protection in adverts to UK customers for the trips it covers. Put it in the post itself. The holder’s name, ATOL number and logo belong on your publicity too. Don’t add any of it to trips that aren’t covered.',
        src: atolTerms,
      },
      {
        h: 'Selling for someone else? Name them',
        p: 'If you’re an agent for an ATOL holder, anything you publish about one of their flights or flight packages has to say who the ATOL holder is. You need the Civil Aviation Authority’s permission to use the ATOL logo.',
        src: atolTerms,
      },
      {
        h: '“From” prices need real seats behind them',
        p: 'A good share of the dates or seats should be available at the “from” price. Include every tax and fee that people can’t avoid, say when you last checked and take the post down once the price has gone.',
        src: ['Travel marketing: pricing (ASA)', 'https://www.asa.org.uk/advice-online/travel-marketing-pricing.html'],
      },
      {
        h: 'The ABTA logo is for members',
        p: 'Only ABTA members can use it, and only with ABTA’s permission. If you work under another company’s membership, ask them what you’re allowed to say.',
        src: ['Unauthorised use of the ABTA logo (ABTA)', 'https://www.abta.com/help-and-complaints/unauthorised-use-abta-logo'],
      },
    ],
    example: {
      label: 'Example travel agent',
      cards: [
        { day: 1, time: '12:30', channel: 'facebook', cp: 'Check your passport long before you pack. For most of Europe it needs to be under ten years old on the day you arrive, with three months left on the day you plan to leave.', photo: 'travel-agents-1', alt: 'Rolled clothes in bright colours in an open suitcase' },
        { day: 3, time: '19:00', channel: 'instagram', cp: 'Lisbon with a pushchair: the trams are lovely and the hills are not. Stay near the river, where it’s flat, and take a taxi up to the castle.', photo: 'travel-agents-2', alt: 'A yellow tram on a curve of a cobbled street in Lisbon' },
        { day: 5, time: '10:00', channel: 'facebook', cp: 'A quiet hotel by a loud beach is still a loud hotel. Tell us what time you like to go to sleep and we’ll tell you which resorts to skip.', photo: 'travel-agents-3', alt: 'A balcony table and chairs above a pool and the sea' },
      ],
    },
    faq: [
      ['Can I use the tour operator’s photos?', 'Use the ones they give agents for that purpose, and check their terms. Your own slightly wonky photo of the breakfast often says more.'],
      ['Should a travel agency put a price in every post?', 'No. Prices go out of date within hours. Use them when you can keep watch, and write about places the rest of the time.'],
      ['Can I share a customer’s holiday photo?', 'Ask first, wait until they’re home, and leave out children’s faces. An empty house is worth keeping quiet about.'],
    ],
  },

  {
    slug: 'kitchen-and-bathroom-showrooms',
    group: 'Home and property',
    one: 'a kitchen or bathroom showroom',
    also: ['kitchen showroom', 'bathroom showroom', 'kitchen designer', 'bathroom designer', 'kitchen fitter', 'bathroom fitter', 'kbb'],
    related: ['builders', 'bed-and-furniture-shops'],
    checked: '22/12/2026',
    name: 'Kitchen and bathroom showrooms',
    short: 'Finished rooms, honest sale prices and what a fitting week is like.',
    title: 'Social media for kitchen and bathroom showrooms | Kanosena',
    description:
      'Show finished kitchens and bathrooms, explain what they cost and what fitting is like. With a 2027 plan and the rules on sale prices and cancelling.',
    h1Html: '<span class="hl">Social media</span> for kitchen and bathroom showrooms',
    lede:
      'People come to you with a room that’s falling apart and no idea what a new one costs. Show the answer, and the week of washing up in the bath that comes before it.',
    ideasIntro: 'One finished room can give you a month of posts.',
    ideas: [
      ['Before, during, after', 'Take all three from the same corner.'],
      ['Where the money went', 'Units, worktop, fitting. Rough shares, with the owner’s permission.'],
      ['One clever cupboard', 'Open it. Show what fits inside.'],
      ['Mistakes we talk people out of', 'The island that blocks the oven door.'],
      ['Worktops side by side', 'Which one stains, which one chips and which one you’d buy.'],
      ['The fitting diary', 'Day one is a skip. Day three is no sink.'],
    ],
    year: [
      ['January', 'The top month. Showroom searches run about 40% above average.'],
      ['February and March', 'Design visits. Say how long it takes from the first chat to the last tile.'],
      ['May and June', 'Extensions are under way. Talk to people while the walls are still going up.'],
      ['September', 'Last sensible start for a kitchen that’s finished by Christmas. Give your own cut-off date.'],
      ['October and November', 'Sale season. Check your “was” prices before you print them.'],
      ['December', 'The quietest month for searches. Photograph finished rooms ready for January.'],
    ],
    rules: [
      {
        h: 'A “was” price has to be real',
        p: 'The higher price must be your usual one, charged for much longer than the sale price. The advertising regulator expects to see at least three months of price history. A sale that never ends isn’t a sale.',
        src: savingsClaims,
      },
      {
        h: 'Say what the price covers',
        p: 'If the picture shows a worktop, taps and an oven and the price is for the units alone, say so next to the price. Give the total with VAT, plus any delivery people have to pay.',
        src: fullPrices,
      },
      {
        h: 'Don’t say “no cancellations” without checking',
        p: 'If someone signs at home while you’re there, they usually get 14 days to cancel. Goods made to their own specification are an exception. A kitchen put together from standard units may not be.',
        src: ['Contracts agreed away from your premises (Business Companion)', 'https://www.businesscompanion.info/node/487/printable/print'],
      },
      {
        h: 'Finance posts need a second pair of eyes',
        p: 'A post about paying monthly is a financial promotion. It has to be clear, fair and not misleading by itself, without people clicking for the catch. Check you have the Financial Conduct Authority permission you need to offer finance, then ask your lender to approve the words.',
        src: socialPromotions,
      },
    ],
    example: {
      label: 'Example kitchen showroom',
      cards: [
        { day: 1, time: '12:00', channel: 'instagram', cp: 'Plates in a drawer, not a cupboard. One pull and you can see the lot, right to the back. Come and try one with your own plates.', photo: 'kitchen-and-bathroom-showrooms-1', alt: 'An open kitchen drawer with plates, bowls and glasses in dividers' },
        { day: 3, time: '18:30', channel: 'facebook', cp: 'Bring three things to a first visit: rough measurements, a photo of the room and a list of what annoys you about it. The list is the useful one.', photo: 'kitchen-and-bathroom-showrooms-2', alt: 'A tape measure beside a notebook and pencil' },
        { day: 5, time: '10:00', channel: 'instagram', cp: 'Oak or laminate? We’ve had both in the showroom kitchen for six years. The oak has a ring by the kettle. The laminate has a chip by the sink. Come and look at them.', photo: 'kitchen-and-bathroom-showrooms-3', alt: 'A wooden worktop with a sink, mugs and a pot of basil' },
      ],
    },
    faq: [
      ['Should we put prices on social media?', 'A real example helps: “this room, with fitting, last spring”. It saves you visits from people who had half that in mind. Ask the owner first.'],
      ['How do we get good photos of finished rooms?', 'Ask when the job is agreed, and go back a week after fitting, in daylight. Clear the worktops except for one thing they use.'],
      ['Pinterest or Instagram?', 'Instagram first. Pinterest suits kitchens as well, but we’re still adding it, so post there by hand for now.'],
    ],
  },

  {
    slug: 'bed-and-furniture-shops',
    group: 'Food, shops and beauty',
    one: 'a bed or furniture shop',
    also: ['bed shop', 'furniture shop', 'sofa shop', 'mattress shop', 'antiques', 'upholsterer', 'carpet shop', 'interiors shop'],
    related: ['kitchen-and-bathroom-showrooms', 'independent-shops'],
    checked: '22/12/2026',
    name: 'Bed and furniture shops',
    short: 'Try it in store, will it fit, and sales that are really sales.',
    title: 'Social media for bed and furniture shops | Kanosena',
    description:
      'What an independent bed or furniture shop can post: sizes, comfort and delivery days. With a 2027 sales calendar and the rules on “was” prices.',
    h1Html: '<span class="hl">Social media</span> for bed and furniture shops',
    lede:
      'A website can’t tell someone whether a sofa will go round the bend in their stairs. You can. Post about the things people only find out by sitting down.',
    ideasIntro: 'Everything you need is already on the shop floor.',
    ideas: [
      ['Will it go up the stairs?', 'Measure one sofa and show where to measure at home.'],
      ['Soft, medium, firm', 'Three mattresses, and who tends to like each one.'],
      ['Sit on this', 'One chair, how deep the seat is and how easy it is to get out of.'],
      ['What’s inside', 'Cut-away samples, springs, webbing, the frame.'],
      ['Out on the van', 'Which villages you’re delivering to this week.'],
      ['Last one', 'Ex-display, with the mark photographed and the reason it’s cheaper.'],
    ],
    year: [
      ['January', 'Sales. “Sofa sale” and “mattress sale” searches are far above average.'],
      ['March to May', 'Spare rooms and Easter visitors. Bank holidays on 3 and 31 May.'],
      ['August and September', 'Students and first homes: single beds, desks, things that come flat.'],
      ['October', 'The peak month for “furniture shops near me”, as people move back indoors.'],
      ['Late November', 'Black Friday is 26 November. Decide early whether you’re joining in.'],
      ['December', 'Say your last delivery day before Christmas. Boxing Day sales start the rush.'],
    ],
    rules: [
      {
        h: 'Your “was” price must be the usual price',
        p: 'You should have charged it for much longer than the sale price, and sold a fair number at it or be able to show it was realistic. Keep at least three months of records. Swapping between two prices every few weeks doesn’t pass.',
        src: savingsClaims,
      },
      {
        h: 'No countdown that starts again',
        p: 'In May 2026 a mattress company admitted breaking the law with misleading countdown timers and false “high demand” messages. If a similar deal will be on next week, don’t call this one “last chance”.',
        src: ['Court endorses action on online sales practices (CMA)', 'https://www.gov.uk/government/news/court-endorses-cma-action-as-emma-sleep-agrees-to-change-sales-practices'],
      },
      {
        h: 'Second-hand sofas need their fire label',
        p: 'The permanent fire safety label still has to be there when you sell used upholstered furniture. New furniture no longer needs the hanging display label, since 30 October 2025. Furniture made before 1950 is exempt. Photograph the permanent label before you list a used piece.',
        src: ['Furniture fire safety changes, 2025 (GOV.UK)', 'https://www.gov.uk/government/publications/furniture-and-furnishings-fire-safety-regulations/furniture-and-furnishings-fire-safety-amendment-regulations-2025-uk'],
        src2: ['Second-hand upholstered furniture (Business Companion)', 'https://www.businesscompanion.info/node/472/printable/pdf'],
      },
      {
        h: 'Put delivery in the price, or beside it',
        p: 'If everyone has to pay for delivery, it belongs in the total. If it depends on where they live, say how you work it out, right next to the price.',
        src: fullPrices,
      },
    ],
    example: {
      label: 'Example furniture shop',
      cards: [
        { day: 1, time: '10:00', channel: 'facebook', cp: 'Before you buy a sofa, measure the narrowest door it has to go through, then the turn at the bottom of the stairs. Bring both numbers and we’ll check them with you.', photo: 'bed-and-furniture-shops-1', alt: 'Two hands holding a tape measure against a wall' },
        { day: 3, time: '12:30', channel: 'instagram', cp: 'Lie on a mattress for ten minutes, on the side you sleep on. Shoes off. Nobody here will hurry you.', photo: 'bed-and-furniture-shops-2', alt: 'A made-up wooden bed beside a chair and a lamp' },
        { day: 5, time: '09:00', channel: 'facebook', cp: 'One left: the green armchair from the window. It has a small scuff on the back leg, so it’s going for less. Come and sit in it.', photo: 'bed-and-furniture-shops-3', alt: 'A green velvet armchair in front of wooden doors' },
      ],
    },
    faq: [
      ['How do we compete with online mattress brands?', 'Offer ten minutes lying down before they pay, delivery by people who know the area and a name to ring if it’s wrong. Then post about each of those.'],
      ['Do we need a professional photographer?', 'No. Daylight, a tidy corner and one thing in the picture that shows the size, such as a mug or a chair.'],
      ['Can we post about finance?', 'You can, but it’s a financial promotion and has to be clear and fair by itself. Check you have the Financial Conduct Authority permission you need, then get your lender to approve the words.'],
    ],
  },

  {
    slug: 'hauliers-and-couriers',
    group: 'Professional services and industry',
    one: 'a haulage or courier firm',
    also: ['haulage', 'haulier', 'courier', 'logistics', 'transport company', 'lorry', 'hgv', 'man and van', 'delivery driver'],
    related: ['garages', 'manufacturers'],
    checked: '22/12/2026',
    name: 'Hauliers and couriers',
    short: 'Find drivers and customers, and keep phones out of the cab.',
    title: 'Social media for hauliers and couriers | Kanosena',
    description:
      'Post ideas that help UK hauliers and couriers find drivers and regular customers, with a 2027 plan and the law on filming from the cab and job adverts.',
    h1Html: '<span class="hl">Social media</span> for hauliers and couriers',
    lede:
      'You’re talking to two groups: people who might drive for you and firms with something to move. Both want to know the same thing. Do you turn up?',
    ideasIntro: 'The yard at six in the morning is better than any stock photo.',
    ideas: [
      ['Where we’re going', 'This week’s regular runs, and the space on the way back.'],
      ['How we strapped it', 'An awkward load, tied down properly, before it left.'],
      ['A driver’s day', 'Start time, stops, tea, home by when.'],
      ['Meet the lorry', 'What it carries, how high it is and who keeps it clean.'],
      ['Shut roads', 'The closure that will slow everyone down tomorrow.'],
      ['We’re hiring', 'Pay, hours, nights away. In the first line.'],
    ],
    year: [
      ['January', 'Job hunting. “HGV driver jobs” searches run about a third above average.'],
      ['March and April', 'Easter, 26 to 29 March. Say which days you’re running.'],
      ['May to August', 'Bank holidays, roadworks and drivers’ own holidays. Book cover and say so.'],
      ['September', 'Shops start stocking up. Tell customers how much notice you need.'],
      ['October and November', 'It gets busier every week. Post last collection dates, not offers.'],
      ['December', 'Couriers are flat out until Christmas Eve, so post cut-offs and delays. Hauliers can post shutdown dates and thank the drivers.'],
    ],
    rules: [
      {
        h: 'Never film while driving',
        p: 'It’s illegal to hold a phone to film or take a photo, even when you’re stopped in traffic. The usual penalty is six points and £200, and a court can fine a lorry driver up to £2,500. Take the picture once you’re safely parked.',
        src: ['Using a phone when driving (GOV.UK)', 'https://www.gov.uk/using-mobile-phones-when-driving-the-law'],
      },
      {
        h: 'Write job posts that anyone suitable can answer',
        p: 'Avoid words about age, such as “young” or “recent graduate”, and job titles that suggest a man or a woman. Ask for the licence and the skills. If a language matters, name the language and not the nationality.',
        src: ['How to advertise a job (Acas)', 'https://www.acas.org.uk/hiring-someone/how-to-advertise-a-job'],
      },
      {
        h: 'Only offer work your licence covers',
        p: 'In Great Britain you need an operator’s licence for most vehicles over 3,500 kg, counting the trailer. A restricted licence covers your own goods only, so you can’t sell space to other firms on it. Northern Ireland has its own rules.',
        src: ['Types of goods vehicle licence (GOV.UK)', 'https://www.gov.uk/being-a-goods-vehicle-operator/types-of-licence'],
        src2: ['Being a goods vehicle operator (GOV.UK)', 'https://www.gov.uk/being-a-goods-vehicle-operator'],
      },
      {
        h: 'Be exact about green claims',
        p: '“Greener deliveries” needs proof. “Two of our nine vans are electric” is a fact you can show. Say which part of the work it covers.',
        src: ['Making environmental claims on goods and services (CMA)', 'https://www.gov.uk/government/publications/green-claims-code-making-environmental-claims/environmental-claims-on-goods-and-services'],
      },
      {
        h: 'Check what’s in the picture',
        p: 'Labels show names and addresses. A load can show who your customer is and what’s worth stealing. Ask before you post it, and wait until it’s been delivered.',
      },
    ],
    example: {
      label: 'Example haulage firm',
      cards: [
        { day: 1, time: '07:00', channel: 'facebook', cp: 'We come back from Bristol half empty most Thursdays. If you’ve got a pallet or two heading north, ring the yard before Wednesday lunchtime.', photo: 'hauliers-and-couriers-1', alt: 'Pallets in the back of a van in a yard' },
        { day: 3, time: '12:00', channel: 'facebook', cp: 'Class 2 driver wanted, £16.50 an hour. Monday to Friday, 6am start, home every night. Ring the yard and ask for Jo.', photo: 'hauliers-and-couriers-2', alt: 'A plain white box lorry parked in a yard' },
        { day: 5, time: '16:00', channel: 'facebook', cp: 'Every strap gets a second look before we pull out, and another at the first stop. It’s five minutes well spent.', photo: 'hauliers-and-couriers-3', alt: 'Ratchet straps holding timber and a rolled sheet on a lorry bed' },
      ],
    },
    faq: [
      ['Does social media help a logistics firm find drivers?', 'It can. A third of the 16 to 25-year-olds in one survey said it influences their choice of career. For older drivers, ask your own team to share the post, because they know who’s fed up elsewhere.'],
      ['Can we use dashcam clips?', 'Think hard first. Number plates and faces can identify people, and a clip of a near miss might be needed by an insurer or the police. Leave those off your page.'],
      ['We only deal with businesses. Is it worth it?', 'Yes, but keep it small: one post a week showing the kind of load you want more of, so there’s something recent when a buyer looks you up.'],
    ],
  },
  {
    slug: 'schools',
    group: 'Childcare, education and charities',
    one: 'a school',
    also: ['primary school', 'secondary school', 'academy', 'private school', 'independent school', 'sixth form'],
    related: ['nurseries-and-childminders', 'childrens-classes'],
    checked: '23/12/2026',
    name: 'Schools',
    short: 'Open days, admissions dates and pupils’ photos.',
    title: 'Social media for schools: what to post | Kanosena',
    description:
      'What a UK school can post without putting pupils at risk, when parents search for places in 2027, and the photo consent rules to follow first.',
    h1Html: '<span class="hl">Social media</span> for schools',
    lede:
      'Your page has two readers: the parent who needs to know about Tuesday, and the parent choosing where to send a child next year. Help the first one well and the second one notices.',
    ideasIntro: 'Useful to families now, and to families looking round.',
    ideas: [
      ['Come and look round', 'The date, who’ll show them about and whether children can come too.'],
      ['How this topic works', 'What Year 4 are doing in fractions, and one thing to try at home.'],
      ['The work, not the pupil', 'A wall of paintings or a science model, with no names on it.'],
      ['A job at school', 'The cook, the site manager or the librarian, if they’re happy to be shown.'],
      ['Dates for the fridge', 'Term dates, training days and the trip money deadline.'],
      ['Clubs with room', 'What’s on after school, who it’s for and how to join.'],
    ],
    yearIntro: 'Admissions dates here are for state schools in England. Results dates are for A-levels and GCSEs, and Scotland’s exams have their own.',
    year: [
      ['January', '15 January is the last day to apply for a primary place.'],
      ['March and April', 'Offer days: 1 March for secondary, 16 April for primary.'],
      ['June and July', 'Welcome new families, and share next year’s term dates.'],
      ['August', 'A-level results on 12 August, GCSEs on 19 August.'],
      ['September', 'Applications open, and parents’ searches jump. Fill your open days.'],
      ['October', '31 October is the last day to apply for a secondary place.'],
    ],
    yearSrc: [
      ['School admissions (GOV.UK)', 'https://www.gov.uk/schools-admissions/how-to-apply'],
      ['Guide to results 2026 to 2027 (Eduqas)', 'https://www.eduqas.co.uk/media/j2iixpov/guide-to-results-2026-2027.pdf'],
    ],
    rules: [
      {
        h: 'Get a clear yes for social media',
        p: 'The DfE’s guidance for schools in England says many collect consent for social media on its own, because posts spread further. From about 13, it’s good practice to ask pupils themselves too.',
        src: schoolPhotos,
      },
      {
        h: 'Know who must never appear',
        p: 'Some pupils can’t be identified in public, because of a court order or a safeguarding worry. Check the list before each photo goes up. If you’re not sure, ask your safeguarding lead.',
        src: schoolPhotos,
      },
      {
        h: 'Take it down when they change their mind',
        p: 'If your only reason for using a photo was consent and that’s withdrawn, stop using it and delete it. Keep a note of where each picture went so you can.',
        src: schoolPhotos,
      },
      {
        h: 'Sharing your Ofsted report',
        p: 'You can promote your results how you like. If you share printed parts of your report card, Ofsted says to show them with your official QR code badge.',
        src: ['New QR code badges (Ofsted)', 'https://www.gov.uk/government/news/ofsted-launches-new-qr-code-badges-for-promoting-inspection-findings'],
      },
      {
        h: 'Take care with “best”',
        p: 'If people would read it as something you can measure, “the best school in town” needs evidence that covers the other schools too. An award isn’t enough by itself. Say what you do instead.',
        src: bestClaims,
      },
    ],
    example: {
      label: 'Example primary school',
      cards: [
        {
          day: 0, time: '07:45', channel: 'facebook',
          cp: 'Lost a coat? The pegs by the hall are full again. Pop in after pick-up and have a look. Anything with a name in it goes back to class.',
          photo: 'nurseries-and-childminders-3', alt: 'Small coats and a bag on a row of black pegs',
        },
        {
          day: 2, time: '16:00', channel: 'facebook',
          cp: 'Homework stuck? Ask your child to teach it to you. If they can explain it, they’ve got it. If they can’t, send us a note and we’ll go over it again.',
          photo: 'tutors-2', alt: 'An open squared exercise book with pencils and glasses',
        },
        {
          day: 4, time: '12:00', channel: 'instagram',
          cp: 'Pasta day. If your child has an allergy, or develops a new one, tell the office and we’ll sit down with our cook.',
          photo: 'nurseries-and-childminders-2', alt: 'A bowl of pasta bows beside a small pot of grated cheese',
        },
      ],
    },
    faq: [
      ['Can parents take photos at the school play?', 'Data protection law doesn’t usually stop them taking pictures for themselves. You can still set your own rule for the hall. Ask people not to share pictures of other people’s children.'],
      ['Who should run the account?', 'Trained staff who know your safeguarding and data rules, and more than one of them, so it doesn’t stop when someone’s off sick.'],
      ['A parent has complained in the comments. What now?', 'Thank them, don’t mention the child, and ask them to ring or email the office. Then deal with it through your complaints process.'],
    ],
  },
  {
    slug: 'physiotherapists',
    group: 'Health, care and pets',
    one: 'a physiotherapist',
    also: ['physio', 'physiotherapy', 'sports physio', 'physical therapist', 'rehab'],
    related: ['osteopaths-and-chiropractors', 'gyms-and-studios'],
    checked: '23/12/2026',
    name: 'Physiotherapists',
    short: 'Exercises, first appointments and claims you can back up.',
    title: 'Social media for physiotherapists: what to post | Kanosena',
    description:
      'Four in ten British adults have seen a physio. What to post for the rest, month by month, and the HCPC and ASA rules on claims and patient stories.',
    h1Html: '<span class="hl">Social media</span> for physiotherapists',
    lede:
      'Most people who’ve had physio say it helped. The ones who haven’t don’t know if they need you, or what you’d do. Show them an ordinary session and let them decide.',
    ideasIntro: 'Say it the way you would in the treatment room.',
    ideas: [
      ['Do I need a physio?', 'Three questions you’d ask a friend, and when to see a GP first.'],
      ['One exercise, done slowly', 'Who it’s for, how it should feel and when to stop.'],
      ['Getting back to it', 'What the weeks after a sprained ankle can look like, without promising a date.'],
      ['No referral needed', 'How to book, and what a health insurer may ask for first.'],
      ['Between appointments', 'Why the exercises at home matter, and how to remember them.'],
      ['Who’s in the team', 'What each of you sees most, and your HCPC registration.'],
    ],
    year: [
      ['January', 'New runners and gym joiners. Post about starting small.'],
      ['April', 'Spring races. Talk about the week after, not just the day.'],
      ['June', 'Tennis, bowls and cricket are back. Shoulders and elbows.'],
      ['August and September', 'Pre-season for football, rugby, hockey and netball.'],
      ['8 September', 'World Physical Therapy Day.'],
      ['December', 'Often a quieter month. Post your holiday hours.'],
    ],
    yearSrc: [['World PT Day (World Physiotherapy)', 'https://world.physio/wptday']],
    rules: [
      {
        h: 'Claims the ASA already accepts',
        p: 'You can say physiotherapy treats general aches, back pain, joint pain, arthritic pain, cramp, muscle spasms and minor sports injuries, among others. Anything off the list needs proof, most likely from clinical trials.',
        src: ['Physiotherapy (ASA)', 'https://www.asa.org.uk/advice-online/health-physiotherapy.html'],
      },
      {
        h: 'Check it, and correct it',
        p: 'The HCPC expects you to make reasonable checks that what you post is accurate, and to put mistakes right. Anything that promotes your work mustn’t be likely to mislead.',
        src: ['Guidance on social media (HCPC)', 'https://www.hcpc-uk.org/globalassets/standards/standard-of-conduct-performance-and-ethics/revised-standards-2023/revised-guidance-on-social-media.pdf'],
      },
      {
        h: 'Leave patients out unless they’ve agreed',
        p: 'Don’t share anything that could identify someone without their permission. An injury, a sports club and a week can be enough for people to guess.',
        src: ['Guidance on social media (HCPC)', 'https://www.hcpc-uk.org/globalassets/standards/standard-of-conduct-performance-and-ethics/revised-standards-2023/revised-guidance-on-social-media.pdf'],
      },
      {
        h: 'Two titles are protected',
        p: 'Only people on the HCPC register can be called a “physiotherapist” or “physical therapist”. Be exact about students, assistants and sports massage colleagues.',
        src: ['Professions and protected titles (HCPC)', 'https://www.hcpc-uk.org/about-us/who-we-regulate/the-professions/'],
      },
      {
        h: 'A kind review is still a claim',
        p: 'Quoting a patient who says you cured something counts as you saying it. Use the parts about being listened to, or make sure you hold the evidence.',
        src: testimonials,
      },
    ],
    example: {
      label: 'Example physio clinic',
      cards: [
        {
          day: 1, time: '07:15', channel: 'facebook',
          cp: 'Been given exercises and forgotten them by the car park? You’re not alone. Ask us to write them down, or film us doing them on your own phone.',
          photo: 'aesthetic-clinics-1', alt: 'A tidy treatment room with a couch and a desk',
        },
        {
          day: 3, time: '19:30', channel: 'instagram',
          cp: 'Do your exercises in the ad break. It’s easier to stick to something when it’s tied to a thing you already do.',
          photo: 'audiologists-1', alt: 'A television remote on a grey sofa',
        },
        {
          day: 5, time: '09:00', channel: 'instagram',
          cp: 'Back in the gym after time off? Start lighter than you want to. You can always add more next week.',
          photo: 'gym', alt: 'A rack of dumbbells in a gym',
        },
      ],
    },
    faq: [
      ['Can I post exercise videos for anyone to follow?', 'Yes, as general advice. Say who it’s for, who should skip it and when to stop. Don’t suggest it replaces being seen.'],
      ['A patient wants to be my friend on Facebook. Should I accept?', 'The HCPC suggests saying no. If you need to reply, use a work channel such as your work email.'],
      ['Can I say I treat sciatica or a frozen shoulder?', 'Neither is named on the ASA’s page for physiotherapy, so hold strong evidence before you make the claim, or ask its free Copy Advice team first.'],
    ],
  },
  {
    slug: 'hotels',
    group: 'Leisure and events',
    one: 'a hotel',
    also: ['spa hotel', 'boutique hotel', 'inn', 'country house hotel', 'serviced apartments'],
    related: ['bnbs-and-holiday-lets', 'wedding-venues'],
    checked: '23/12/2026',
    name: 'Hotels',
    short: 'Rooms, dinner, gift vouchers and honest “from” prices.',
    title: 'Social media for hotels: what to post | Kanosena',
    description:
      'Six in ten UK adults won’t book a hotel that looks dirty or dated online. What to post through 2027, and the rules on “from” prices and visitor levies.',
    h1Html: '<span class="hl">Social media</span> for hotels',
    lede:
      'People look you up before they book, even when they found you somewhere else. Recent, honest pictures answer the question they won’t ask out loud: is it clean, and does it still look like that?',
    ideasIntro: 'What a guest would text home about.',
    ideas: [
      ['The room you’ll really get', 'Your most booked room type, photographed this month in daylight.'],
      ['Freshly done', 'New carpets, new mattresses or a repainted landing.'],
      ['An evening here', 'What’s for dinner, where to sit and when the kitchen closes.'],
      ['Without a car', 'The nearest station, the taxi firm and the walk with a suitcase.'],
      ['Come for the afternoon', 'Tea, a treatment or a swim, for people who live nearby.'],
      ['A night you still have', 'A room that’s free, on which date, at what full price.'],
    ],
    year: [
      ['January', 'The best month for “spa hotels”. Quiet weeks need filling too.'],
      ['March', 'Mothering Sunday is the 7th, and Easter Sunday the 28th.'],
      ['May and June', 'Weddings, walkers and half term, from 31 May to 4 June in most of England.'],
      ['August', 'Last-minute searches peak. Post the rooms you have left.'],
      ['September', 'People start looking for Christmas breaks.'],
      ['November and December', 'Gift vouchers. December searches are over three times the usual.'],
    ],
    rules: [
      {
        h: '“From” means plenty of rooms',
        p: 'In November 2025 the ASA told Travelodge that ads saying “From £25” were misleading, because the price could only be booked for one night. If a price is for certain dates, say which.',
        src: ['Travelodge ruling, November 2025 (ASA)', 'https://www.asa.org.uk/rulings/travelodge-hotels-ltd-a25-1296970-travelodge-hotels-ltd.html'],
      },
      {
        h: 'Show the whole price',
        p: 'Include VAT and any charge guests can’t avoid, such as a resort or cleaning fee. Adding it at the last step isn’t enough.',
        src: fullPrices,
      },
      {
        h: 'Scotland’s visitor levies',
        p: 'Edinburgh charges 5% of the room cost before VAT, for up to five nights in a row. Glasgow’s 5% starts with stays from 25 January 2027. Aberdeen, Stirling and West Dunbartonshire follow later in the year. Count it in the prices you post.',
        src: ['Visitor levy summary (City of Edinburgh Council)', 'https://www.edinburgh.gov.uk/visitor-levy-summary'],
        src2: ['Visitor levies in Scotland (VisitScotland)', 'https://visitscotland.org/tourism-events-industry/visitor-levy'],
        src3: fullPrices,
      },
      {
        h: 'Wales: register, then check your council',
        p: 'Places to stay in Wales have to register by 31 March 2027, whether or not their council charges a levy. Cardiff’s covers new bookings for stays from 1 April 2027. If you pass it on, it belongs in the total price.',
        src: ['Steps for accommodation providers (Welsh Government)', 'https://www.gov.wales/visitor-levy-accommodation-providers-steps'],
        src2: ['Visitor levy in Wales (Welsh Government)', 'https://www.gov.wales/visitor-levy-wales'],
        src3: fullPrices,
      },
      {
        h: 'Only the stars you hold now',
        p: 'Don’t show a rating or a quality mark that’s out of date or was never yours. In 2019 the ASA ruled against a hotel that showed four AA stars with no proof it had them.',
        src: ['Unfair trading practices (VisitBritain)', 'https://www.visitbritain.org/business-advice/unfair-trading-practices'],
        src2: ['The Snooty Fox ruling, January 2019 (ASA)', 'https://www.asa.org.uk/rulings/the-snooty-fox-a18-464459.html'],
      },
    ],
    example: {
      label: 'Example country hotel',
      cards: [
        {
          day: 1, time: '10:00', channel: 'instagram',
          cp: 'Room 6 has a new mattress, and the lamp is finally on the side you can reach from bed. Ask for it by number when you book.',
          photo: 'bed-and-furniture-shops-2', alt: 'A made-up wooden bed beside a chair and a lamp',
        },
        {
          day: 3, time: '14:00', channel: 'facebook',
          cp: 'You don’t have to stay the night to come for scones. We serve them every afternoon in the lounge. Ring first if there are more than six of you.',
          photo: 'care-homes-3', alt: 'Three scones on a wooden board',
        },
        {
          day: 6, time: '17:30', channel: 'facebook',
          cp: 'Arriving late? Tell us roughly when and there’ll be someone at the desk. We can keep a sandwich back too.',
          photo: 'branch', alt: 'A wooden reception desk with two pot plants',
        },
      ],
    },
    faq: [
      ['Should I say how many rooms are left?', 'Only if it’s true at that moment, and take it down when it stops being true. Don’t hint that rooms are running out when they aren’t.'],
      ['Can I repost a guest’s photo?', 'Ask first and credit them. They own the picture, even if your hotel is in it.'],
      ['How should I answer a bad review?', 'Thank them, say what you’ve changed and stop there. The next guest is reading your tone more than the complaint.'],
    ],
  },
  {
    slug: 'artists-and-makers',
    group: 'Food, shops and beauty',
    one: 'an artist or maker',
    also: ['artist', 'illustrator', 'watercolour', 'potter', 'jeweller', 'jewellery maker', 'craft business', 'printmaker', 'handmade'],
    related: ['independent-shops', 'photographers-and-weddings'],
    checked: '23/12/2026',
    name: 'Artists and makers',
    short: 'Commissions, fairs and the work on your bench.',
    title: 'Social media for artists and makers | Kanosena',
    description:
      'About half of UK artists in a 2025 survey sold through their own social media. What to post, how to take commissions, and the rules on hallmarks and toys.',
    h1Html: '<span class="hl">Social media</span> for artists and makers',
    lede:
      'You’d rather be making. So let the making do the talking: one photo of the bench, one line about the piece, and a clear way to buy it or ask for one like it.',
    ideasIntro: 'Everything here is already in the studio.',
    ideas: [
      ['On the bench', 'The piece halfway through, and what you’ll do to it next.'],
      ['How big is it, really?', 'Next to a mug, a hand or a door frame.'],
      ['For sale today', 'The size, the materials, the price with postage, and how to buy.'],
      ['How a commission works', 'What you need to know, how long it takes and when you’re paid.'],
      ['Where to find me', 'The fair, the stand number and whether you take cards.'],
      ['The one that went wrong', 'A cracked glaze or a crooked print, and what you learned.'],
    ],
    year: [
      ['January', 'People look for original art. Open your commission list.'],
      ['March', 'Mothering Sunday is the 7th. Post last orders early.'],
      ['May to August', 'Open studios and outdoor fairs.'],
      ['September', 'Book your winter stalls, and photograph your stock.'],
      ['November', 'The busiest month for “craft fairs near me”.'],
      ['December', 'Last posting dates, then what’s ready to collect.'],
    ],
    rules: [
      {
        h: 'The copyright stays yours',
        p: 'When someone commissions a piece, you keep the copyright unless you agree in writing to hand it over. Tell customers what they’re buying, and ask before you post a piece with their family or home in it.',
        src: whoOwnsCopyright,
      },
      {
        h: 'Gold, silver, platinum and palladium',
        p: 'It’s an offence to describe a piece as one of these if it should be hallmarked and isn’t. Very light pieces are exempt: under 7.78g for silver, 1g for gold or palladium, and 0.5g for platinum. Show the dealer’s notice on your website.',
        src: ['Selling precious metal online (British Hallmarking Council)', 'https://assets.publishing.service.gov.uk/media/5a75a95f40f0b67f59fcea09/BHC-guidance-selling-articles-of-precious-metal-on-the-internet.pdf'],
      },
      {
        h: 'If a child might play with it',
        p: 'Something made for under-14s to play with is a toy, even if you sew it at home. It has to meet the safety rules and carry the right mark, your name and your address.',
        src: ['Toys (Business Companion)', 'https://www.businesscompanion.info/en/quick-guides/product-safety/toys'],
      },
      {
        h: 'Orders from a distance can come back',
        p: 'Someone who buys online, by post or by phone has 14 days after it arrives to change their mind. Pieces that are personalised or made to their own design are different, unless they’re faulty. Making your usual design to order doesn’t count.',
        src: acceptingReturns,
      },
      {
        h: 'Show the thing itself',
        p: 'A picture is a claim about what you’re selling. If software or AI has made the piece look better than it is, a small note won’t put that right.',
        src: ['Generative AI in ads (ASA)', 'https://www.asa.org.uk/advice-online/use-of-generative-artificial-intelligence-ai.html'],
      },
    ],
    example: {
      label: 'Example pottery studio',
      cards: [
        {
          day: 1, time: '12:15', channel: 'instagram',
          cp: 'A whole shelf from the same bag of clay, and no two mugs the same height. If you’d like a matching pair, tell me and I’ll throw them together.',
          photo: 'mugs', alt: 'Stoneware mugs on a shelf',
        },
        {
          day: 3, time: '18:45', channel: 'instagram',
          cp: 'Tidied the workshop wall instead of answering emails. Yours is next, I promise.',
          photo: 'insurance-brokers-3', alt: 'Rows of hand tools on a workshop wall',
        },
        {
          day: 5, time: '10:00', channel: 'facebook',
          cp: 'I wrap every order myself. Send me the name for the tag and I’ll write it by hand.',
          photo: 'wrap', alt: 'Hands tying a black ribbon round a wrapped present',
        },
      ],
    },
    faq: [
      ['Should I put prices in my posts?', 'Yes, if it’s for sale. Give the full price with any charge people can’t avoid. For commissions, say what changes the cost and how to ask for a quote.'],
      ['What if someone copies my work?', 'Keep dated photos of your sketches and stages. They help show it’s yours. The Intellectual Property Office explains your options.'],
      ['Do I need to be on every channel?', 'No. Pick the one you’ll keep up. A website and an email list also give buyers somewhere to find you that isn’t up to an algorithm.'],
    ],
  },
  {
    slug: 'authors',
    group: 'Leisure and events',
    one: 'an author',
    also: ['writer', 'self-published author', 'novelist', 'children’s author', 'book marketing', 'poet'],
    related: ['artists-and-makers', 'tutors'],
    checked: '23/12/2026',
    name: 'Authors',
    short: 'Launches, signings, free copies and honest reviews.',
    title: 'Social media for authors: what to post | Kanosena',
    description:
      'Three in ten UK book buys are on impulse. What an author can post between launches, when readers look for books, and the rules on free copies and reviews.',
    h1Html: '<span class="hl">Social media</span> for authors',
    lede:
      'A launch lasts a week. The book is for sale for years. Post like someone who loves books, and mention your own often enough that people know you wrote one.',
    ideasIntro: 'For the months when nothing’s being published.',
    ideas: [
      ['The first line', 'Just the line, and where it came from.'],
      ['If you liked this', 'Another author’s book, and the thing it has in common with yours.'],
      ['A question I get asked', 'From a reader, a school visit or your mum.'],
      ['What I looked up', 'The oddest fact you checked this week for chapter nine.'],
      ['Signed copies', 'Which bookshop has them, and how to order one.'],
      ['Cut from the book', 'A paragraph you loved and took out.'],
    ],
    year: [
      ['February', 'Families prepare for World Book Day on 4 March.'],
      ['March', 'World Book Day, then a quieter month to plan visits.'],
      ['June and July', 'Summer reading. Searches for it peak in July.'],
      ['September', 'New books crowd the shops. Tell people where to find yours.'],
      ['November', 'The top month for “new books”. Offer signed copies.'],
      ['December', 'Books as presents, then books for the quiet week after.'],
    ],
    yearSrc: [['World Book Day 2027 (National Literacy Trust)', 'https://literacytrust.org.uk/news/celebrating-world-book-day/']],
    rules: [
      {
        h: 'Never buy or swap reviews in secret',
        p: 'Fake reviews are banned, and so are reviews that hide a reward. That covers paying for stars, and reviews by people who haven’t read the book. If you reward someone for an honest review, it has to say so. We’d ask friends and family not to post one.',
        src: fakeReviews,
      },
      {
        h: 'A free copy counts as payment',
        p: 'If you send books to people who post about them, their posts need a clear label such as “Ad”, even if you didn’t ask for a kind word. You share the job of making sure it’s there.',
        src: brandEndorsements,
      },
      {
        h: 'Quote reviewers fairly',
        p: 'Get permission to use a reader’s words, keep proof they’re real, and don’t cut them so they say something else. Published reviews can normally be quoted, if you quote them accurately.',
        src: ['Guide to testimonials and endorsements (ASA)', 'https://www.asa.org.uk/news/avoiding-fake-views-a-guide-to-testimonials-and-endorsements.html'],
      },
      {
        h: 'Say which list',
        p: 'You need proof for any claim readers would take as fact. If you call the book a bestseller, name the chart, the category and the date.',
        src: ['Misleading advertising (ASA)', 'https://www.asa.org.uk/advice-online/misleading-advertising.html'],
      },
      {
        h: 'The cover may not be yours to change',
        p: 'The illustrator or designer usually owns their work unless a contract says otherwise. Check before you crop it, animate it or print it on a mug.',
        src: whoOwnsCopyright,
      },
    ],
    example: {
      label: 'Example crime writer',
      cards: [
        {
          day: 0, time: '08:30', channel: 'instagram',
          cp: 'Chapter nine. I’ve worked out who did it. Now I have to go back and hide it.',
          photo: 'therapists-and-counsellors-3', alt: 'An open notebook and a mug beside a laptop',
        },
        {
          day: 3, time: '13:00', channel: 'facebook',
          cp: 'Ask for my books at your library. If they don’t have one, ask if they can get it. Borrowing is free, and authors who’ve registered get a small payment each time.',
          photo: 'library', alt: 'Inside a library reading room',
        },
        {
          day: 5, time: '17:00', channel: 'instagram',
          cp: 'Page or audiobook? I read with my ears when I’m cooking and with my eyes when I’m not. Tell me what you’re on now.',
          photo: 'audiologists-2', alt: 'Pink headphones on a stack of books',
        },
      ],
    },
    faq: [
      ['How often should I mention my own book?', 'There’s no proven number. Try one post in four and see how people respond. The rest can be about reading, writing and other people’s books.'],
      ['Do I need to be on TikTok?', 'Only if you enjoy it. In a 2022 UK survey of people aged 14 to 25, friends and bookshops came ahead of any app. We’re still working on TikTok, so you’d post there yourself.'],
      ['Can I post pages from my own book?', 'Check your contract first if you have a publisher. They may control how much can be shared. If you publish yourself, it’s up to you.'],
    ],
  },
  {
    slug: 'theatres',
    group: 'Leisure and events',
    one: 'a theatre',
    also: ['theatre', 'arts centre', 'arts venue', 'drama group', 'amateur dramatics', 'panto', 'touring company', 'comedy club'],
    related: ['visitor-attractions', 'musicians-and-bands'],
    checked: '23/12/2026',
    name: 'Theatres and arts venues',
    short: 'Tickets, panto season and who can film the show.',
    title: 'Social media for theatres and arts venues | Kanosena',
    description:
      'What a UK theatre or arts centre can post to help seats fill, when panto searches begin in 2027, and the rules on ticket prices, filming and quotes.',
    h1Html: '<span class="hl">Social media</span> for theatres and arts venues',
    lede:
      'Someone’s wondering what to do on Friday. Tell them what the show’s like, what it costs, when it ends and how to get home. The poster can’t do all that.',
    ideasIntro: 'For people who’ve never been, as well as the regulars.',
    ideas: [
      ['What’s it like?', 'Two plain sentences, the length and who might not enjoy it.'],
      ['Still seats for tonight', 'How many, where and the full price.'],
      ['Before the doors open', 'The set going up, the prop table or the lighting desk.'],
      ['Your first visit', 'What to wear (anything), when to clap and where the loos are.'],
      ['Access, properly explained', 'Captioned and relaxed dates, step-free seats and how to book them.'],
      ['The last bus', 'When the show ends and how people get home.'],
    ],
    year: [
      ['January', 'Announce the spring season while people have empty diaries.'],
      ['May', 'Searches for “what’s on near me” climb for half term.'],
      ['August', 'The top month for “what’s on near me”. Edinburgh’s Fringe is planned for 6 to 30 August.'],
      ['September', 'Panto searches start to rise. Get your dates out.'],
      ['November', 'Panto searches run at about three times the yearly average.'],
      ['December', 'The peak for panto and for theatre tickets. Post what’s left each day.'],
    ],
    yearSrc: [['2027 Fringe dates (Chortle)', 'https://www.chortle.co.uk/news/2026/09/02/61543/edinburgh_fringe_rejects_calls_to_bring_2027_event_earlier']],
    rules: [
      {
        h: 'Put the booking fee in the price',
        p: 'If everyone has to pay it, it goes in the price you post. If it can’t be worked out in advance, say there’s a fee and how it’s calculated. You can’t add a charge for paying by card.',
        src: ticketPrices,
      },
      {
        h: 'Tickets “from”',
        p: 'A good share of the seats has to be on sale at that price, fees included. Two seats behind a pillar don’t count.',
        src: ticketPrices,
      },
      {
        h: 'Ask before you film the show',
        p: 'The licence to perform a play may not let you record it. Concord, for one, wants written permission for any recording, whatever it’s for. Check with your own licence holder before you post a clip.',
        src: ['Can I videotape my production? (Concord Theatricals)', 'https://help.concordtheatricals.co.uk/knowledge-base/can-i-videotape-my-production/'],
      },
      {
        h: 'Quote the critic fairly',
        p: '“A triumph” isn’t fair if the review said “a triumph of hope over talent”. Keep the full review, and don’t change its meaning.',
        src: ['Guide to testimonials and endorsements (ASA)', 'https://www.asa.org.uk/news/avoiding-fake-views-a-guide-to-testimonials-and-endorsements.html'],
      },
      {
        h: 'Children on stage',
        p: 'Children in a show with a paying audience may need a licence from their council. A licence to perform isn’t permission to post, so ask families about photos separately.',
        src: ['Performance licences for children (GOV.UK)', 'https://www.gov.uk/child-employment/performance-licences-for-children'],
        src2: childPhotos,
      },
    ],
    example: {
      label: 'Example town theatre',
      cards: [
        {
          day: 1, time: '11:00', channel: 'instagram',
          cp: 'Our stage manager’s toolbox is older than most of the cast. It’s been to every show we’ve put on, and it’s never missed a cue.',
          photo: 'visitor-attractions-1', alt: 'A battered green metal toolbox with a sagging lid',
        },
        {
          day: 3, time: '12:30', channel: 'facebook',
          cp: 'Never been? Come in through the arches and turn left for the box office. Wear what you like. If you’re late, we’ll let you in at a quiet moment.',
          photo: 'visitor-attractions-2', alt: 'A red brick building with arched stone doorways',
        },
        {
          day: 5, time: '10:15', channel: 'facebook',
          cp: 'Stuck for a present? Our vouchers work for any show, and they fit in a card. Ask at the box office.',
          photo: 'voucher', alt: 'A blank card and envelope beside two white roses',
        },
      ],
    },
    faq: [
      ['Can the audience film the curtain call?', 'It’s up to you and your licence. If you’re allowed to say yes, tell people when and ask them to tag you. If not, say so kindly before the start.'],
      ['Should we post when a show isn’t selling?', 'Yes, with facts. Say what it’s about, who it’s for and which nights have room. Don’t say it’s nearly full if it isn’t.'],
      ['Who should be in rehearsal photos?', 'Only people who’ve agreed. Ask the cast and crew at the start, and check with the director before you give away a costume or a twist.'],
    ],
  },
  {
    slug: 'musicians-and-bands',
    group: 'Leisure and events',
    one: 'a musician or band',
    also: ['musician', 'band', 'singer', 'wedding band', 'wedding singer', 'DJ', 'music promotion', 'music venue', 'choir'],
    related: ['theatres', 'photographers-and-weddings'],
    checked: '23/12/2026',
    name: 'Musicians and bands',
    short: 'Gigs, new songs and what you’re allowed to post.',
    title: 'Social media for musicians and bands | Kanosena',
    description:
      'Four in five fans in a 2025 survey find gigs through artist or venue pages. What to post, when to start in 2027, and the rules on tickets, clips and photos.',
    h1Html: '<span class="hl">Social media</span> for musicians and bands',
    lede:
      'The people who like you want to know two things: when you’re next playing, and whether there’s anything new. Keep those two up to date and the rest is a bonus.',
    ideasIntro: 'You don’t need a big release to have something to say.',
    ideas: [
      ['Next gig, all the details', 'The town, the door time, your stage time and the price.'],
      ['Thirty seconds from the room', 'A song played live, close up, with decent sound.'],
      ['Where that lyric came from', 'The bus, the row or the phone note.'],
      ['Who else is on', 'Tag the support, the venue and the sound engineer.'],
      ['Hire us', 'What you play, how long for, how far you’ll drive and what you need.'],
      ['Thank you, town', 'One good moment from last night, posted the next morning.'],
    ],
    year: [
      ['January', 'Couples search for wedding bands and singers. Independent Venue Week is 25 to 31 January.'],
      ['March and April', 'Announce summer dates, and send your festival clips.'],
      ['June', 'The top month for “music festivals”, and “gigs near me” climbs.'],
      ['July and August', 'Searches for “live music near me” are at their highest. Post where you’re playing.'],
      ['September', 'Autumn tours, and students in new towns.'],
      ['November and December', 'Parties and carol concerts. Say which dates you still have.'],
    ],
    yearSrc: [['Independent Venue Week 2027 (Music Week)', 'https://www.musicweek.com/live/read/independent-venue-week-2027-extends-sign-up-deadline/095666']],
    rules: [
      {
        h: 'Fees go in the ticket price',
        p: 'When you post a price for your own gig, include any booking fee that everyone pays. If tickets start “from” a price, plenty of them have to be on sale at it.',
        src: ticketPrices,
      },
      {
        h: 'Live clips are safer than full tracks',
        p: 'Instagram’s guidance, from 2020, allows filming a band playing live. The more full-length recorded songs in a video, the more likely it is to be limited. It suggests shorter clips, with something to watch.',
        src: ['Music in video: guidelines (Instagram)', 'https://about.instagram.com/blog/announcements/updates-and-guidelines-for-including-music-in-video'],
      },
      {
        h: 'The photographer owns the photo',
        p: 'Paying for pictures of your gig doesn’t give you the copyright, unless your agreement says so in writing. Settle where you can use them before the night, and credit the person.',
        src: whoOwnsCopyright,
      },
      {
        h: 'Don’t pay for praise',
        p: 'Reviews that hide a reward are banned. If you give someone free tickets or money to post about you, the post has to be labelled as an ad.',
        src: fakeReviews,
        src2: brandEndorsements,
      },
      {
        h: 'Tell people about age limits',
        p: 'If it’s 18 and over, or children need an adult with them, say so in the post. It saves a sad family at the door.',
      },
    ],
    example: {
      label: 'Example folk duo',
      cards: [
        {
          day: 1, time: '20:00', channel: 'instagram',
          cp: 'Second verse, third attempt. If you’ve got a good rhyme for “harbour”, we’re listening.',
          photo: 'notebook', alt: 'An open notebook and a fountain pen',
        },
        {
          day: 4, time: '17:15', channel: 'facebook',
          cp: 'We’re playing in the café tonight. Doors at seven, first song at half past. It’s free, and there’s a hat at the end.',
          photo: 'evening', alt: 'Café windows glowing at night, with tables outside',
        },
        {
          day: 6, time: '11:30', channel: 'instagram',
          cp: 'Two guitars, one amp, a bag of cables and somebody’s packed lunch. It all goes on the back seat if you load it in the right order.',
          photo: 'car-dealers-2', alt: 'The back seat of a car, seen through the open door',
        },
      ],
    },
    faq: [
      ['Can we post a cover version?', 'The song belongs to its writers, even when the playing is yours. The big apps have their own licences for a lot of music, but not everything. Check the app’s music rules, and PRS for Music if it’s going on your own website.'],
      ['Should we post every gig separately?', 'Yes, at least once each. People look for their own town. A poster with twenty dates is hard to read on a phone.'],
      ['Is there a legal cap on resale prices yet?', 'Not when we checked in December 2026. A bill to limit them started in the House of Lords that month, with its first debate listed for 12 January 2027. For now, tell fans where the official tickets are.'],
    ],
  },
  {
    slug: 'private-clinics',
    group: 'Health, care and pets',
    one: 'a private clinic',
    also: ['private GP', 'doctor', 'consultant', 'health clinic', 'private hospital', 'medical centre', 'health screening', 'healthcare'],
    related: ['aesthetic-clinics', 'physiotherapists'],
    checked: '23/12/2026',
    name: 'Private clinics and GPs',
    short: 'Prices, waiting times and what you can’t advertise.',
    title: 'Social media for private clinics and GPs | Kanosena',
    description:
      'Only 41% of people say they’re familiar with what private care costs. What a UK clinic can post, and the GMC, CQC and ASA rules on medicines and patients.',
    h1Html: '<span class="hl">Social media</span> for private clinics and GPs',
    lede:
      'People come to you worried, and often new to paying. Tell them who they’ll see, what it costs and what happens next, as calmly as you would in the room.',
    ideasIntro: 'Everything here is safe to say in a waiting room.',
    ideas: [
      ['What it costs', 'The consultation, the usual tests and what’s extra.'],
      ['How soon can I be seen?', 'This week’s real answer, and what to do if it’s urgent.'],
      ['Meet the doctor', 'Their name, their specialty and where they trained.'],
      ['Before you come', 'What to bring, whether to eat and how long to allow.'],
      ['Back to your NHS GP', 'What you’ll send them, and what they may or may not take on.'],
      ['When not to book', 'The symptoms that need 999, 111 or A&E.'],
    ],
    year: [
      ['January', 'The strongest month for “health check”. Say who a check suits, and who it doesn’t.'],
      ['March', 'Before holidays: travel health appointments, and how early to come.'],
      ['June', 'Skin and sun. Say what a mole check includes.'],
      ['September', 'Autumn appointments, and how to book.'],
      ['November', 'Winter hours, and where to go when you’re shut.'],
      ['December', 'Fewer people look for scans. Get your January posts ready.'],
    ],
    rules: [
      {
        h: 'No prescription medicines, even by hint',
        p: 'You can’t advertise them to the public. On social media the ASA counts pictures, hashtags and nicknames. You can offer a consultation for a condition, if the medicine isn’t named or suggested.',
        src: ['Prescription-only medicines (ASA)', 'https://www.asa.org.uk/advice-online/healthcare-prescription-only-medicine.html'],
        src2: ['Weight control and prescription medicines (ASA)', 'https://www.asa.org.uk/advice-online/weight-control-prescription-only-medicines.html'],
      },
      {
        h: 'Doctors: say who you are, and what you gain',
        p: 'If you write about health as a doctor, the GMC says you should usually give your name. Be open about any interest that could affect what you recommend.',
        src: doctorsOnline,
      },
      {
        h: 'Small details can identify a patient',
        p: 'The GMC says you mustn’t share anything that identifies a patient without their explicit consent. Harmless details can add up, so an unnamed “interesting case” can still give someone away.',
        src: doctorsOnline,
      },
      {
        h: 'In England, link to your CQC rating',
        p: 'If the CQC has rated you, your website must show the latest rating, the date it was given and a link to it. The rule is about websites, but it makes sense for your posts to match.',
        src: ['Regulation 20A: display of assessments (CQC)', 'https://www.cqc.org.uk/guidance-regulation/providers/regulations-service-providers-and-managers/health-social-care-act/regulation-20a'],
      },
      {
        h: 'Give the full price',
        p: 'If every new patient pays a registration fee, add it in. If the cost depends on tests, explain how people can work it out.',
        src: fullPrices,
      },
    ],
    example: {
      label: 'Example private GP clinic',
      cards: [
        {
          day: 0, time: '08:00', channel: 'facebook',
          cp: 'You don’t need to know what’s wrong before you book. Tell reception what’s worrying you and how long it’s been going on. That’s enough.',
          photo: 'reception', alt: 'A bright reception with blue chairs',
        },
        {
          day: 2, time: '12:45', channel: 'instagram',
          cp: 'Bring a list. Your medicines, your questions and anyone you’d like us to write to. It makes a short appointment feel longer.',
          photo: 'pharmacies-2', alt: 'A small consulting room with a desk and two chairs',
        },
        {
          day: 4, time: '16:30', channel: 'facebook',
          cp: 'Chest pain, a drooping face or trouble breathing? Don’t message us. Call 999.',
          photo: 'it-support-1', alt: 'A black desk phone in an office',
        },
      ],
    },
    faq: [
      ['A patient has messaged us about their symptoms. What do we do?', 'Don’t advise in the messages. Point them to the right place: your booking line, their GP, 111, or 999 if it’s an emergency. In Northern Ireland it’s the GP out-of-hours service instead of 111.'],
      ['Can we mention weight-loss injections?', 'No. The ASA has ruled that the words “weight loss injections” and “skinny jab” promote a prescription medicine, with no brand named. A consultation for weight loss may be fine, if nothing in the post or the page it links to points to a medicine.'],
      ['Can we compare ourselves with NHS waiting times?', 'Only with current figures for your area and the same treatment, and a link to where they came from. Don’t use fear to sell.'],
    ],
  },
  {
    slug: 'wedding-venues',
    group: 'Leisure and events',
    one: 'a wedding venue',
    also: ['wedding venue', 'barn wedding', 'function room', 'party venue', 'country house', 'event venue'],
    related: ['hotels', 'photographers-and-weddings'],
    checked: '23/12/2026',
    name: 'Wedding venues',
    short: 'Free dates, full prices and fair deposits.',
    title: 'Social media for wedding venues | Kanosena',
    description:
      'Most couples book within four weeks of first contact. What a UK wedding venue can post, when to start in 2027, and the rules on prices and deposits.',
    h1Html: '<span class="hl">Social media</span> for wedding venues',
    lede:
      'Couples decide quickly once they’ve found you, and many want a price before they’ll write. Put your dates and your full costs where they can see them, then show the place on an ordinary day.',
    ideasIntro: 'Answers couples want before they fill in a form.',
    ideas: [
      ['What it costs for sixty', 'A real example, with the VAT, the staff and the chairs in it.'],
      ['Dates still free', 'Next year’s Fridays, Sundays and winter Saturdays.'],
      ['When it rains', 'Where the ceremony goes, where people stand and who has umbrellas.'],
      ['Sat at the back', 'The view from the worst seat in the room.'],
      ['Who you can bring', 'Your own caterer, your own band, the dog.'],
      ['The hour before', 'Tables laid, nobody there yet.'],
    ],
    year: [
      ['January', 'The first big month for “wedding venues near me”. Have your prices ready.'],
      ['February', 'Follow up wedding fairs, and show the place in winter.'],
      ['May', 'Weddings pick up. Ask each couple about photos before the day.'],
      ['August', 'The most popular month to marry, and a second rise in searches.'],
      ['September', 'Autumn wedding fairs. Searches for barns are up too.'],
      ['December', 'Quiet for searches. Get January’s posts and open day ready.'],
    ],
    yearSrc: [weddingReport],
    rules: [
      {
        h: 'A price that’s the whole price',
        p: 'Include VAT and anything a couple can’t say no to, such as a service charge or a set cleaning fee. If it depends on numbers, show how to work it out, right beside the price.',
        src: fullPrices,
      },
      {
        h: 'Keep the deposit small',
        p: 'The CMA’s advice, from 2016, is that a deposit should be no more than a small part of the total. Charges for cancelling should go up in steps and cover what you’re likely to lose. Don’t post “non-refundable” as if that settles it.',
        src: ['Wedding venues advised to play fair (CMA)', 'https://www.gov.uk/government/news/wedding-venues-advised-to-play-fair'],
      },
      {
        h: 'Say “legal ceremony” only if you’re approved',
        p: 'In England and Wales, a civil wedding has to be at a register office or a venue the council has approved, and can’t include anything religious. If yours is symbolic, say couples need to do the legal part elsewhere. Scotland and Northern Ireland have their own rules.',
        src: ['Plan your ceremony (GOV.UK)', 'https://www.gov.uk/marriages-civil-partnerships/plan-your-ceremony'],
      },
      {
        h: 'Two people to ask about a photo',
        p: 'The photographer usually owns the picture, even though the couple paid for it. Get a yes from the photographer to use it, and a yes from the couple to be in it.',
        src: whoOwnsCopyright,
      },
    ],
    example: {
      label: 'Example barn venue',
      cards: [
        {
          day: 0, time: '19:00', channel: 'instagram',
          cp: 'One long table instead of ten round ones. It seats fewer people, and everybody ends up talking to someone new.',
          photo: 'table', alt: 'A long wedding table under strings of lights',
        },
        {
          day: 2, time: '12:00', channel: 'facebook',
          cp: 'If it’s wet, you’ll marry in the house and have your photos by the borders when it stops. We’ll make that call with you on the morning.',
          photo: 'lawn', alt: 'A lawn and flower borders in front of a brick house',
        },
        {
          day: 6, time: '10:30', channel: 'instagram',
          cp: 'Confetti’s fine here, as long as it’s real petals. The birds and our gardener both thank you.',
          photo: 'guests', alt: 'A wedding couple under confetti, seen from behind',
        },
      ],
    },
    faq: [
      ['Should we put prices online?', 'We would. In Bridebook’s 2026 report, 88% of younger couples expected to find prices without having to get in touch.'],
      ['How soon should we reply to an enquiry?', 'The same day if you can. Four in five couples in that report had booked within four weeks of first contact.'],
      ['Can we show a styled shoot?', 'Yes, but say it’s a styled shoot, credit everyone and don’t let it look like a real couple’s day.'],
    ],
  },
  {
    slug: 'clothing-brands',
    group: 'Food, shops and beauty',
    one: 'a clothing brand or boutique',
    also: ['fashion', 'boutique', 'clothes shop', 'fashion brand', 'childrenswear', 'vintage shop', 'shoe shop'],
    related: ['independent-shops', 'artists-and-makers'],
    checked: '23/12/2026',
    name: 'Clothing brands and boutiques',
    short: 'Fit, fabric, returns and what “sustainable” means.',
    title: 'Social media for clothing brands and boutiques | Kanosena',
    description:
      'Over half of UK adults say social media sways the clothes they buy. What to post about fit and fabric, and the rules on green claims, gifts and returns.',
    h1Html: '<span class="hl">Social media</span> for clothing brands and boutiques',
    lede:
      'A photo makes someone want it. The size, the length and the feel of the cloth decide whether they keep it. Post both, so people know what they’re ordering.',
    ideasIntro: 'What a customer would ask in the changing room.',
    ideas: [
      ['How it really fits', 'The same dress on three people, with their height and size.'],
      ['Feel this', 'What it’s made of, how heavy it is and whether it creases.'],
      ['Three ways to wear it', 'With things people already own.'],
      ['Wash it like this', 'How to keep a jumper going for years.'],
      ['Back in your size', 'Which one, which sizes and how many.'],
      ['Who made it', 'The workshop, the town and what you know for certain.'],
    ],
    year: [
      ['January', 'Clear what’s left at honest reductions.'],
      ['March', 'Wedding guests start to look. Show lengths and shoes.'],
      ['May and June', 'Peak for linen and summer dresses.'],
      ['August', 'The best month for “boutiques near me”. Say when you’re open.'],
      ['September', 'Coats come early. Post them before it’s cold.'],
      ['November', 'Party dresses, every year. Say your last order date.'],
    ],
    rules: [
      {
        h: 'Drop “sustainable” and “eco-friendly”',
        p: 'The CMA’s guidance for fashion says words like these are likely to mislead, because nobody can tell what they mean. Say what’s true of the garment instead, and keep the proof.',
        src: ['Green claims in fashion (CMA)', 'https://www.gov.uk/government/publications/complying-with-consumer-law-when-making-environmental-claims-in-the-fashion-retail-sector/complying-with-consumer-law-when-making-environmental-claims-in-the-fashion-retail-sector'],
      },
      {
        h: 'Give the percentage',
        p: 'Don’t call a shirt “recycled” or “organic” if only some of the cloth is. Write the figure, such as “60% recycled polyester”. Buttons, zips and thread don’t usually count.',
        src: ['Green claims in fashion (CMA)', 'https://www.gov.uk/government/publications/complying-with-consumer-law-when-making-environmental-claims-in-the-fashion-retail-sector/complying-with-consumer-law-when-making-environmental-claims-in-the-fashion-retail-sector'],
      },
      {
        h: 'Gifted clothes need an “Ad” label',
        p: 'A free jacket is payment, even if you didn’t ask for a post. When someone you’ve gifted shows it off, the label has to be clear and easy to see. If you spot one without it, act.',
        src: brandEndorsements,
      },
      {
        h: 'Was it ever that price?',
        p: 'A crossed-out price has to be what you really sold it for. Don’t start at a high price only so you can cut it.',
        src: savingsClaims,
      },
      {
        h: 'Fourteen days to change their mind',
        p: 'That’s the law for things bought online, by phone or by post, and people don’t have to give a reason. There are exceptions, such as underwear with the seal broken. In your shop it’s your own policy, unless the item’s faulty. Say which applies.',
        src: acceptingReturns,
      },
    ],
    example: {
      label: 'Example boutique',
      cards: [
        {
          day: 1, time: '08:15', channel: 'instagram',
          cp: 'Roll, don’t fold. These came out of a suitcase after a long weekend and went straight on.',
          photo: 'travel-agents-1', alt: 'Rolled clothes in bright colours in an open suitcase',
        },
        {
          day: 3, time: '19:15', channel: 'instagram',
          cp: 'Not sure of your size? Measure something you love that already fits, and send us the numbers. We’ll check them against ours.',
          photo: 'kitchen-and-bathroom-showrooms-2', alt: 'A tape measure beside a notebook and pencil',
        },
        {
          day: 5, time: '09:30', channel: 'facebook',
          cp: 'We can put something by for you until closing time tomorrow. Message us the item and your size, and it’ll be in a bag with your name on.',
          photo: 'pharmacies-3', alt: 'A plain brown paper bag on a marble counter',
        },
      ],
    },
    faq: [
      ['Can I use my supplier’s photos?', 'Check they’ve said you can. Your own pictures, on people your customers recognise as ordinary, also answer the question about fit.'],
      ['Can I share a customer’s outfit photo?', 'Ask first, and keep the reply. If you gave them the clothes or a discount for posting, it needs an ad label as well.'],
      ['Should I edit photos of models?', 'Fix the light, not the body or the garment. If the picture makes it look longer, brighter or better fitting than it is, it could mislead people.'],
    ],
  },
];

export const professionResearch = {
  'nurseries-and-childminders': {
    lead: 'Write posts a parent would forward to someone at the gate. Parents ask other parents first, and about one in five hear about childcare on social media.',
    facts: [
      ['Word of mouth leads, social media counts', 'In a 2025 survey of 4,953 parents in England with children aged 14 or under, 43% got information about childcare by word of mouth, 36% from school and 22% from social media.', parents],
      ['Many parents still can’t find enough', 'In the same survey, 33% of parents whose children were all under five said there was too little information about local childcare. Opening hours, ages and spaces are worth repeating.', parents],
      ['Looking starts in January', '“Nursery near me” is searched most in January, with rises in March and September. December is its lowest month.', ownSearches, 'January'],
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
      ['There’s no January rush for divorce', 'We looked at UK Google searches for “divorce solicitor”. They stay at much the same level from January to April and are a little higher in May and October. “Make a will” is different: it’s highest in March.', ownSearches, 'Steady'],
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
      ['Clear work and prices matter most', 'In a separate survey of 2,000 drivers published in October 2025, 47% said transparent work and pricing mattered most to them, and 28% struggled to find a garage they fully trust.', ['Driver challenges with garages (FixMyCar, in Professional Motor Mechanic)', 'https://pmmonline.co.uk/news/survey-reveals-top-driver-challenges-with-garages/']],
      ['Two rushes you can see coming', 'September and October are the top months for “MOT near me”. Air con is a sharper rush: in June, “car air con regas” is searched more than three times as often as usual.', ownSearches, 'September'],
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
      ['January, then October', 'More people search “therapist near me” in January than in any other month. October brings a second rise, and December is quietest.', ownSearches],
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
      ['Lofts are a January idea', 'Four years running, January was the top month for “loft conversion” on Google. For “house extension” it’s January and March.', ownSearches],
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
      ['Cats and rabbits miss their boosters', 'In PDSA’s 2026 report, 82% of dogs had regular boosters, against 66% of cats and 54% of rabbits. A friendly reminder to cat and rabbit owners is a useful post.', ['Preventive care, PAW Report 2026 (PDSA)', 'https://www.pdsa.org.uk/what-we-do/pdsa-animal-wellbeing-report/paw-report-2026/preventive']],
      ['Summer is flea season online', 'Owners search “flea treatment for cats” most in August. “Vets near me” is at its highest in July and August too.', ownSearches, 'August'],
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
      ['August is student account month', 'In August, “student bank account” is searched about three times as often as usual. “Switch bank account” has its high point in November.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook first, for local news and warnings people pass on. Instagram if you have a branch team happy to be seen. News for business customers suits LinkedIn, so post that by hand.'],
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
      ['Pension questions come early in the year', 'From January to March, “pension advice” is searched about a quarter more than usual. It drops to its lowest in December.', ownSearches, 'January'],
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
      ['Home projects are half of planning', 'Councils in England decided 36,800 householder applications from July to September 2026. That was half of all their decisions, and 91% were granted.', ['Planning applications in England, July to September 2026 (GOV.UK)', 'https://www.gov.uk/government/statistics/planning-applications-in-england-july-to-september-2026/planning-applications-in-englandjuly-to-september-2026-statistical-release'], 'Half'],
      ['Fees first, then permission', 'January is the top month for “architect fees” and “loft conversion”. “Planning permission” has its turn in March.', ownSearches, 'January'],
    ],
    plan: [
      ['Where', 'Instagram for drawings, models and finished rooms. Add Facebook if you do extensions and lofts for local families. If you also work for developers, post on LinkedIn by hand.'],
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
      ['Two rushes a year', 'January and October are the high points for “recruitment agency near me”. August is nearly a third below average, so use it to get ready.', ownSearches, 'January'],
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
      ['Apprentices look in August', 'Exam results come out in August, and “apprenticeships near me” climbs to about 30% above average. It stays high in September.', ownSearches],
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
      ['Six in ten use a broker', 'In a February 2026 survey of 2,059 UK adults, six in ten of those who had taken out a mortgage in the past five years used a broker.', ['Should you use a mortgage broker? (Which?)', 'https://www.which.co.uk/news/article/should-you-use-a-broker-to-get-a-mortgage-a4Hfu2W2oWa9'], '6 in 10'],
      ['It’s the reassurance they value', 'A lender’s 2026 survey asked 500 UK adults who had recently bought, remortgaged or spoken to a broker. 84% said brokers give them a sense of security.', ['Broker survey, June 2026 (Santander)', 'https://www.santander.co.uk/about-santander/media-centre/press-releases/mortgage-brokers-continue-to-score-with-homeowners']],
      ['January is your month', '“Mortgage broker near me” has its lowest month in December. In January it’s more than a third above average.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for home movers and people whose deal is ending. Instagram if you help a lot of first-time buyers. If estate agents and accountants send you clients, keep in touch with them on LinkedIn by hand.'],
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
      ['Two times of year to be ready', 'Families search “care homes near me” all year, slightly more in January and October. “Respite care near me” is different, with its peak in July.', ownSearches, 'January'],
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
      ['Many still go to the GP', 'In a survey of 2,014 UK people in early 2026, 41% said they’d go to an optician first with an eye problem. 23% would go to their GP and 13% to a pharmacy.', opticalSurvey, '23%'],
      ['Younger people shop around', 'In the same survey, 33% of people who’d had a recent sight test compared practices first. Among 16 to 44 year olds it was 49%. Of those who bought glasses, 83% did so where they had the test.', opticalSurvey],
      ['New year, new glasses', 'January is about 30% above average for “eye test near me”. If you’d like to talk about contact lenses, October is their top month.', ownSearches, 'January'],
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
      ['Wishes often go unsaid', 'Over half of the people arranging a funeral didn’t know whether the person wanted to be buried or cremated. A gentle post can start that conversation.', costOfDying, 'Over half'],
      ['Cost questions rise in January', '“Funeral cost” is searched about a quarter more than usual in January. There’s a smaller rise in September.', ownSearches],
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
      ['Parents ask other parents', 'Researchers spoke to 42 parents in England who had paid for tuition. Many relied on recommendations, and one said of searching online: “how do I trust them?” It’s a small study, but a useful one.', ['Parental choice of private tuition (British Educational Research Journal)', 'https://discovery.ucl.ac.uk/id/eprint/10216416/1/British%20Educational%20Res%20J%20-%202025%20-%20Holloway%20-%20Parental%20choice%20of%20private%20tuition%20%20Valuing%20attention%20%20judging%20quality%20and.pdf'], 'Trust'],
      ['September, then January', 'In September, “tutor near me” is searched more than half as often again as usual. January comes second.', ownSearches],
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
  charities: {
    lead: 'Show what the money did, and say what you need next. People who’ve noticed local charities doing good are the ones most likely to give near home.',
    facts: [
      ['Show where the money goes', 'In a January 2026 survey of 4,681 people in England and Wales, 55% said most of the money reaching the cause was key to their trust. 51% said making a real difference.', ['Public trust in charities 2026 (Charity Commission)', 'https://www.gov.uk/government/publications/research-into-public-trust-in-charities-and-research-with-charity-trustees-2026/public-trust-in-charities-2026']],
      ['People who see it give more', 'In a UK survey of 12,913 people, 51% of those who’d noticed local charities doing good had given locally. Among everyone else, it was 26%.', ['Local giving research 2026 (CAF, reported by Civil Society)', 'https://www.civilsociety.co.uk/news/people-seeing-positive-impact-of-charities-locally-twice-as-likely-to-donate-caf-finds.html']],
      ['New year, new volunteers', 'For four years in a row, January has been the top month for “volunteering near me”. It’s about 40% above average.', ownSearches, 'January'],
    ],
    plan: [
      ['Where', 'Facebook for volunteers, events and local groups. Instagram if you have good pictures of the work.'],
      ['How often', 'Three short posts a week. Share the job between two people so it survives a holiday.'],
    ],
    dates: [
      ['Volunteer season', 'January', 'Late December', 'One role, the hours and who to ask for'],
      ['Local elections', '06/05/2027', 'Mid April', 'Your cause, without names or parties'],
      ['Volunteers’ Week', '07/06/2027 to 13/06/2027', 'Mid May', 'Thank people by name, if they agree'],
      ['Autumn rotas', 'September', 'Mid August', 'The gaps you need to fill'],
      ['Christmas appeal', 'November and December', 'Late October', 'What each amount could pay for'],
    ],
    drafts: [
      ['Where it went', 'You gave [amount] in [month]. It paid for [item] and [item]. Because of that, [what changed]. Thank you.', 'The thing you bought', 'First week of the month', 'Match it to your accounts.'],
      ['One role to fill', 'We need someone to [task] on [day] from [time] to [time]. You don’t need [thing people worry about]. We’ll give you [training or expenses]. Message [name].', 'The place they’d work', 'January and September', 'Say if there are checks to pass first.'],
      ['This week’s list', 'We’re low on [item], [item] and [item]. We have enough [item]. Bring them to [place] by [day and time]. [Charity name and number].', 'An empty shelf', 'The same day each week', 'Take it down when you’re full.'],
      ['How to get help', 'If you’re struggling with [problem], we can [what you do]. You [do or don’t] need a referral. Come to [place] on [day], or ring [number].', 'Your front door, open', 'Once a month', 'Check the hours are right.'],
      ['An appeal', 'We’re raising [amount] for [thing]. So far we have [amount]. If we raise more, it’ll go towards [use]. If we don’t reach it, we’ll [plan]. [Charity name and number].', 'What it’s for', 'At the start, middle and end', 'Say you’re a registered charity.'],
      ['Someone’s story', '[First name or changed name] came to us when [situation]. We [what you did]. Now [what’s different, in their words].', 'Hands, or a place they chose', 'When someone offers', 'Let them read it first, and say if you’ve changed a name.'],
    ],
  },
  surveyors: {
    lead: 'Be the person who explains it properly. Buyers mostly start with a friend’s recommendation, and they don’t always know there are three levels of survey.',
    facts: [
      ['A friend’s word comes first', 'RICS held six discussion groups with 34 UK buyers in April 2026. Friends and family were the main place to start. Without a name, people turned to searches, reviews and the RICS directory.', surveyViews, 'Friends'],
      ['The levels are a mystery', 'In the same groups, buyers knew there was a “basic” and an “in-depth” survey but not much more. First-time buyers knew least.', surveyViews, 'Unsure'],
      ['March starts it', '“Home buyers survey” rises to almost a fifth above average in March and stays up through spring. December is the low.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for buyers in your area. Instagram for close-ups of roofs, walls and old houses.'],
      ['How often', 'Once or twice a week. Each explainer can come round again next year.'],
    ],
    dates: [
      ['New year buyers', 'January', 'Early January', 'A valuation and a survey aren’t the same'],
      ['Spring market', 'March to May', 'Mid February', 'Which level suits which house'],
      ['Summer moves', 'July', 'Mid June', 'What to do with a long report'],
      ['Before winter', 'October', 'Mid September', 'Gutters, airbricks and flat roofs'],
    ],
    drafts: [
      ['Which level?', 'For a [age and type of house], we’d usually suggest a [level], because [reason]. For [another type], we’d go for [level]. Not sure? Send us the listing.', 'A row of different front doors', 'Spring', 'Never push the dearer one.'],
      ['One defect', 'This is [defect]. It’s caused by [cause]. Left alone, it can [result]. Ask a [type of tradesperson] to look, and expect to hear [likely fix].', 'A tight close-up', 'Any week', 'Ask your client and the owner, and hide the address.'],
      ['What I can’t see', 'We don’t [lift carpets or move furniture]. If we suspect [problem], we’ll say so and suggest [next step].', 'A torch under a sink', 'Once a quarter', 'Match your terms of engagement.'],
      ['How long it takes', 'We’re booking surveys for [time]. You’ll have the report within [number] days, and we’ll ring you to [what you do]. The fee for a [type] is [full price].', 'Your diary', 'When it changes', 'Include VAT.'],
      ['Round here', 'Lots of houses in [area] were built in [period] with [feature]. It’s usually [fine or worth checking]. Look for [sign] when you view.', 'A street with no numbers showing', 'Once a month', 'Keep it general to the area.'],
      ['Who’s coming', '[Name] will do your survey. They’ve worked on [type of building] for [length of time] and they’re [exact qualification].', 'Them with a ladder', 'Twice a year', 'Use the designation RICS gave them.'],
    ],
  },
  'insurance-brokers': {
    lead: 'Pick one misunderstanding and clear it up. Most small firms say they understand their cover, but the research suggests they’re often wrong.',
    facts: [
      ['The smallest firms go without', 'In an August 2025 survey of 1,002 small and medium-sized firms, fewer than one in five sole traders used a broker. Nearly half of firms with ten or more staff did. 28% of sole traders had no insurance at all.', underinsurance],
      ['They’re surer than they should be', 'In the same survey, 79% said they clearly understood what their insurance included. Yet 35% said they could explain a type of cover the researchers had made up.', underinsurance],
      ['March, then January', 'March is about a quarter above average for “insurance broker”. Add “near me” and the top month is January.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook, where sole traders and local firms already are.'],
      ['How often', 'Once or twice a week. Plan ahead so there’s time to have each one approved.'],
    ],
    dates: [
      ['New year review', 'January', 'Mid December', 'What changed in your business last year?'],
      ['Year end', 'March', 'Mid February', 'What to send before a renewal'],
      ['Outdoor season', 'June', 'Mid May', 'Events, tools and temporary staff'],
      ['Stocking up', 'September to November', 'Late August', 'Does the sum insured match the shelves?'],
      ['Winter damage', 'November to February', 'Mid October', 'What to do about an empty building'],
    ],
    drafts: [
      ['A word explained', '“[Policy term]” means [plain meaning]. Say you run a [type of business]. It would matter if [situation].', 'The word on a notepad', 'Any week', 'Have it checked by whoever signs off.'],
      ['Tell us when', 'Have you [change, such as hired someone]? Ring us before [moment]. If we don’t know, your insurer might [consequence].', 'A new sign, van or machine', 'Any week', 'Check it’s true for the policies you sell.'],
      ['What isn’t covered', '[Type of policy] usually won’t pay for [exclusion]. If that worries you, ask about [option]. Read your own policy, because they differ.', 'Something ordinary and at risk', 'Once a month', 'Say “usually” only if it’s so.'],
      ['The first hour', 'If you have a [fire, flood or break-in], first [safety step]. Then photograph [things]. Ring [number]. Don’t [common mistake].', 'A phone and a notebook', 'Late autumn', 'Check it against your insurers’ advice.'],
      ['Who we act for', 'When we arrange [type of cover], we work for [you or the insurer]. We look at [how many or which] insurers. We’re paid by [how].', 'Your team at their desks', 'Twice a year', 'Match your status disclosure word for word.'],
      ['Renewal coming up', 'If yours runs out in [month], send us [document] and [figure] by [date]. It gives us time to [what you do].', 'A wall calendar', 'The month before', 'Don’t promise a saving.'],
    ],
  },
  'car-dealers': {
    lead: 'Show the faults before they find them. Two in three buyers worry about hidden damage, so a dealer who points it out stands apart.',
    facts: [
      ['They expect hidden faults', 'In a survey of 2,025 used car buyers, published in October 2026, 68% worried about hidden faults or damage. 61% said making full history reports easier to get would build trust.', ['Used car buyers and trust (Cazoo research, Car Dealer Magazine)', 'https://cardealermagazine.co.uk/only-a-third-of-used-car-buyers-trust-dealers-as-concerns-are-raised-over-hidden-damage/328411']],
      ['Reviews and replies count', 'In a survey of 301 people looking for a used car, published in February 2026, 62% said poor reviews would make them think twice. 61% said the same of slow communication.', ['Used Car Tracker (Startline, Car Dealer Magazine)', 'https://cardealermagazine.co.uk/used-car-dealers-warned-that-poor-online-reviews-are-now-the-biggest-red-flag-among-customers/322164']],
      ['January is the busiest', 'Searches for “used cars” sink to their lowest in December, then come back in January at more than a quarter above average.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook first. Instagram for walk-rounds and anything unusual.'],
      ['How often', 'Three a week, and answer messages the same day.'],
    ],
    dates: [
      ['New year buyers', 'January', 'Late December', 'Opening hours, and what’s just come in'],
      ['27 plate', '01/03/2027', 'Mid February', 'What your car could be worth in part exchange'],
      ['Holiday cars', 'May and June', 'Late April', 'Boot space, roof bars and towing'],
      ['First cars', 'August', 'Mid July', 'Insurance groups and running costs'],
      ['77 plate', '01/09/2027', 'Mid August', 'New arrivals, with their history'],
    ],
    drafts: [
      ['Just in', '[Make and model], [year], [mileage] miles. [Number] owners and [service history]. It needs [honest fault]. The price is [full price], with nothing to add.', 'The car, and then the fault', 'The day it’s ready', 'Include every compulsory fee.'],
      ['Its history', 'This one was a [previous use]. It’s been [looked after how]. Here’s the [document]. Ask us anything about it.', 'The service book, names covered', 'With each new car', 'Say if it’s been written off.'],
      ['What we fixed', 'It came in with [problem]. We’ve [repair] and [repair]. We left [small thing] because [reason].', 'Before and after', 'Midweek', 'Only list work you can prove.'],
      ['Who it suits', 'If you [need], look at this. It has [feature], costs about [amount] a year to tax and fits [thing]. If you [other need], it isn’t for you.', 'The boot with something in it', 'Friday', 'Check the tax for that exact car.'],
      ['Before you visit', 'Bring [document] and [item]. You can have it for [length of test drive]. We won’t [thing buyers dread]. We’re open [hours].', 'The forecourt in the morning', 'Before the weekend', 'Keep every promise in it.'],
      ['If something goes wrong', 'If it develops a fault in the first [period], ring [name] on [number]. Your warranty covers [parts]. Your legal rights come on top.', 'The person who answers', 'Once a quarter', 'Match the warranty’s own words.'],
    ],
  },
  'driving-instructors': {
    lead: 'Teach one thing in every post, and say when you have a space. More instructors had room in late 2025 than the year before, so don’t assume learners will find you.',
    facts: [
      ['More instructors had space', 'In October 2025, 45% of the 3,448 driving instructors who answered a government survey could take new pupils. In September 2024 it was 37%.', instructorSurvey],
      ['Half charge £36 to £40', 'That was the most common price for an hour in the same survey. Nearly half had put theirs up in the past year, and about as many hadn’t.', instructorSurvey, '£36 to £40'],
      ['January fills diaries', '“Driving instructor near me” falls well below average in December, then jumps to about a quarter above it in January.', ownSearches],
    ],
    plan: [
      ['Where', 'Instagram for learners, Facebook for the parents who often pay.'],
      ['How often', 'Twice a week. Write them between lessons, never at the lights.'],
    ],
    dates: [
      ['New year learners', 'January', 'Mid December', 'Your next free slot, and what a first lesson covers'],
      ['Spring courses', 'March and April', 'Early February', 'Who an intensive course suits, and who it doesn’t'],
      ['After exams', 'July', 'Mid June', 'Two lessons a week, and test waiting times'],
      ['Turning 17', 'September', 'Mid August', 'How to apply for a provisional licence'],
      ['Dark evenings', '31/10/2027', 'Mid October', 'Lights, rain and stopping distances'],
    ],
    drafts: [
      ['A space', 'I have [day] at [time] free from [date]. It’s [manual or automatic], I cover [areas] and an hour costs [price]. Message me with [information].', 'Your car, clean', 'When one opens', 'Delete it once it’s gone.'],
      ['That roundabout', 'At [junction], most learners [mistake]. Get into [lane] by [landmark], look for [thing], then [action].', 'A sketch or a map', 'A weekday evening', 'Never film while driving.'],
      ['They passed', '[First name] passed on their [which] attempt. They found [thing] hardest, and got there by [what they did]. Well done.', 'Them by the car, certificate covered', 'The same day', 'Get their permission in writing first, and a parent’s if they’re under 18.'],
      ['Booking a test', 'You book your own test, on [official site]. You can move it [number of times]. Before you do, ask me whether [readiness question].', 'A calendar', 'Once a month', 'Check the current rules on GOV.UK.'],
      ['How I work out pass rates', 'Between [month] and [month], [number] of my pupils took a test and [number] passed. That’s [first attempts or all attempts].', 'A plain card', 'Twice a year', 'Count everyone, including the fails.'],
      ['For parents', 'Taking them out to practise? Start with [place] and work on [skill]. You’ll need insurance that covers them, and L plates front and back. Leave [harder skill] to me.', 'L plates on a kitchen table', 'Weekend', 'They must be 21 or over, with a full licence for three years.'],
    ],
  },
  'aesthetic-clinics': {
    lead: 'Be the clinic that tells people how to check a clinic. Nearly half of people who’ve used a health or beauty practitioner think aesthetic ones are regulated by law, and few check a register.',
    facts: [
      ['Many assume it’s all regulated', 'In a summer 2026 survey of 1,000 UK adults who’d used a health or beauty practitioner, 46% believed aesthetic practitioners were regulated by law.', practitionerSurvey],
      ['Reviews lead, photos follow', 'In the same survey, 36% of people looking for non-surgical treatments were swayed by five-star reviews. 29% relied on before-and-after photos or testimonials on social media.', practitionerSurvey],
      ['Few check a register', 'Across all the practitioners in the survey, not just clinics, about one in six people had used a verified source, such as an official register, before booking.', practitionerSurvey, '1 in 6'],
    ],
    plan: [
      ['Where', 'Instagram first, with captions that would make sense without the photo. Facebook if that’s where your older clients are.'],
      ['How often', 'Two or three a week. At least one should be useful to someone who never books.'],
    ],
    dates: [
      ['Spring enquiries', 'March', 'Early February', 'What a consultation is for'],
      ['Before the sun', 'May', 'Mid April', 'What to stop doing before a holiday'],
      ['Scottish licences', '06/09/2027', 'Early July', 'What’s changing, and where you are with it'],
      ['Autumn treatments', 'October', 'Mid September', 'Why some treatments suit darker months'],
    ],
    drafts: [
      ['Check us', '[Name] will treat you. They’re registered with [register] and you can look them up at [link]. They trained in [treatment] with [provider] in [year].', 'Them, in the clinic', 'Once a month', 'Check the link shows what you say. Don’t name a prescription-only treatment.'],
      ['Your consultation', 'We’ll ask about [medical history] and [what you want]. It takes [time] and costs [price]. We’ll tell you if [reason to wait]. You can decide later.', 'The consultation chair', 'Any week', 'Don’t name a prescription-only treatment.'],
      ['We’d say no if', 'We won’t do [treatment] if you’re [reason] or [reason]. We’d suggest [alternative] or [who to see] instead.', 'A plain card on a desk', 'Any week', 'Have a clinician check it. Don’t name a prescription-only treatment.'],
      ['The days after', 'After [treatment], expect [normal effect] for [length of time]. Avoid [thing]. If you notice [warning sign], ring [number] straight away.', 'A glass of water and a cool pack', 'After a busy week', 'Match your aftercare sheet. Never for a prescription-only treatment.'],
      ['A real result', 'This is [treatment], [number] weeks after the last session. Same light, no filter. It took [number] sessions. Not everyone gets this, because [reason].', 'Two honest photos', 'When you have consent', 'Never for a prescription-only treatment.'],
      ['The full price', '[Treatment] costs [total price] for [number] sessions, including [what’s included]. A consultation comes first. The price won’t change if you take [length of time] to decide.', 'A price card', 'Once a quarter', 'No countdowns or “last few”. Never for a prescription-only treatment.'],
    ],
  },
  audiologists: {
    lead: 'Help someone act a few years sooner. Most hearing aid owners who answered wished they’d had them earlier, so talk about the moments people are missing.',
    facts: [
      ['A third waited over six years', 'A 2025 UK survey asked 718 hearing aid owners how long they’d known about their hearing loss before getting one. A third said more than six years. About half said three years or less.', hearingSurvey, 'A third'],
      ['Seven in ten wish they’d gone sooner', 'In the same survey, 71% of the 523 owners who answered said so. A better social life was the reason most of them gave.', hearingSurvey],
      ['January brings tests', 'The change is gentle. “Hearing test” is about 12% above average in January and March, and lowest in December.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook. Partners, sons and daughters often see it first.'],
      ['How often', 'Once or twice a week, always with captions or a clear photo.'],
    ],
    dates: [
      ['After Christmas', 'January', 'Late December', 'Did you miss half the conversation?'],
      ['World Hearing Day', '03/03/2027', 'Mid February', 'One sign to look for'],
      ['Deaf Awareness Week', 'May', 'Mid April', 'How to be easier to understand'],
      ['Wedding season', 'July', 'Early June', 'Speeches, music and where to sit'],
      ['Darker evenings', 'October', 'Mid September', 'The television volume test'],
    ],
    drafts: [
      ['A familiar moment', 'If [everyday situation] has become hard work, it may be your hearing. We can test it in [time]. It costs [price or nothing]. Ring or email [details].', 'The everyday situation, without people', 'Any week', 'Say “may”, not “is”.'],
      ['Your test', 'You’ll see [name]. First we [step], then we [step]. You’ll get [result] before you leave. If you don’t need anything, we’ll say so.', 'The test room', 'January', 'Keep to what really happens.'],
      ['NHS and us', 'On the NHS near here, you can get [what’s offered] by [route]. With us, you get [difference] for [price]. Both are good choices for [who].', 'Your front door', 'Once a quarter', 'Be fair, and check the local NHS route.'],
      ['Clean and dry', 'If yours has gone quiet, check [part] first. Clean it with [item], never [wrong item]. Still quiet? Bring it in on [day].', 'A hearing aid on a cloth', 'Once a month', 'Match the maker’s instructions. If it’s their hearing that’s suddenly dropped, not the aid, it’s a GP or 111 that day, or the GP out-of-hours number in Northern Ireland.'],
      ['For the family', 'Before you say something important, [tip]. In a noisy place, [tip]. If they don’t catch it, [say it another way] instead of louder.', 'Two people at a table, from behind', 'A Sunday', 'Ask someone with hearing loss to read it.'],
      ['The first week', 'New hearing aids can make [sound] seem [effect]. That’s usual in the first [length of time]. Wear them for [advice]. If [problem], ring us.', 'A kettle or a gravel path', 'Any week', 'Have a dispenser check it.'],
    ],
  },
  pharmacies: {
    lead: 'Tell people what you can treat, one problem at a time. Nearly three in ten of those unlikely to use a pharmacy didn’t know it could help.',
    facts: [
      ['They don’t know you can treat it', 'In a spring 2025 poll of 7,029 adults in England, some said they’d be unlikely to go to a pharmacy for the seven Pharmacy First conditions. 29% of them didn’t know it could treat them, though more said they’d rather see a doctor.', pharmacyFirst],
      ['Those who come are glad', 'In the same poll, 44% had been to a pharmacy for at least one of the seven, and 86% of those said it went well.', pharmacyFirst, '86%'],
      ['Flu is an autumn job', '“Flu jab near me” peaked in October in 2022, 2023 and 2024, and in December in 2025. From March to July, hardly anyone searches for it.', ownSearches, 'October'],
    ],
    plan: [
      ['Where', 'Facebook, including your village or neighbourhood group if its rules allow.'],
      ['How often', 'Twice a week, plus any change to your hours.'],
    ],
    dates: [
      ['Holiday jabs', 'January', 'Early January', 'How long before a trip to come in'],
      ['Hay fever', 'April to June', 'Mid March', 'Start before the sneezing does'],
      ['Bank holidays', 'March and May', 'Two weeks before each', 'The last day to order'],
      ['Flu vaccines', 'September and October', 'Late August', 'Who can have one, and how to book'],
      ['Christmas hours', 'December', 'Late November', 'Who’s open on which day'],
    ],
    drafts: [
      ['We can treat that', 'If you’re [age or group] and have [condition], come and see the pharmacist. You don’t need [thing people assume]. If it’s [warning sign], call [number] instead.', 'The counter', 'When it’s in season', 'Check who the service covers.'],
      ['Order by', 'We’re closed on [date]. To have your prescription in time, order by [date]. If you’ve run out, [what to do].', 'A calendar', 'Before each bank holiday', 'Check with the surgery.'],
      ['Flu clinic', 'You can have a free flu vaccine if you’re [group] or [group]. Not on the list? Ask us about our private service. We’re doing them on [days]. [How to book].', 'The consulting room', 'Late September', 'Use this year’s list and start dates, and no brand names.'],
      ['The quiet room', 'We have a private room for [reasons]. Ask anyone in [uniform]. You don’t have to say why.', 'The room, door open', 'Any week', 'Nobody in the picture.'],
      ['Going away?', 'If you’re off to [region], come in at least [length of time] before. Bring [information]. A consultation costs [price or nothing].', 'A passport and a map', 'January', 'Don’t name a vaccine or a tablet.'],
      ['Ask us first', 'Taking [everyday remedy] and something from the doctor? Check with us before you mix them. It takes [time], and you can ring [number].', 'A phone on the counter', 'Winter', 'Have a pharmacist read it.'],
    ],
  },
  'solar-and-heat-pump-installers': {
    lead: 'Money comes first for most homeowners, but a third of those without panels also want to know more about reliable installers. You can answer that one yourself.',
    facts: [
      ['A third want to know who to trust', 'The government asked 2,152 homeowners without solar panels in spring 2026 what would encourage them, and they could pick several answers. 75% said better financial support, 50% a guarantee against faults and 35% more information about trusted, reliable installers.', energyAttitudes, '35%'],
      ['The money still puts them off', 'Of those unlikely to install panels, 55% said they cost too much, down from 63% a year before. 53% said they take too long to pay back.', energyAttitudes],
      ['March is the month', 'As the days get longer, people look up. “Solar panel installation” is searched about half as much again as usual in March.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for homeowners. Instagram for the work itself.'],
      ['How often', 'Twice a week. Write up every job as you leave it.'],
    ],
    dates: [
      ['Quote season', 'January and February', 'Early January', 'How to compare two quotes'],
      ['VAT is due to change', '31/03/2027', 'Mid January', 'What 5% adds to a real quote, and why signing in time may not be enough'],
      ['Longest days', 'June', 'Late May', 'One system, one week, its real output'],
      ['Heating season', 'September', 'Mid August', 'What a heat pump survey looks at'],
      ['Short days', 'November', 'Late October', 'What to expect from panels in winter'],
    ],
    drafts: [
      ['A finished job', '[Number] panels on a [type of house] in [area], facing [direction]. They should make about [estimate] a year. The whole job cost [price], and [what was extra].', 'The roof, with no address', 'The week after', 'Use the estimate you gave the customer.'],
      ['One year on', 'We fitted this in [month and year]. It made [amount]. We’d estimated [amount]. The difference was down to [reason].', 'The app or meter reading', 'Each anniversary', 'Ask the owner, and show both numbers.'],
      ['It wasn’t right', 'We looked at [type of home] and said no, because [reason]. It would’ve needed [work] first. We suggested [alternative].', 'The awkward part', 'Any week', 'Keep the owner anonymous.'],
      ['The grant', 'You may get [amount] towards [system] if [main conditions]. You can’t if [exclusion]. In England and Wales, [your firm or certified partner] applies for you. Check the rules at [official page].', 'The form on a screen, blank', 'Once a month', 'Put the conditions in the post, not the comments.'],
      ['The day itself', 'We arrive at [time]. The power is off for about [length of time]. We’ll need [access]. You’ll be left with [documents].', 'The van, unpacked', 'Any week', 'Match what you tell customers.'],
      ['Is it noisy?', 'This is [model] running at [setting], from [distance] away. Sound on. Your garden is different, so we [what you check].', 'A short video', 'Autumn', 'Don’t edit the sound.'],
    ],
  },
  'it-support': {
    lead: 'Give one clear thing to do in each post. When small firms look for security advice, an outside IT company is the most common place they go.',
    facts: [
      ['You’re who they ask', 'In the government’s 2025/26 survey, 39% of firms with 10 to 49 staff had asked an outside IT or cyber security company for information or advice. It was their most common source. Among the smallest firms it was 24%.', cyberSurvey],
      ['Nearly half spotted an attack', 'In the same survey, 46% of firms with 10 to 49 staff had found a breach or an attack in the past year. Of the smallest firms, it was 42%. Often it was only fake emails or websites.', cyberSurvey],
      ['January, then September', 'Back at work, back to problems: “IT support” is about a fifth above average in both months. Its lowest is December.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for local owners, Instagram for the people behind the helpdesk. Bigger clients are more likely to look on LinkedIn, which we’re still adding.'],
      ['How often', 'Once or twice a week. Warn people when a new scam goes round, once you’ve checked it’s real.'],
    ],
    dates: [
      ['New budgets', 'January', 'Mid December', 'What to ask before you renew'],
      ['New starters', 'April', 'Mid March', 'A first-day checklist'],
      ['Holiday cover', 'July and August', 'Late June', 'Who can approve a payment while you’re away?'],
      ['Back to work', 'September', 'Late August', 'Test a backup, change a shared password'],
      ['Windows 10 at home', '12/10/2027', 'January, then early August', 'Do you use your own laptop for work?'],
    ],
    drafts: [
      ['Spot the fake', 'This fake email is going round. Look at [giveaway] and [giveaway]. If you get one, [what to do]. If you’ve clicked it, ring [number] now.', 'The email, with details blacked out', 'The day you see it', 'Get the client’s agreement, and remove every name and live link.'],
      ['Two-minute fix', 'If your [device] keeps [problem], try [step], then [step]. Still stuck? [How to reach you].', 'The screen, with nothing private', 'Midweek', 'Test the steps yourself.'],
      ['A leaver', 'When someone leaves, close [account] first, then [account]. Change [shared login]. Collect [items]. Do it by [when].', 'A lanyard on a desk', 'Spring and autumn', 'Keep it to five steps.'],
      ['How fast we answer', 'Last month we picked up in [average time] and fixed [share] of problems the same day. The slowest took [time], because [reason].', 'The helpdesk, screens off', 'Start of the month', 'Use your real records.'],
      ['One question to ask', 'Ask your IT company: “[question]”. A good answer sounds like [example]. If they say [bad answer], ask again. That includes us.', 'A notepad with the question on it', 'Any week', 'Make sure you’d pass it.'],
      ['Do you need it?', 'If you’re a [type of business] with [number] staff, you probably need [thing] and don’t need [thing]. The first costs about [price]. Start with [step].', 'A small office', 'January', 'Don’t sell what they don’t need.'],
    ],
  },

  'letting-agents': {
    lead: 'Be the agent who explains the deadlines. Most private landlords in England have one coming, and you can answer the same question for all of them at once.',
    facts: [
      ['Half do it themselves', 'The government asked over 11,000 landlords in England in April 2026. Of those who deal with tenants’ deposits themselves, 51% used no agent. 44% used one to find tenants and 18% to manage the property.', landlordSurvey],
      ['They know it’s changing', 'In the same survey, 85% knew the rules on ending a tenancy were changing. Of those, 63% said they understood the changes.', landlordSurvey],
      ['Finding a home is hard', 'In a March 2024 survey of over 2,000 tenants in England, 51% said it had been difficult to find somewhere suitable.', ['Voice of the Tenant, wave 4 (TDS Charitable Foundation)', 'https://www.tdsfoundation.org.uk/post/latest-voice-of-the-tenant-survey-reveals-changing-rental-experiences']],
    ],
    plan: [
      ['Where', 'Facebook for landlords, tenants and town groups. Instagram for homes that photograph well.'],
      ['How often', 'Three times a week: one for landlords, one for tenants, one home.'],
    ],
    dates: [
      ['Your region’s deadline', 'March to November', 'Three months before', 'What a landlord needs to have ready'],
      ['Student lets', 'January and February', 'Early January', 'What to check before you sign, and why signing too early can cost a landlord'],
      ['Summer moves', 'July and August', 'Mid June', 'A moving day list'],
      ['September rush', 'September', 'Early August', 'Homes coming up, and how viewings work'],
      ['Cold weather', 'November', 'Mid October', 'Boilers, damp and who to ring'],
    ],
    drafts: [
      ['The deadline', 'If you let out a home in [region], you need to register it by [date]. It costs [fee] a year for each property. Have [documents] ready. You have to start and finish it yourself, but we can add [part].', 'A calendar and some keys', 'Three months before', 'Check the official page that day.'],
      ['To let', '[Number]-bed [type of home] in [area]. [One rent] a month, deposit [amount], EPC rating [letter], council tax band [band], free from [date]. Worth knowing: [drawback]. To view, [how]. Our fees: [link].', 'The best room, in daylight', 'The day it’s listed', 'No “offers over”. Copy the rating from the EPC. In Scotland, add the registration numbers. England will need them later.'],
      ['We fixed it', 'A tenant told us about [problem] on [day]. [Trade] came on [day]. It took [length of time] because [reason]. If yours does this, [what to do].', 'The part, not the home', 'Any week', 'No address and no names.'],
      ['How we choose', 'When several people want a home, we [step], then [step]. We’ll always tell you [what]. We don’t take offers over the rent.', 'A set of keys', 'Before a busy month', 'Make sure your team does this.'],
      ['Landlord question', 'A landlord asked: “[question]?” In [nation], the answer is [answer]. The rule changed on [date]. Read it at [official page].', 'A notepad with the question', 'Once a week', 'Have it checked before you post.'],
      ['Moving out', 'Leaving on [date]? Do [task] first, then [task]. Take photos of [things]. You should hear about your deposit by [time].', 'An empty room', 'End of the month', 'Match your check-out process.'],
    ],
  },

  'visitor-attractions': {
    lead: 'Make the day easy to picture and easy to price. Three in ten people say they’ll cut back on day trips, so show what someone gets for their money.',
    facts: [
      ['People are watching the cost', 'VisitBritain asked 856 UK adults about day trips in July 2026. 31% planned fewer or none because of the cost of living, and 20% would look for more free things to do.', ['Domestic Sentiment Tracker, July 2026 (VisitBritain)', 'https://www.visitbritain.org/media/6018/download?attachment=']],
      ['Facebook is where you all are', 'Of the attractions in England that answered a survey about 2024, 90% used Facebook, 71% Instagram and 16% TikTok. On average, they said about 35% of their visitors came in family groups.', ['Visitor Attraction Trends in England 2024 (VisitEngland)', 'https://www.visitbritain.org/media/4750/download']],
      ['August is more than double', 'August brings more than twice the usual number of searches for “days out near me”. December brings about a third.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for what’s on and what’s open. Instagram for the collection, the animals or the view.'],
      ['How often', 'Three times a week, and every morning in the school holidays.'],
    ],
    dates: [
      ['Easter', '26 to 29 March', 'Late February', 'What’s on, and what it costs for four'],
      ['Summer half term', '31 May to 4 June in many areas', 'Early May', 'A plan for a wet day'],
      ['Summer', 'July and August', 'Mid June', 'The whole cost, and the quiet hours'],
      ['Heritage Open Days', '10 to 19 September', 'Mid August', 'The room nobody usually sees'],
      ['Christmas events', 'December', 'Early October', 'Real photos of last year'],
    ],
    drafts: [
      ['Open today', 'We’re open until [time]. It’s [weather] here, and [what’s good in it]. Parking is [cost]. [What’s closed] is shut today, sorry.', 'The view from the gate this morning', 'Before 9am', 'Take the photo today.'],
      ['The whole cost', 'Two adults and two children: [total] with [what’s included]. Parking is [cost]. Bring a picnic or have [item] in the café for [price].', 'A bench or a picnic table', 'Before each holiday', 'Include any booking fee.'],
      ['One object', 'This [object] belonged to [person or job]. Look for [detail]. We know that because [source]. It’s in [room].', 'The object, close up', 'Any week', 'Say “we think” if you’re not sure.'],
      ['Before we open', 'At [time] every morning, [name] [job]. If they didn’t, [what would happen].', 'The job being done', 'Midweek', 'Get their agreement.'],
      ['Getting around', 'There are [number] steps to [place]. You can reach [places] without any. There’s a [seat or toilet] at [place]. Quiet time is [day and hour].', 'The path or the lift', 'Once a month', 'Walk the route first.'],
      ['It’s raining', 'You can spend [length of time] indoors here. Start at [place], then [place]. Children under [age] like [thing] best.', 'The best indoor room', 'A wet forecast', 'Check it’s open and staffed.'],
    ],
  },

  'osteopaths-and-chiropractors': {
    lead: 'Write for the person who’s never been. Osteopaths’ patients are nearly all confident in them, and most of the public isn’t there yet.',
    facts: [
      ['Patients trust you', 'In early 2023, YouGov asked 1,014 UK adults and 502 recent patients about osteopaths. 96% of patients had a lot or a fair amount of confidence in them, against 46% of the public. Another 36% of the public didn’t know.', osteopathSurvey],
      ['Training counts', 'In the same survey, 91% of the public said recognised education or training was important for confidence in any health professional. Just as many said so about keeping skills up to date.', osteopathSurvey],
      ['Steady until December', 'Don’t plan around a rush. “Chiropractor near me” rises a little in August and is much the same the rest of the year, until December, when it’s about a quarter below average.', ownSearches, 'Steady'],
    ],
    plan: [
      ['Where', 'Facebook for local people with a bad back. Instagram for short, simple movements.'],
      ['How often', 'Once or twice a week. Check each health claim against the list first.'],
    ],
    dates: [
      ['New exercise plans', 'January', 'Late December', 'How to build up slowly'],
      ['Gardening', 'March and April', 'Early March', 'How to lift a bag of compost'],
      ['Long journeys', 'August', 'Early July', 'What to do at the services'],
      ['Team sports', 'September', 'Mid August', 'A warm-up in five minutes'],
      ['World Spine Day', '16/10/2027', 'Late September', 'One small change at your desk'],
    ],
    drafts: [
      ['Your first visit', 'It takes [length of time] and costs [price]. We’ll ask about [topics], then [what happens]. Wear [clothing]. We may say you don’t need us.', 'The room, tidy and empty', 'January', 'Keep to what really happens.'],
      ['Look me up', 'I’m [name], registered with [council], number [number]. You can check at [link]. I trained at [place] and qualified in [year].', 'You, at the door', 'Once a quarter', 'Check the link works.'],
      ['Not one for us', 'If you have [warning sign] or [warning sign], don’t book with us. [Who to call] straight away.', 'Plain text on a plain background', 'Twice a year', 'Take the signs from the NHS website.'],
      ['Lift it like this', 'Picking up [object]? Stand [how], hold it [how] and [last step]. If it’s too heavy, [what to do].', 'The object on the floor', 'Spring', 'Say it’s general advice.'],
      ['How many visits', 'For [accepted condition], most people see us [number] times. If nothing’s changed after [number], we [what you do]. We won’t sell you a course on day one.', 'An appointment book', 'Any week', 'Use your own records, and cut any line that isn’t true for you.'],
      ['A small change', 'If you [everyday habit], try [change] this week. It costs nothing. Stop if [warning].', 'A desk, a sofa or a car seat', 'September', 'Don’t promise it will cure pain.'],
    ],
  },

  'childrens-classes': {
    lead: 'Post before the term starts, not when it does. Parents look in January, July and September, and they’ll want to know their child is safe with you.',
    facts: [
      ['One in four Year 7s can’t swim 25 metres', 'Sport England’s 2025-26 survey of over 130,000 children in England found that 75% of Year 7 children could swim 25 metres unaided.', activeChildren, '1 in 4'],
      ['Better-off children are more active', 'In the same survey, 57% of children from the best-off families were active for an hour a day on average. For the least well-off it was 42%.', activeChildren],
      ['Two different peaks', '“Dance classes near me” is a January search, about 44% above average. “Holiday clubs near me” belongs to July, at nearly three times its average.', ownSearches, 'January'],
    ],
    plan: [
      ['Where', 'Facebook, where parents’ groups are. Ask the group’s admin before you post.'],
      ['How often', 'Twice a week, and more in the three weeks before each term.'],
    ],
    dates: [
      ['January term', 'January', 'Late November', 'Places by age and day'],
      ['Easter courses', '26 March onwards', 'Mid February', 'Dates, hours and what to bring'],
      ['Summer clubs', 'July and August', 'Early May', 'The cost for a day and for a week'],
      ['New term', 'September', 'Late July', 'What a first class is like'],
      ['Shows and displays', 'December', 'Early October', 'Photo rules for the day'],
    ],
    drafts: [
      ['Two spaces', 'We’ve [number] spaces in [class] on [day] at [time], for ages [ages]. It’s [price] for [number] weeks, plus [any extra]. To try one, [how].', 'The empty hall or pool', 'Three weeks before term', 'Take it down when they’ve gone.'],
      ['First time?', 'Come [number] minutes early. Wear [clothing] and bring [item]. You [can or can’t] stay. If they’re nervous, we [what you do].', 'The front door', 'The week before term', 'Match your joining email.'],
      ['Your teacher', '[Name] teaches [class]. They trained at [place], have [check] and [first aid]. When they were [age], they [small story].', 'The teacher on their own', 'Once a month', 'Check the certificates are in date.'],
      ['What they learned', 'This week the [class] worked on [skill]. It matters because [reason]. At home, try [safe thing].', 'The kit, or the empty room', 'End of the week', 'No faces, no names.'],
      ['Holiday club', '[Dates], [hours]. [Price] a day, or [price] for the week. Bring [lunch and kit]. We can’t offer [thing]. Book by [date].', 'The equipment, laid out', 'Six weeks before', 'Say if help with costs is available.'],
      ['Swap box', 'We’ve got [items] in sizes [sizes] by [place]. Take what you need. If you’ve got [item] to pass on, bring it on [day].', 'The box', 'Start of term', 'Check it’s clean and safe.'],
    ],
  },

  'butchers-and-farm-shops': {
    lead: 'Say what’s in, what it costs and how to cook it. In a survey in Northern Ireland, cost was the biggest thing stopping people from buying more local food.',
    facts: [
      ['They’d like to buy more', 'In an October 2025 survey of 1,000 people in Northern Ireland, 88% wanted to buy more food made in Northern Ireland or on the island of Ireland. Asked what might stop them, 61% of those said cost and 52% said there wasn’t enough of it about.', localFood],
      ['Food from here is trusted more', 'In a 2025 government survey in England, Wales and Northern Ireland, asked of people who answered online, 63% worried that food from abroad wasn’t what it claimed to be. For food from here it was 35%.', ['Food and You 2, wave 11 (Food Standards Agency)', 'https://assets.publishing.service.gov.uk/media/6a57511f9e631544544136c1/Final_v_3_Food_and_You_2_W11_trends_report_v10_Final_published_1_May.pdf']],
      ['Butchers in December, farm shops in August', 'In December, “butchers near me” is about 30% above average. “Farm shop near me” has its best month in August, at 40% above.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for what’s in and what to order. Instagram for finished plates and the farm.'],
      ['How often', 'Most mornings, if it’s quick. Otherwise Thursday and Friday, before the weekend shop.'],
    ],
    dates: [
      ['Easter lamb', '26 to 29 March', 'Early March', 'Which joint feeds how many'],
      ['Barbecues', 'May and June', 'Mid April', 'Something other than burgers'],
      ['Holiday visitors', 'August', 'Mid July', 'Opening hours and where to park'],
      ['Pumpkins', 'October', 'Mid September', 'When picking starts, and what it costs'],
      ['Christmas orders', 'December', 'Late September', 'Sizes, prices and the last day'],
    ],
    drafts: [
      ['In today', '[Item] at [price] a kilo, [item] at [price] and the last of the [item]. We’re open until [time].', 'The counter this morning', 'Before 10am', 'Check prices match the shop.'],
      ['Dinner for four', '[Weight] of [cut] costs [price]. Cook it with [ingredient] for [length of time]. That’s about [price] each, before [what’s not included].', 'The finished plate', 'Thursday', 'Cook it yourself first.'],
      ['Where it’s from', 'This week’s [meat or veg] is from [farm] in [place], [distance] away. [Name] has been farming there since [year]. You’ll notice [taste or look].', 'The field or the farmer', 'Once a week', 'Get it in writing from the farm.'],
      ['Ask us', 'Someone asked how to cook [cut] without drying it out. [Step], then [step]. Rest it for [time]. Ask at the counter if yours is a different size.', 'The cut, wrapped', 'Friday', 'Check the safe temperature.'],
      ['Order by', 'Christmas orders close on [date]. A [size] feeds [number] and costs [price]. Pay [deposit] now. Collect on [days], [hours].', 'The order book', 'October onwards', 'Say what happens if you sell out.'],
      ['Less waste', 'Got [leftover] from Sunday? Make [dish] with it. We’ve got [bones or extra] for [price] if you want to make [thing].', 'The leftovers dish', 'Monday', 'Say how long it keeps.'],
    ],
  },

  pubs: {
    lead: 'Show the room and the roast before the drinks. When people were asked about their perfect pub, a cosy atmosphere, a beer garden and proper pub food came out close together.',
    facts: [
      ['Cosy beats stylish', 'In a June 2026 poll of 2,087 UK adults about the perfect pub, 33% chose a cosy, traditional atmosphere and 6% a modern, stylish one. A beer garden got 32% and pub food 31%.', ['The perfect pub (More in Common for the BBPA)', 'https://www.beerguild.co.uk/news/what-makes-the-perfect-pub-new-polling-reveals-all-on-bank-holiday']],
      ['Money keeps regulars at home', 'In a July 2025 survey of 833 adults who go to a pub at least once a month, 45% said they were going less often because of the cost of living. Say what a meal costs, and what’s free, like the garden or the band.', ['Pub visits (YouGov for the BBPA)', 'https://www.beerguild.co.uk/news/polling-shows-nearly-half-of-uk-public-visiting-pubs-less']],
      ['Roasts in October, gardens in May', '“Sunday roast near me” is about 50% above average in October. In May and June it’s “beer garden near me” that more than doubles, and in January almost nobody searches for one.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for what’s on and the roast. Instagram for plates, the garden and the dog. Keep your Google opening hours right as well.'],
      ['How often', 'Three or four a week. Post the roast on Thursday or Friday, while people are still making plans.'],
    ],
    dates: [
      ['Six Nations', '5 February to 13 March', 'Mid January', 'Which matches you’re showing, and food before kick-off'],
      ['Mother’s Day', '7 March', 'Early February', 'The menu, the price and the sittings'],
      ['Garden weather', 'May and June', 'The first warm weekend', 'A photo of the garden that morning'],
      ['Father’s Day', '20 June', 'Late May', 'One dish, and how to book'],
      ['Roast season', 'October', 'Mid September', 'What’s on the plate, veggie one included'],
      ['Men’s Rugby World Cup', '1 October to 13 November', 'Early September', 'Which mornings you’ll open, and breakfast'],
      ['Christmas parties', 'December', 'September', 'Group sizes, deposits and dates left'],
    ],
    drafts: [
      ['Sunday roast', 'This Sunday: [meat], [meat] or [veggie option], with [sides]. [Price] each, [price] for children. We serve from [time] until it’s gone. Book on [number].', 'Last week’s plate', 'Thursday', 'Check the allergens list matches.'],
      ['Quiz night', '[Day], [time]. Teams of up to [number], [price] each. This week’s odd round is [subject]. The kitchen shuts at [time], so eat first.', 'The answer sheets', 'The day before', 'Say what the prize is. In Scotland, it can’t be a drink unless it’s sealed and taken home.'],
      ['New on the bar', 'We’ve put on [beer] from [brewery] in [place]. It’s [strength], it tastes of [real description] and we’ve got [quantity]. There’s [alcohol-free option] too.', 'The pump clip', 'The day it goes on', 'Give the strength as a fact. Don’t make it the selling point.'],
      ['Garden’s open', 'The garden’s dry and there are [number] tables in the [sun or shade]. We’re serving food outside until [time]. Dogs [welcome or not].', 'The empty garden', 'That morning', 'Look out of the window first.'],
      ['We’re hiring', 'We need [role] for [shifts]. It pays [rate], tips are [how they’re shared] and you’ll finish by [time]. Ask for [name], or message us.', 'The kitchen or bar before opening', 'When you need someone', 'Don’t ask for “barmaids” or “young” staff.'],
      ['Christmas hours', 'Christmas Eve: [hours]. Christmas Day: [hours or closed]. Boxing Day: [hours]. New Year’s Eve: [hours and plan]. The kitchen closes [time] before the bar.', 'The front door with its lights on', 'Early December, then pin it', 'Change your Google hours the same day.'],
    ],
  },

  'travel-agents': {
    lead: 'Post what you know that a search can’t tell people. About one in five adults told ABTA they’d had holiday ideas from a travel agent or tour operator, and twice as many had them from people they know.',
    facts: [
      ['Friends first, then a search', 'ABTA asked 2,082 UK adults in July and August 2026 where they’d found holiday ideas in the past year. Family and friends came top with 42%, then general internet searches with 37%. Travel agents and tour operators had 21%.', holidayHabits],
      ['They come to you to make it easier', 'In the same survey, 38% of people who’d booked a holiday abroad had used a travel professional. The top reasons were how easy it was (60%), saving time (45%) and value for money (44%).', holidayHabits],
      ['January, June and July', 'January is about 30% above average for “travel agents near me”. Then the searches change: “all inclusive holidays” peaks in June, and “last minute holidays” is 85% above average in July.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook, where families plan together. Add Instagram if you travel often enough to have your own pictures.'],
      ['How often', 'Three a week: a place, a tip and an offer you’ve checked that day. In January, one a day if you can keep the prices right.'],
    ],
    dates: [
      ['January rush', 'January', '27 December', 'Opening hours, and what to bring to an appointment'],
      ['Easter getaways', '26 to 29 March', 'Mid January', 'Short flights and what’s open'],
      ['Summer holidays', 'July and August', 'January, then again in May', 'School dates and airports near you'],
      ['Late deals', 'July', 'Late June', 'What’s left today'],
      ['Winter sun', 'November to February', 'September', 'Real temperatures, month by month'],
      ['Next summer', 'Summer 2028', 'When flights go on sale', 'Who should book early, and who can wait'],
    ],
    drafts: [
      ['I’ve been there', '[Name] stayed at [hotel] in [month]. Best thing: [detail]. Worst thing: [detail]. It suits [who], and it’s [time] from [airport] by [transport].', 'Their own photo', 'Midweek evening', 'If the hotel or operator paid for the trip, say so at the start.'],
      ['An offer', '[Hotel], [place]. [Nights] from [airport] on [date], [board]. [Price] a person, based on [number] sharing. Checked at [time] today. [ATOL wording, with the holder’s name and number].', 'A photo you’re allowed to use', 'Within the hour', 'Take it down when it goes. Include every fee they can’t avoid.'],
      ['Before you fly', 'Going to [country]? You’ll need [document or rule]. Check [official page] before you book and again [time] before you go, because it changes.', 'A suitcase by a door', 'When people ask', 'Copy it from GOV.UK that day, and link to it.'],
      ['Where’s warm', 'In [month] it’s usually about [temperature] in [place], [temperature] in [place] and [temperature] in [place]. The sea is warmest in [place]. The shortest flight is [place].', 'A beach you’ve been to', 'Six months before', 'Use official averages, not a hotel’s website.'],
      ['Sorted', 'A family going to [place] had [problem] on [day]. We [what you did], and they were [result] by [time]. That’s what we’re here for on [phone hours].', 'The desk and the phone', 'After it’s over', 'Ask them first. Leave out names.'],
      ['Come and see us', 'We’re at [address] until [time] on [days]. Bring [things], a rough budget and the dates you can’t do. It takes about [length of time].', 'The shop front', 'Early January', 'Say if you charge a fee.'],
    ],
  },

  'kitchen-and-bathroom-showrooms': {
    lead: 'Show the worn-out room as well as the new one. In surveys of homeowners who use Houzz, the most common reason for starting was that the old kitchen or bathroom was falling apart.',
    facts: [
      ['It starts with something broken', 'In a late 2025 survey of 402 UK homeowners on Houzz who’d just done up a kitchen, were doing one or planned to start within six months, 37% said the old one had worn out or didn’t work. For 32% it was a new home they wanted to make their own.', ['Kitchen Trends Study 2026 (Houzz UK)', 'https://st.hzcdn.com/static/econ/UK2026HouzzKitchenTrendsReport.Final.pdf']],
      ['Most bathrooms get a professional', 'In June 2026 Houzz asked 569 UK homeowners with a bathroom project. 88% hired someone: 47% used a general tradesperson, 45% a bathroom fitter and 25% a bathroom designer. Some used more than one.', ['Bathroom Trends Study 2026 (Houzz UK, in kbbfocus)', 'https://kbbfocus.com/news/6510-key-findings-from-the-2026-uk-houzz-bathroom-trends-study']],
      ['Quiet December, busy January', 'Kitchens and bathrooms go the same way. “Kitchen showroom near me” is 47% below average in December and about 38% above it a month later.', ownSearches, 'January'],
    ],
    plan: [
      ['Where', 'Instagram for finished rooms and close-ups. Facebook for local people, opening hours and reviews.'],
      ['How often', 'Two a week. One finished job gives you the corner, the cupboard, the worktop and the owner’s verdict.'],
    ],
    dates: [
      ['New year visits', 'January', 'Boxing Day', 'Opening hours, and what to measure'],
      ['Easter fitting', '26 to 29 March', 'January', 'Whether you can still do it, honestly'],
      ['Summer extensions', 'June to August', 'March', 'When to order so the units meet the builder'],
      ['In time for Christmas', 'December', 'Early August', 'Your last date to order'],
      ['Black Friday', '26 November', 'Early November', 'Only if the price is a real drop'],
    ],
    drafts: [
      ['Finished this week', 'A [style] kitchen in [area]. The old one had [problem]. We moved [thing], added [thing] and kept [thing]. It took [length of time], start to finish.', 'The same corner, before and after', 'A week after fitting', 'Get the owner’s yes in writing.'],
      ['What it cost', 'This room came to [total], including VAT. [Share] went on units, [share] on the worktop and [share] on fitting. It doesn’t include [what’s missing].', 'The finished room', 'Monthly', 'Ask the owner. Add it up again.'],
      ['Worktops, honestly', '[Material] marks if you [action]. [Material] doesn’t, but it [drawback]. For a house with [who lives there], we’d choose [material].', 'Samples in daylight', 'Any quiet day', 'Check the maker’s care sheet.'],
      ['Fitting diary', 'Day [number] in [area]. The [trade] has finished [job]. Tomorrow it’s [job]. The family are cooking on [arrangement] until [day].', 'The half-built room', 'During a job', 'Nothing that shows the address.'],
      ['Sale', '[Range] is [price] until [date]. It was [price] from [date] to [date]. That’s for [what’s included]. Fitting is [price or how it’s worked out].', 'The exact range on sale', 'The first day', 'Keep proof of the old price. End it when you said.'],
      ['Bring this with you', 'Coming in on [day]? Bring [measurements], [photo] and your list of [annoyances]. Allow [length of time]. Parking is [where].', 'The showroom door', 'Friday', 'Check the hours are right.'],
    ],
  },

  'bed-and-furniture-shops': {
    lead: 'Get people to come in and lie down. More beds are bought online than in shops now, but four in ten buyers in a 2026 survey still bought in store.',
    facts: [
      ['Online leads, shops aren’t far behind', 'In an August 2026 survey of 1,000 UK adults who’d bought a new bed or mattress in the past year, 55% bought online and 41% in a shop.', bedBuying],
      ['They won’t remember the brand', 'In the same survey, 40% couldn’t name the brand they’d bought. Talk about how it feels and how big it is before you mention the maker.', bedBuying],
      ['Some look on social media first', 'In the 2025 survey, also of 1,000 buyers, 20% had used social media to research a bed or mattress. Among people aged 25 to 34 it was 38%.', ['Bed-buying survey 2025 (National Bed Federation, in Interior Daily)', 'https://www.interiordaily.com/article/9753716/national-bed-federation-reveals-how-beds-budgets-and-behaviour-are-shifting-in-2025/']],
      ['Sales are a winter habit', '“Mattress sale” is searched about twice as often as usual in December, and nearly as much in January. For “bed shop near me”, the best months are January and October.', ownSearches, 'December'],
    ],
    plan: [
      ['Where', 'Facebook for deliveries, sales and last ones left. Instagram for rooms and close-ups of fabric.'],
      ['How often', 'Three a week. Friday matters most, because people go furniture shopping on Saturday.'],
    ],
    dates: [
      ['May bank holidays', '3 and 31 May', 'Mid April', 'Opening hours, and one thing worth the drive'],
      ['Moving out', 'August and September', 'July', 'Small beds, desks and quick delivery'],
      ['Nights in', 'October', 'Mid September', 'Armchairs, lamps and rugs'],
      ['Black Friday', '26 November', 'Early November', 'What’s in it, and what isn’t'],
      ['Christmas delivery', 'December', 'Late October', 'The last day to order'],
      ['Winter sale', '26 December to January', 'Mid December', 'A few real prices, and your hours: 26 December is a Sunday'],
    ],
    drafts: [
      ['Will it fit?', 'The [sofa] is [width] wide and [depth] deep. With the feet off it goes through a [width] doorway. Measure [place] at home before you come in.', 'The tape measure on the sofa', 'Midweek', 'Measure it yourself. Don’t copy the brochure.'],
      ['Try these three', 'Side sleeper? Start with the [mattress]. If your partner wants it firmer, lie on the [mattress]. On a budget, try the [mattress] at [price].', 'The three beds', 'Friday', 'Don’t say it will fix a bad back.'],
      ['One left', 'Last [item] in [colour], [price]. It was [price] and it’s cheaper because [real reason]. We can deliver to [area] on [day].', 'The item, and the mark', 'When it’s true', 'Take it down when it’s sold.'],
      ['Out on the van', 'We’re delivering to [places] on [day]. If you’re nearby and want [item] taken away, tell us by [time]. It costs [price].', 'The van, loaded', 'The day before', 'You need to be a registered waste carrier to take old furniture away.'],
      ['Sale', '[Item] is [price] until [date]. We sold it at [price] from [month] to [month]. Delivery is [price or how it’s worked out].', 'The item with its ticket', 'The first morning', 'Keep records of the old price, and stop when you said you would.'],
      ['Made by', 'This [item] was made by [maker] in [place]. The frame is [material], the seat is [filling] and it’s guaranteed for [years]. You can change [option].', 'The underside or a cut-away', 'Any time', 'Check where it’s made with the supplier.'],
    ],
  },

  'hauliers-and-couriers': {
    lead: 'Put the pay, the hours and the route in the first line. Many young people like the idea of driving for a living, and long hours are their biggest worry.',
    facts: [
      ['Driving appeals, long hours don’t', 'In a September 2025 survey of 1,001 people in the UK aged 16 to 25, 58% found a driving career in transport appealing. Flexibility was the biggest draw at 47%, and long hours the biggest worry at 45%.', youngDrivers],
      ['Social media has a say', 'Asked what influences their choice of career, 33% of the same group said social media. Parents came first with 50%, so write a post a parent could forward.', youngDrivers],
      ['People want to know where it is', 'In Ofcom’s 2026 survey of 4,179 people who’d used a delivery company in the past six months, 79% wanted something improved. Better tracking came top with 18%, and following delivery instructions had 15%.', ['Experience of parcel delivery services 2026 (Yonder for Ofcom)', 'https://www.ofcom.org.uk/siteassets/resources/documents/postal-services/monitoring-reports/2026-27/experience-of-parcel-delivery-services-2026-report.pdf'], '18%'],
      ['Both searches start the year high', 'Drivers and customers both look in January. “HGV driver jobs” is about 34% above average, and “haulage companies near me” about 23%.', ownSearches, 'January'],
    ],
    plan: [
      ['Where', 'Facebook for drivers and local jobs. LinkedIn, which we’re still adding, is where transport managers and buyers are.'],
      ['How often', 'One or two a week. Add a job post whenever you’re hiring, and take it down when you’re not.'],
    ],
    dates: [
      ['New year hiring', 'January', 'Late December', 'Pay, hours, nights out'],
      ['Easter', '26 to 29 March', 'Early March', 'Days you’re running and last collections'],
      ['Summer cover', 'July and August', 'May', 'Short contracts, and who to ring'],
      ['The autumn build-up', 'October to December', 'August', 'How much notice you need'],
      ['Christmas shutdown', 'December', 'Mid November', 'Last collection, first day back'],
    ],
    drafts: [
      ['Driver wanted', '[Licence] driver, based in [place]. [Days], starting at [time]. [Number] nights away. It pays [amount] a [hour or week]. Ring [name] on [number].', 'The actual lorry', 'Sunday evening', 'Put the pay in. Leave out anything about age.'],
      ['Space on the way back', 'We’ve got [space] coming back from [place] on [day]. It suits [type of load]. Tell us the size, the weight and the postcode by [time].', 'The empty trailer', 'Two days before', 'Check it fits your licence and insurance.'],
      ['How we moved it', 'This [load] weighed [weight] and couldn’t be [tipped or stacked]. We used [equipment] and it took [length of time]. It’s now in [area].', 'The load, strapped', 'After delivery', 'Ask the customer. Have whoever checks your loads look at the picture first.'],
      ['Meet the driver', '[First name] has driven for us for [length of time], mostly to [places]. Best stop: [café]. Always in the cab: [item].', 'Them beside the cab, parked', 'Monthly', 'Ask them, and let them read it first.'],
      ['Road closed', 'The [road] is shut at [place] until [date]. Deliveries to [areas] may be [length of time] late. We’ll ring you if yours is one of them.', 'A map or the sign', 'As soon as you know', 'Link to the official notice.'],
      ['Last collections', 'Our last collection before [holiday] is [day] at [time]. We’re back on [day]. For anything urgent, ring [number] before [time].', 'The yard gate', 'Four weeks before, then one', 'Tell regular customers yourself first.'],
    ],
  },
  schools: {
    lead: 'Few parents say social media swayed their choice of school. They go on where it is and what people say, so use your posts to get families through the door.',
    facts: [
      ['Where it is, then what people say', 'Public First asked 6,199 parents in England, in June 2025, what had influenced their choice of school. They could pick several. Location came first (55%), then local reputation (44%), an easy journey (41%), what the child wanted (28%) and visits or open days (26%). Social media or online reviews came to 10%.', parentVoice],
      ['Parents want to help at home', 'In May 2026, 77% of primary parents and 66% of secondary parents in England told the DfE their school gave them enough information to support their child’s learning, to a great extent or to some extent. There were 874 primary parents and 1,032 secondary.', ['Parent, pupil and learner voice, May 2026 (DfE)', 'https://www.gov.uk/government/publications/parent-pupil-and-learner-voice-omnibus-surveys-for-2025-to-2026/parent-pupil-and-learner-voice-may-2026']],
      ['September is when they look', '“Secondary schools near me” peaked in September four years running, at more than twice its average month. “School admissions” has a second rise in March and April, around offer days.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for parents and grandparents. Instagram suits sixth forms. Keep anything urgent on your own text or email system.'],
      ['How often', 'Two or three a week in term time. Leave results day and any hard news to one named person.'],
    ],
    dates: [
      ['Open days', 'September and October', 'Late June', 'The date, who’ll show you round and how to book'],
      ['Primary applications', 'By 15/01/2028', 'Early November', 'How to apply, and who to ask'],
      ['Offer days', '01/03/2027 and 16/04/2027', 'Two weeks before', 'What happens next, and when families can visit'],
      ['Results', '12/08/2027 and 19/08/2027', 'Early July', 'When to come in and who’ll be there to help'],
      ['Secondary applications', 'By 31/10/2027', 'Early September', 'The deadline, the form and your last open evening'],
    ],
    drafts: [
      ['Come and see us', 'Choosing a school for [year]? Look round on [date] between [times]. [Name and role] will show you [places]. [Whether to book, and where].', 'The front gate or an empty hall', 'June and September', 'Say if younger brothers and sisters can come.'],
      ['What we’re learning', '[Year group] are working on [topic]. If you’d like to help, ask them [question]. It doesn’t matter if you don’t know the answer.', 'A display with no names', 'The start of a topic', 'Look for names in the background.'],
      ['The person who [job]', 'This is [name]. They’ve [what they do] here since [year], and the thing they’d like you to know is [their words].', 'Them at work, if they’re happy with it', 'Any week', 'Show them the post first.'],
      ['Dates to write down', '[Event] is on [date] at [time]. Children need [item]. If the cost is a problem, speak to [name]. [How you can help].', 'The kit laid out on a table', 'Two weeks before', 'Match the letter you sent home.'],
      ['Applying for a place', 'If your child starts [stage] in [month and year], you need to apply through [council] by [date]. Stuck? Ring [name] on [number].', 'Plain words on a plain background', 'Six weeks before', 'Check the date on your council’s site.'],
      ['Room in the club', '[Club] has [number] places on [day] after school. It’s for [year groups], it finishes at [time] and it costs [price or “nothing”].', 'The equipment, with no pupils', 'The first week of term', 'Take it down when it’s full.'],
    ],
  },
  physiotherapists: {
    lead: 'Most of the people who’ve tried physio rate it. So your job isn’t to boast. It’s to help someone with a sore knee work out whether you’re the right call.',
    facts: [
      ['Four in ten have been', 'YouGov asked 2,199 adults in Great Britain in 2024. 39% had had physiotherapy, and 83% of those said it had helped.', physioViews],
      ['Younger adults mostly haven’t', 'In the same poll, 18% of 18 to 24-year-olds had seen a physio, against 47% of people aged 55 and over. Don’t assume they know what happens.', physioViews],
      ['Steady, then a drop', 'We only have clean figures for “private physio” in 2022. It stayed much the same from January to November, then fell by about a third in December.', ownSearches, 'Steady'],
    ],
    plan: [
      ['Where', 'Instagram for short exercise videos. Facebook for older patients and local clubs.'],
      ['How often', 'Twice a week is plenty. Film five exercises in one go and spread them out.'],
    ],
    dates: [
      ['New year runners', 'January', 'Mid December', 'How to build up in the first four weeks'],
      ['Spring races', 'April', 'Late February', 'What to do in the week after'],
      ['Pre-season', 'July and August', 'Late June', 'A warm-up a whole team can do'],
      ['World Physical Therapy Day', '08/09/2027', 'Mid August', 'One myth, put right'],
      ['Holiday closing', 'Late December', 'Early December', 'Your hours, and who to call'],
    ],
    drafts: [
      ['Is it worth seeing a physio?', 'If your [body part] has hurt for [length of time] and [everyday task] is getting harder, it’s worth a chat. If you have [warning sign], see [who] first.', 'Your treatment room', 'Any week', 'Get the warning signs from the NHS website.'],
      ['This week’s exercise', '[Exercise name], for people who [who it’s for]. Do [number] on each side, [how often]. You should feel [feeling]. Stop if [warning].', 'You, doing it slowly', 'Every other week', 'Say it’s general advice.'],
      ['What a first session is like', 'We’ll talk about [topics], look at how you [movement], and agree a plan. It lasts [length] and costs [price]. Bring [items].', 'The couch and two chairs', 'January and September', 'Use the full price.'],
      ['Do I need a referral?', '[Yes or no, and why]. Book at [link]. If you’re using [insurer or scheme], ask them [question] first.', 'A phone and a diary', 'Once a season', 'Check what each insurer asks for.'],
      ['For the coaches', 'If you run a [sport] team near [place], we’ll come and show you a [length] warm-up. Email [address]. It costs [price or “nothing”].', 'Cones on an empty pitch', 'June', 'Ask the club before you name it.'],
      ['Meet [name]', '[Name] joined us in [month]. They’re a physiotherapist registered with the HCPC, they see a lot of [accepted condition], and at weekends they [hobby].', 'A plain portrait, with their agreement', 'When someone joins', 'Check they’re on the register first.'],
    ],
  },
  hotels: {
    lead: 'Price and place decide most bookings, and you can’t post your way out of either. What you can do is take away the doubts: old photos, thin reviews and costs that turn up late.',
    facts: [
      ['Price and place, then reviews', 'YouGov asked 2,108 UK adults in July 2025 for the most important thing when they book somewhere to stay. Price and location got 26% each, reviews 18% and cleanliness 12%.', hotelFactors],
      ['Tired photos lose people', 'In the same poll, 62% said they wouldn’t book a place that looked dirty or outdated in photos or reviews. Poor or missing reviews would stop 56%, and hidden fees 44%.', hotelFactors],
      ['Three peaks a year', '“Spa hotels” is highest in January. “Last minute hotels” peaked every August from 2022 to 2025. “Hotel gift voucher” peaked every December, at more than three times its average month.', ownSearches, 'January'],
    ],
    plan: [
      ['Where', 'Instagram for rooms and food. Facebook for the people nearby who come for lunch, a treatment or a party.'],
      ['How often', 'Three a week, with at least one new photo. Swap out any picture older than the last redecoration.'],
    ],
    dates: [
      ['Mothering Sunday', '07/03/2027', 'Late January', 'Lunch, tea and how to book'],
      ['Easter', '26 to 29/03/2027', 'Early February', 'Which rooms suit families'],
      ['Summer', 'July and August', 'Late April', 'What you can walk to'],
      ['Late rooms', 'August', 'The week before', 'The date, the room and the full price'],
      ['Christmas and vouchers', 'November and December', 'Early September', 'Party nights first, then vouchers'],
    ],
    drafts: [
      ['Room [number]', 'This is [room type], taken on [date]. The bed is [size], the window looks over [view], and there’s [feature]. From [price] a night on [dates], with everything you have to pay included.', 'The room as a guest finds it', 'Once a month', 'Make sure plenty of rooms are on sale at that price.'],
      ['We’ve just done the [room]', 'New [item], new [item] and no more [old thing]. [Who or what made you do it].', 'Before and after, from the same spot', 'When the work’s done', 'Update your booking sites the same day.'],
      ['Not staying? Come anyway', 'We serve [meal or treatment] from [time] to [time] on [days]. It’s [price] a person. Park at [place], or it’s [minutes] on foot from [station].', 'A laid table', 'Midweek', 'Say if you need to book.'],
      ['A room for [date]', '[Why it’s come up], so [room type] is free on [date]. It’s [full price] for [number] people, with [breakfast or not]. Ring [number].', 'That room, not a better one', 'The same week', 'Delete it once it’s booked.'],
      ['Getting here without a car', 'Take the train to [station]. From there it’s [minutes] by [bus or taxi], and [firm] knows us. Tell us your train and we’ll [what you offer].', 'The view from the station', 'Spring', 'Try the route yourself.'],
      ['A voucher that’s easy to use', 'Our vouchers last [length of time] and can be spent on [things]. Order by [date] for the post, or [another way to get one].', 'The voucher in an envelope', 'November', 'Put any limits in the post.'],
    ],
  },
  'artists-and-makers': {
    lead: 'Social media is where many UK artists sell, and it isn’t enough by itself. Use it to send people to your shop, your next fair or your commission list.',
    facts: [
      ['It’s where artists sell most often', 'A 2025 survey of 271 visual artists in the UK asked how they sell. About half used their own social media, more than any other way. Galleries and their own websites came next.', artistIncome, 'About half'],
      ['More than one way to sell', 'In that survey, artists with five or more ways to sell were more likely to earn more. Selling through social media wasn’t strongly linked with a higher income. It can’t tell us what caused what.', artistIncome, 'Five or more'],
      ['November, every year', '“Craft fairs near me” was busiest in November in all four years. “Handmade gifts” runs at about twice its average in November and December.', ownSearches],
    ],
    plan: [
      ['Where', 'Instagram for finished pieces and work in progress. Facebook for fairs and local commissions. Pinterest suits makers, and we’re still adding it.'],
      ['How often', 'Two or three a week. Take ten photos on a bright day and you’ve got a month.'],
    ],
    dates: [
      ['Commissions', 'January', 'Late December', 'How many you’ll take, and by when'],
      ['Mothering Sunday', '07/03/2027', 'Late January', 'Small pieces and the last order date'],
      ['Open studios', 'May to September', 'Six weeks before', 'The address, the hours and where to park'],
      ['Winter fairs', 'November', 'Early October', 'Your stand number, and one new piece at a time'],
      ['Gifts by post', 'December', 'Early November', 'Your own cut-off, earlier than the post’s'],
    ],
    drafts: [
      ['On the bench today', 'This will be a [object] when it’s finished. I’ve just [step], and next comes [step], which is the bit I [feeling].', 'The half-made piece', 'Every week', 'Leave customers’ names out of shot.'],
      ['[Title or name of piece]', '[Size], in [materials]. I made it in [place]. It’s [price] with postage, and there’s only [number]. Buy it at [link].', 'The piece in daylight, with something for scale', 'When it’s ready', 'Hallmark or toy? Check the rules first.'],
      ['How to commission me', 'Tell me [detail], [detail] and your budget. I’ll send [what they get] within [time]. It takes about [weeks], with [deposit] to start.', 'Sketches for an earlier piece', 'January and September', 'Agree who holds the copyright.'],
      ['Find me at [fair]', 'I’ll be at [fair] in [town] on [date], stand [number], with [new work]. Doors open at [time] and it’s [price] to get in.', 'Your stall, set up', 'Two weeks before', 'Check whether you can take cards there.'],
      ['It didn’t work', 'I tried [idea] and got [result]. I think it was the [reason]. Trying again on [day].', 'The broken one', 'When it happens', 'Only if you’re happy to share it.'],
      ['Last orders', 'For [occasion], please order by [date]. Pieces with a name on take [days] longer, and I can’t take those back unless something’s wrong.', 'A parcel, ready to go', 'Five weeks before', 'Leave yourself a spare week.'],
    ],
  },
  authors: {
    lead: 'People buy books when they’re reminded of one at the right moment, in a shop, by a friend or on a phone. You can help with all three.',
    facts: [
      ['Three in ten are impulse buys', 'NielsenIQ says 30% of UK book purchases in the year to July 2026 weren’t planned at all. Another 28% were planned down to the book and the time.', ['Impulse vs planning (NielsenIQ)', 'https://nielseniq.com/global/en/insights/commentary/2026/impulse-vs-planning-how-do-uk-consumers-shop-for-books/']],
      ['Friends and bookshops came first', 'In 2022, Nielsen asked 1,293 people in the UK aged 14 to 25 how they find books. 41% said friends and 36% bookshops. Online, it was YouTube (34%), then TikTok (32%).', ['Young adults discovering books (The Bookseller)', 'https://thebookseller.com/news/youtube-narrowly-beats-tiktok-for-young-adults-discovering-books-online-according-to-nielsen-report']],
      ['Two seasons', '“Summer reading books” peaked in July in all four years. “New books” is at its highest in November.', ownSearches, 'July'],
    ],
    plan: [
      ['Where', 'Go where you already chat about books. Instagram and Facebook groups suit most writers, and Bluesky is worth a look too.'],
      ['How often', 'Twice a week between books, and daily for the week you launch. Then stop and write.'],
    ],
    dates: [
      ['World Book Day', '04/03/2027', 'Early January', 'School visits, and what you charge'],
      ['Summer reading', 'June and July', 'Mid May', 'Which of your books suits a beach, and why'],
      ['Autumn releases', 'September and October', 'Late July', 'How to order early from a bookshop'],
      ['Signed copies', 'November and December', 'Mid October', 'Where to get one, and by when'],
    ],
    drafts: [
      ['It starts like this', '“[First line].” I wrote that [when and where], and it’s the only line that [what happened to it].', 'The page, or your notebook', 'Any week', 'Check your contract if you have a publisher.'],
      ['Read this next', 'If you liked [your book], try [another book] by [author]. They both have [thing in common], but [difference].', 'The two books side by side', 'Once a month', 'Label it if you were sent the book free.'],
      ['I’ll be in [town]', 'I’m signing at [bookshop] on [date] from [time]. Bring an old copy or buy one there. If you can’t come, ring them on [number] and I’ll sign one for you.', 'The shop front', 'Three weeks before', 'Ask the shop before you give out its number.'],
      ['What I had to look up', 'For [book], I needed to know [question]. It turns out [answer], according to [source].', 'Your notes', 'While you’re drafting', 'Check the fact twice.'],
      ['It’s out', '[Title] is out today. It’s about [one sentence], for people who like [type of book]. You can get it from [shops], or ask your library.', 'The real book in your hand', 'Launch day', 'Leave out any claim you can’t prove.'],
      ['Early readers wanted', 'I have [number] early copies of [title]. If you’d like one, tell me [detail] by [date]. Say what you honestly think. If you post about it, start with “Ad” and say the book was free.', 'A stack of proofs', 'Two months before', 'Never ask for a good review.'],
    ],
  },
  theatres: {
    lead: 'Most people like the idea of going. Price puts them off, and some aren’t sure it’s for them. Both are things a plain post can help with.',
    facts: [
      ['Willing, but put off by price', 'YouGov found in 2024 that 77% of Britons would be willing to see a show at the theatre, and 31% had been to one in the past year. Of those who hadn’t been or wouldn’t go, 57% named ticket prices among their top three reasons.', ['Why people don’t go to the theatre (YouGov)', 'https://yougov.com/en-gb/articles/48829-the-cost-of-theatre-tickets-is-the-main-reason-people-dont-go']],
      ['Cheaper seats would help', 'In May 2024, a survey of 2,016 adults in Great Britain for Norwich Theatre found that 55% said lower prices would encourage them to go more often. If you have cheaper seats, say so every time.', ['Cultural experiences research (Norwich Theatre)', 'https://norwichtheatre.org/britons-missing-vital-cultural-experiences-finds-new-research-by-norwich-theatre']],
      ['Panto starts early', '“Pantomime near me” begins to climb in September and peaked every December from 2022 to 2025, at more than five times its average month.', ownSearches, 'December'],
    ],
    plan: [
      ['Where', 'Facebook for families and groups who book together. Instagram for rehearsals, sets and cast.'],
      ['How often', 'Three or four a week in a run, one or two between shows.'],
    ],
    dates: [
      ['Spring season', 'February to April', 'Early January', 'One post per show, with the full price'],
      ['May half term, most of England', '31/05 to 04/06/2027', 'Late April', 'What suits which age, and how long it lasts'],
      ['Summer', 'July and August', 'Early June', 'Workshops, and where you’re touring'],
      ['Panto', 'November to January', 'Early September', 'Dates, relaxed shows and school bookings'],
    ],
    drafts: [
      ['[Show] in two sentences', 'It’s about [plot, without the ending]. It lasts [length] with [interval or not], and it’s right for [ages] because [reason].', 'A rehearsal photo everyone’s agreed to', 'When tickets go on sale', 'Mention strobes, loud bangs and strong language.'],
      ['Room tonight', 'There are [number] seats left for [show] at [time], from [price] with fees included. Book at [link], or pay at the door until [time].', 'The view from one of those seats', 'By lunchtime', 'Take it down when they’ve gone.'],
      ['Our cheapest seats', 'You can see [show] for [price] if you [condition]. They’re [where they are], and you can [see or not see] the whole stage.', 'The stage from that seat', 'The first week of sales', 'Be honest about pillars.'],
      ['How relaxed shows work', 'On [date] the lights stay [level], the doors [open or closed] and you can [what’s different]. Bring [items]. Questions? Ask [name] on [number].', 'The quiet space, empty', 'Six weeks before', 'Have your access team read it.'],
      ['A job you don’t see', '[Name] is our [job]. By the time you sit down, they’ve already [task] and [task].', 'Their hands or their desk', 'In rehearsals', 'Leave codes, keys and alarm panels out of shot.'],
      ['Home by [time]', '[Show] finishes at [time]. The last [bus or train] to [place] is at [time], from [stop]. That’s [minutes] on foot.', 'The front of the building at night', 'The week it opens', 'Check the timetable that week.'],
    ],
  },
  'musicians-and-bands': {
    lead: 'Fans find gigs on your page and through their friends. So make the page right first, then make each gig easy to pass on.',
    facts: [
      ['They look at your page', 'In early 2025 the Music Fans’ Voice survey heard from more than 8,000 people in the UK. 82% found events through an artist’s or venue’s profile. They chose to take part, so expect keen fans.', ['Music Fans’ Voice report (Promotion Centre)', 'https://promotioncentre.co.uk/blog/music-fans-voice-report-highlights-strong-support-for-live-music-sector/']],
      ['Then they tell a friend', 'In the same survey, 68% relied on recommendations from friends and family. A post with one date and one town is easier to forward than a tour poster.', ['Music Fans’ Voice report (Promotion Centre)', 'https://promotioncentre.co.uk/blog/music-fans-voice-report-highlights-strong-support-for-live-music-sector/']],
      ['Weddings in January, gigs in summer', '“Wedding band” peaked in January in all four years. “Gigs near me” is highest in June and July, and “music festivals” in June.', ownSearches],
    ],
    plan: [
      ['Where', 'Instagram for clips. Facebook for gig dates and private bookings. Use Discord if your fans like to talk to each other.'],
      ['How often', 'Each gig at least twice: when it’s announced and on the day. Add one clip a week if you can.'],
    ],
    dates: [
      ['Wedding bookings', 'January', 'Late December', 'A clip of the first dance, and your free dates'],
      ['Independent Venue Week', '25 to 31/01/2027', 'Early January', 'The small venue you love, and when you’re there'],
      ['Festivals', 'June to August', 'Late March', 'Your day, your stage and your time'],
      ['Autumn dates', 'September to November', 'Early July', 'One post for each town'],
      ['Parties', 'December', 'Early September', 'What you play and which nights are left'],
    ],
    drafts: [
      ['[Town], [date]', 'We’re at [venue] in [town] on [date]. Doors [time], us at [time]. Tickets are [price] with fees, from [link]. [Support act] are on first, so come early.', 'You, playing', 'When it’s announced', 'Add the age limit.'],
      ['New song', 'It’s called [title]. We wrote it about [subject] in [place], and it took [length of time]. Hear it at [link].', 'Where you wrote it', 'Release day', 'Agree who’s credited first.'],
      ['Book us', 'We play [style] for [events]. You get [number] of us for [length], we need [space and power], and it’s [price] within [distance].', 'You at an event, with permission', 'January', 'Say if travel costs extra.'],
      ['Last night', '[Town], you sang [song] louder than we did. Thank you to [venue] and to [name] on sound. Next stop is [town] on [date].', 'The room, from the stage', 'The morning after', 'Pick a wide shot over close-ups of the crowd.'],
      ['How this one goes', 'The [part] in [song] is played on [instrument]. It’s just [simple explanation]. Here’s [length] of it, slowly.', 'Hands on the instrument', 'Between gigs', 'Film it yourself so you own the clip.'],
      ['Tickets have moved', '[Gig] on [date] is now at [new venue]. Your ticket [still works or not]. If you can’t make it, ask [seller] for a refund by [date].', 'Plain words, large', 'The day you know', 'Pin it until the gig’s over.'],
    ],
  },
  'private-clinics': {
    lead: 'A lot more people are open to private care than know how it works or what it costs. If you explain those two things clearly, you’ll be more use than most.',
    facts: [
      ['Most would consider it', 'Public First asked 2,086 people for the private hospitals’ trade body in 2026. 71% would consider private healthcare if they needed treatment, and 40% said they were likely to use it in the next year.', ['Going Private 2026 (IHPN)', 'https://www.ihpn.org.uk/going-private-2026-headline-findings/']],
      ['Fewer know the cost', 'In the same research, 41% said they were familiar with what it costs, and 49% would know where to go for more information.', ['How much do people know? (IHPN)', 'https://www.ihpn.org.uk/going-private-2026-how-much-do-people-know-about-private-healthcare/']],
      ['One in six used it last year', 'Healthwatch England’s poll of 2,593 adults in England, in autumn 2025, found that 16% had used private health services in the past year. It was 9% in 2023.', ['Two-tier healthcare (Healthwatch England)', 'https://www.healthwatch.co.uk/news/2026-03-16/two-tier-healthcare-increases-confidence-timely-access-remains-low']],
      ['January for health checks', 'Searches for “health check” are highest in January, about a quarter above the average month.', ownSearches],
    ],
    plan: [
      ['Where', 'Facebook for local patients and families. Instagram for meeting the team. LinkedIn, which we’re still adding, for employers.'],
      ['How often', 'Once a week, checked by a clinician. It’s better to post less than to correct something later.'],
    ],
    dates: [
      ['Health checks', 'January', 'Early December', 'Who a check helps, what it finds and what it can’t'],
      ['Travel health', 'May to July', 'Early March', 'How many weeks ahead to come'],
      ['Sun and skin', 'June to August', 'Mid May', 'What to look for, and when to be seen'],
      ['Winter hours', 'December', 'Late November', 'When you’re shut and who to call'],
    ],
    drafts: [
      ['What you’ll pay', 'A first appointment is [price] for [length]. That includes [items]. Tests cost extra: [test] is [price]. [How you agree each test with the patient first].', 'The price list, easy to read', 'Every quarter', 'Match it to your website.'],
      ['Meet Dr [name]', 'Dr [name] is a [job title] who trained in [place]. They’re here on [days], and people often ask them about [topic].', 'A plain portrait', 'When someone joins', 'Check their entry on the GMC register.'],
      ['How long is the wait?', 'This week, the next [type of appointment] is on [day]. If your symptoms are [warning signs], don’t wait for us. [What to do].', 'The empty waiting room', 'Mondays', 'Change it as soon as it’s wrong.'],
      ['Should I have a health check?', 'It might help if [who it suits]. It probably won’t if [who it doesn’t]. The NHS offers [service] free to [group], so look at that first.', 'A blood pressure monitor', 'January', 'Ask a clinician to approve it.'],
      ['After your appointment', 'We’ll send [what] to you within [time]. [What you send to their GP, and how they agree to it]. If you need [next step], we’ll explain [options and costs].', 'A letter with nothing on it', 'Any week', 'No real letters, even blurred.'],
      ['We’re closed on [dates]', 'We’ll be back on [date]. Until then, call [number] for advice, or [emergency number] if it can’t wait. For repeat [items], ask by [date].', 'Your front door', 'Two weeks before', 'Give the right numbers for your nation.'],
    ],
  },
  'wedding-venues': {
    lead: 'Once a couple gets in touch, it often moves fast. The work your posts do comes before that, when they’re deciding which three places to write to.',
    facts: [
      ['Four weeks to decide', 'Bridebook’s 2026 report uses data from more than 7,000 UK couples. 79% booked their venue within four weeks of first contact. The report doesn’t say how the couples were chosen, and Bridebook sells to venues.', weddingReport],
      ['Money runs over', 'Hitched asked 2,020 newlyweds about weddings in 2025. The average came to £21,990, and 56% had gone over budget. A clear total from you is a kindness.', ['Average cost of a wedding (Hitched)', 'https://www.theknotww.com/press-releases/the-average-cost-of-a-wedding-in-2026-around-21990-according-to-hitched']],
      ['January, then August', '“Wedding venues near me” is highest in January, about 30% above average, with another rise in July and August. “Wedding fairs near me” peaks in January too, and climbs again in September.', ownSearches],
    ],
    plan: [
      ['Where', 'Instagram for the look of the place. Facebook for parents, open days and local suppliers. Pinterest is popular for weddings, and we’re still adding it.'],
      ['How often', 'Three a week from January to March, then one or two. Pin your prices and free dates to the top.'],
    ],
    dates: [
      ['New year enquiries', 'January', 'Early December', 'Prices, free dates and your next open day'],
      ['Spring open day', 'March', 'Late January', 'When to come, and who you’ll meet'],
      ['Summer weddings', 'May to September', 'Early April', 'Real days, with everyone’s permission'],
      ['Autumn fairs', 'September and October', 'Mid August', 'Your stand, and one thing to see there'],
    ],
    drafts: [
      ['The full cost for [number] guests', 'A [day] in [month] for [number] people is [total]. That covers [list]. It doesn’t cover [list]. The deposit is [amount], and here’s what happens if you cancel: [link].', 'The room set for that number', 'January', 'Include every charge they can’t avoid.'],
      ['Dates we still have', 'In [year], we’re free on [dates]. [Cheapest day] costs [price] less than a Saturday.', 'A calendar page', 'Once a month', 'Take off dates as they go.'],
      ['Plan B', 'If it rains, you’ll marry in [place] and have photos at [place]. We decide by [time] on the day, with [who].', 'The indoor space, honestly lit', 'Spring', 'Don’t hide a marquee charge.'],
      ['[Names] in [month]', '[Names] chose [detail] and [detail]. Their favourite moment was [their words]. Photo by [photographer].', 'One picture they’ve both approved', 'Four weeks after', 'Ask the photographer as well as the couple.'],
      ['Come and look round', 'We’re open on [date] from [time] to [time]. You’ll meet [people], and [how you follow up]. Tell us if you need [access].', 'The door, open', 'Five weeks before', 'Say how you’ll follow up, and stick to it.'],
      ['Who we work with', 'You can bring your own [suppliers]. For [service], you need to use [name], because [reason]. They charge [price].', 'The kitchen or the stage', 'Any month', 'Say if you earn a commission.'],
    ],
  },
  'clothing-brands': {
    lead: 'Over half of UK adults say social media influences the clothes they buy. Whether they keep them is about fit and cloth, so give people the facts before they order.',
    facts: [
      ['Many say it sways what they buy', 'Oxfam’s survey of 3,037 UK adults, in July 2026, found that 57% say social media influences the clothes they buy.', ['State of Style (Censuswide for Oxfam)', 'https://www.oxfam.org.uk/documents/1141/Oxfam_SHS_State_of_Style_Report.pdf']],
      ['Even when they weren’t looking', 'In the same survey, 64% had bought clothes they weren’t looking for after seeing them on social media, an app or a shopping site. Help people choose well before they order.', ['State of Style (Censuswide for Oxfam)', 'https://www.oxfam.org.uk/documents/1141/Oxfam_SHS_State_of_Style_Report.pdf']],
      ['Sizes don’t match', 'Popsy, a clothing brand, asked 1,813 of its own customers in June 2026. 73% had returned something they bought online in the past year because it didn’t fit as they expected, and only 1% said their size was the same from brand to brand.', ['Fit report 2026 (Popsy Clothing)', 'https://www.popsyclothing.co.uk/blogs/news/popsy-fit-fix-report-2026-online-clothing-sizing-uk']],
      ['Coats in September', '“Winter coats” reaches two and a half times its average in September. “Summer dresses” peaks between May and July, and “party dresses” peaked every November.', ownSearches],
    ],
    plan: [
      ['Where', 'Instagram for outfits and fabric. Facebook for your shop’s regulars. TikTok and Pinterest matter in fashion, and we’re still working on both.'],
      ['How often', 'Three or four a week. One new thing, one way to wear it, one honest answer about fit.'],
    ],
    dates: [
      ['Wedding guests', 'April to July', 'Early March', 'Lengths, sleeves and what to do about shoes'],
      ['Summer', 'May to July', 'Mid April', 'Linen, cotton and how to wash them'],
      ['Coats and knits', 'September to November', 'Late August', 'Weight, lining and room for a jumper'],
      ['Party clothes', 'November and December', 'Mid October', 'The last day to order, and to swap a size'],
    ],
    drafts: [
      ['How the [item] fits', '[Name] is [height] and wears a [size]. [Name] is [height] and wears a [size]. It’s [snug or loose] on the [part], so if you’re between sizes, go [up or down].', 'Two or three real people', 'With each new style', 'Get their agreement, and don’t retouch.'],
      ['What it’s made of', 'The [item] is [percentage] [fibre] and [percentage] [fibre]. It feels [description], it [creases or doesn’t], and you wash it at [temperature].', 'The cloth, very close', 'Every week', 'Copy the figures from the label.'],
      ['Three ways with one [item]', 'With [item] for [place]. With [item] for [place]. With [item] when it’s cold. I’d start with [choice].', 'The three outfits, laid flat', 'Midweek', 'Tag any brand you were given things by.'],
      ['Back in stock', 'The [item] is back in [sizes]. We have [number] of each. It’s [price], and postage is [price] or free if you collect.', 'It on a hanger', 'The day it lands', 'Update it when a size goes.'],
      ['Where it comes from', 'This [item] was [made or finished] in [place] by [maker]. We know that because [proof]. We don’t yet know [gap], and [what you’re doing about it].', 'The label or the workshop', 'Once a month', 'Don’t use “sustainable” or “ethical” to sum it up.'],
      ['Sending it back', 'Bought it online? You have [number] days to tell us, then [number] to send it. Postage is [who pays]. In the shop, we [your policy].', 'A parcel and a label', 'December and January', 'Don’t offer less than the law does.'],
    ],
  },
};
