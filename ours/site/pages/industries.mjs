// OURS (2026-12-22): the researched part of the trade guides: what we know about
// how customers choose, where and how often to post, when to start for each
// busy time in 2027, and posts to fill in. Keyed by the slug in trades.mjs.
// build-pages.mjs puts these sections on each trade page that has an entry.
//
// Rules for this file (FORK_RULES.md, product rules):
// - A [bracket] in a draft is a fact only the owner can give. Never fill one in.
// - Each figure names its source and says who was asked. Leave out claims with
//   no sample size. Nobody has measured which posts bring bookings, so never
//   promise that they do.
// - Where no UK survey we'd trust exists, say so in the lead.
// - Advice with no study behind it is called our suggestion.
// - No real business is named as an example, and nothing is said about price or
//   the trial here.
// - British English, DD/MM/YYYY. Field text is plain (escaped by the build).
import { table } from './basics.mjs';

export const INDUSTRIES_CHECKED = '22/12/2026';

const ofcom = ['Online Nation 2026 (Ofcom)', 'https://www.ofcom.org.uk/siteassets/resources/documents/research-and-data/online-research/online-nation/2026/online-nation-2026-report.pdf'];

// Monthly UK Google search volumes, 2022 to 2025, from our own OpenSEO project (22/12/2026).
// There is no public page to link to, so the site names it without a link.
const ownSearches = ['Our look at UK Google searches, 2022 to 2025'];

export const industries = {
  'restaurants-and-cafes': {
    lead: 'Posts rarely choose the restaurant for someone. They remind people who already like you, and fill the days they’d otherwise forget.',
    facts: [
      ['Past visits matter most', 'In a 2026 survey of 29,190 UK guests, 42% chose a place from past experience and 33% from a recommendation. Only 4% named social media as the reason.', ['Hospitality social media figures (Joli, from 125 Data & Insights)', 'https://joliapp.com/resources/hospitality-social-media-stats/']],
      ['But they do look you up', 'In an August 2025 survey of 755 people in Britain, 32% used social media to learn about a venue and 27% used Google Maps.', ['Consumer habits study (CGA by NIQ)', 'https://nielseniq.com/global/en/news-center/2025/cga-reputation-study-reveals-ai-and-economic-pressures-driving-new-uk-consumer-habits-in-hospitality/']],
      ['Friends’ posts help', 'In the same August 2025 survey, 58% said they’d be more likely to visit a place if friends posted about it. Give people something worth photographing, and thank them when they share it.', ['Consumer habits study (CGA by NIQ)', 'https://nielseniq.com/global/en/news-center/2025/cga-reputation-study-reveals-ai-and-economic-pressures-driving-new-uk-consumer-habits-in-hospitality/']],
    ],
    plan: [
      ['Where', 'Start with Instagram for the food and Facebook for families, regulars and events. Keep your hours and menu right on Google too.'],
      ['How often', 'Three posts a week: something to book, a dish and a person. Add a same-day story when you have tables free.'],
    ],
    dates: [
      ['Valentine’s Day', '14/02/2027', 'Second week of January', 'Set menu and how to book'],
      ['Mother’s Day', '07/03/2027', 'First week of February', 'Lunch first, then other sittings'],
      ['Easter weekend', '26/03 to 29/03/2027', 'Early March', 'Opening hours for all four days'],
      ['Beer garden weather', 'From May', 'The first warm day in late April', 'A photo of the garden today'],
      ['Christmas parties', 'December 2027', 'Late August', 'Menu, group sizes and deposit terms'],
    ],
    drafts: [
      ['This week’s special', 'This week’s special is [dish], with [two or three main ingredients]. It’s on from [day] to [day], or until it runs out. [How to book or order].', 'The real dish, by a window', 'Tuesday or Wednesday', 'Check the ingredients with the kitchen. If you give a price, make it the full price.'],
      ['Tables free tonight', 'We have [number] tables left this evening from [time]. If you fancy [type of food], call [number] or book at [link].', 'The room as it looks now', 'Same day, before 4pm', 'Only post it when it’s true. Delete it once you’re full.'],
      ['Sunday lunch reminder', 'Sunday lunch is served from [time] to [time]. This week it’s [roast options], with [vegetarian option]. Book at [link] or call [number].', 'Last Sunday’s plate', 'Thursday', 'Use this week’s real options.'],
      ['A date to book for', '[Occasion] is on [date]. We’re open [hours] with [menu type] at [total price] a person. Book by [date] at [link].', 'Last year’s table, or the menu', 'Four to six weeks before', 'Include any compulsory service charge in the price.'],
      ['Meet the person who makes it', '[First name] has been [role] here since [year]. The dish they’re proudest of is [dish]. Say hello when you’re next in.', 'The person at work', 'Any quiet week', 'Ask them first, and check the year.'],
      ['Bank holiday hours', 'Our hours this bank holiday: [day] [hours], [day] [hours]. The kitchen closes at [time]. [Booking advice].', 'The front door', 'A week before, then the day before', 'Change your hours on Google at the same time.'],
    ],
  },

  'hair-and-beauty-salons': {
    lead: 'People ask friends, then check your prices, your location and your work. Show real results, then use your posts to fill gaps in the diary.',
    facts: [
      ['Price, location and word of mouth', 'In a survey of 716 salon guests in the UK and Ireland at the end of 2024, price and location were the top reasons for choosing a new salon, and 61% rely on word of mouth. Make your prices and location easy to find.', ['Client survey (Phorest, in Hairdressers Journal)', 'https://hji.co.uk/phorest-consumer-survey-results-2025-future-salon-success']],
      ['Lots of people book late', 'Treatwell’s own figures for 2025 to 2026 say 47% of its appointments are booked within 24 hours and 52% outside normal working hours. It doesn’t say whether that’s the UK only. A gap tomorrow is still worth a post today.', ['Booking trends 2026 (Treatwell, in Professional Beauty)', 'https://professionalbeauty.co.uk/beauty-booking-trends-appointments-booked-within-24-hours']],
      ['The second visit is the hard one', 'The same report puts new client retention at 29%. Aftercare tips and a reminder give people a reason to come back.', ['Client survey (Phorest, in Hairdressers Journal)', 'https://hji.co.uk/phorest-consumer-survey-results-2025-future-salon-success']],
    ],
    plan: [
      ['Where', 'Start with Instagram for your work and Facebook for regulars and local people. Keep your services and hours right on Google too.'],
      ['How often', 'Three posts a week: two results and one gap or tip. Try posting gaps on Sunday evening, then again on the day.'],
    ],
    dates: [
      ['Bridal hair and make-up', 'January to April', 'Early January', 'Trials, and how far ahead to book'],
      ['Spray tans', 'May and June', 'Mid April', 'Patch tests, and timing before an event'],
      ['Summer holidays', 'July and August', 'Mid June', 'Nails, lashes and cuts before going away'],
      ['Back to school', 'Late August', 'Early August', 'Children’s appointments'],
      ['Christmas', 'December 2027', 'Early November', 'Which weeks are nearly full'],
    ],
    drafts: [
      ['One result, explained', '[First name] wanted [what they asked for]. We did [service] over [time]. It will need [upkeep] in about [number] weeks. To talk about yours, book a consultation at [link].', 'Before and after, in the same light and from the same angle', 'Tuesday to Thursday', 'Get written permission. Don’t use filters.'],
      ['A gap this week', '[Stylist] has a gap on [day] at [time], enough for [service]. Book at [link] or message us.', 'The chair, or a recent result', 'Sunday evening, then the day before', 'Take it down when it goes.'],
      ['Make it last', 'If you’ve just had [service], here’s how to keep it looking good: [tip one], [tip two]. Ask us if you’re unsure.', 'The product or the technique', 'The week after a busy spell', 'Use tips your team really gives, with no medical claims.'],
      ['How long it really takes', 'A [service] here usually takes [time] and starts from [total price]. Longer or thicker hair may need more. We’ll always tell you before we start.', 'Mid-appointment, with permission', 'Any week', 'Your “from” price must be one people really pay, with any VAT included. Only promise to tell people first if you always do.'],
      ['Meet the stylist', '[First name] works [days] and loves doing [type of work]. Trained in [real training]. Book with them at [link].', 'Them at work', 'When someone joins, then twice a year', 'Check the training and the spelling with them.'],
      ['First visit', 'Never been in? You’ll be met by [name], we’ll talk through what you want, and nothing starts until you’ve agreed the price. Parking is [where].', 'The front door and reception', 'Once a month', 'Only promise what always happens.'],
    ],
  },

  tradespeople: {
    lead: 'A recommendation is still the most common way people find a trader. Your posts help people see that you’re real, local and tidy when they check you out.',
    facts: [
      ['Recommendations come first', 'Citizens Advice asked 3,438 people who had used a trader. 36% were referred by someone they knew, 27% went back to a trader they’d used before and 11% found one on social media.', ['Home repairs report 2026 (Citizens Advice)', 'https://assets.ctfassets.net/mfz4nbgura3g/2WtMrQD2Ys1imNe2OnsHBS/230d28ee70c9240be911fcd39411db25/Built_to_fail__How_the_home_repairs_market_is_failing_consumers_FINAL.pdf']],
      ['Trust is what people struggle with', 'In the same research, 55% found it difficult to find a trader they trusted to do good work, and only 10% had checked qualifications. Make yours easy to check.', ['Home repairs report 2026 (Citizens Advice)', 'https://assets.ctfassets.net/mfz4nbgura3g/2WtMrQD2Ys1imNe2OnsHBS/230d28ee70c9240be911fcd39411db25/Built_to_fail__How_the_home_repairs_market_is_failing_consumers_FINAL.pdf']],
      ['Finished jobs are the most common post', 'In a 2026 survey of 501 UK tradespeople and small business owners who use social media, 49% post finished projects and 34% post before and afters. 20% have been asked to take something down.', ['Trades and social media (Markel)', 'https://www.markeluk.com/knowledge-centre/trades-and-social-media-uk']],
    ],
    plan: [
      ['Where', 'Start with your Facebook Page. Add Instagram if your work looks good in photos, such as kitchens, bathrooms or joinery. In local Facebook groups, write a post by hand and follow the group’s rules.'],
      ['How often', 'Two posts a week is plenty: one job, and one reminder or bit of proof. Take photos on site and write them up once a week.'],
    ],
    dates: [
      ['Lofts and bathrooms', 'January and February', 'Between Christmas and New Year', 'A finished project and your next free slot'],
      ['Fencing and patios', 'February to April', 'Late January', 'Storm repairs, then spring jobs'],
      ['Boiler services', 'September to November', 'Late August', 'Book before the cold'],
      ['Gutters and roofs', 'September to January', 'Early September', 'Check before winter, then after storms'],
      ['Boiler repairs', 'October to January', 'The first cold week', 'What to check before calling'],
    ],
    drafts: [
      ['A finished job', 'Finished in [town] this week: [job]. The problem was [problem]. We [what you did], and it took [days]. If you have something similar, send a photo to [number].', 'A wide shot in daylight, once it’s tidy', 'The day you finish', 'Ask the customer. Name the town, never the street.'],
      ['Before and after', 'Before: [what was wrong]. After: [what’s there now]. The part you can’t see is [hidden work], which we did because [real reason].', 'The same spot, before and after', 'Any week', 'Use your own photos of the same job.'],
      ['Seasonal reminder', '[Month] is a good time to get your [boiler, gutters or roof] checked, before [reason]. We have [number] slots in [week]. Call [number].', 'You doing that check', 'Two to four weeks before the rush', 'Give real slots, and don’t scare people.'],
      ['How to check us', 'Before you let anyone in, check them. We’re registered with [body], number [number], and insured for [amount]. You can look us up at [link].', 'Your ID card, showing only what you’re happy to share', 'Every couple of months', 'It must be current on the day you post.'],
      ['What affects the price', 'People ask what a [job] costs. It depends on [thing one], [thing two] and [thing three]. We visit, measure and write it down before you decide.', 'Measuring up', 'Any week', 'Only say this if you always do it, and only call the visit free if it always is.'],
      ['Working near you', 'We’re in [area] on [days] this week. If you’ve been meaning to get [job] looked at, we can call in while we’re nearby.', 'The van, with the number plate hidden', 'Monday', 'Don’t name the street or show a customer’s home.'],
    ],
  },

  'estate-agents': {
    lead: 'Buyers will find the home on a portal. Your posts are for the people who might sell or let next year, so show what you know about the area.',
    facts: [
      ['Nearby sales matter most', 'In a YouGov survey of about 1,000 UK sellers, the top reason for choosing an agent was a good local presence and other sales nearby. 20% picked it.', ['How sellers choose agents, 2025 (Zoopla)', 'https://www.zoopla.co.uk/press/releases/zoopla-identifies-whats-really-driving-how-sellers-choose-agents-in-2025-and/']],
      ['Past clients come back', 'In the same survey, 30% had used their agent before and 14% were recommended by family or friends. Keep in touch after the move.', ['How sellers choose agents, 2025 (Zoopla)', 'https://www.zoopla.co.uk/press/releases/zoopla-identifies-whats-really-driving-how-sellers-choose-agents-in-2025-and/']],
      ['You’ll be compared', 'In the same survey, 49% said they would get three agents round to see their home, and 15% choose just one. It helps if they already know your name.', ['How sellers choose agents, 2025 (Zoopla)', 'https://www.zoopla.co.uk/press/releases/zoopla-identifies-whats-really-driving-how-sellers-choose-agents-in-2025-and/']],
    ],
    plan: [
      ['Where', 'Start with Facebook for local homeowners, and Instagram for homes and the area. Keep your office details right on Google too.'],
      ['How often', 'Three posts a week: one property, one about the area and one bit of advice. If you list more homes than that, choose the best.'],
    ],
    dates: [
      ['New Year valuations', 'January to March', 'Boxing Day', 'What has sold nearby, and how to book a valuation'],
      ['Spring market', 'March to May', 'Late February', 'Getting ready to sell, and garden photos'],
      ['Lettings rush', 'July to September', 'Late June', 'Advice for landlords, and move dates'],
      ['Quieter weeks', 'November and December', 'October', 'Plans for January, and thanks to past clients'],
    ],
    drafts: [
      ['Sold near you', 'Sold in [area]: a [number]-bedroom [type]. It had [number] viewings in [time]. If you’re wondering what yours might fetch, we’ll come and look: [link].', 'The outside of the home, with permission', 'Once the sale is legally binding', 'Don’t reveal the price or the owners without their agreement.'],
      ['New on the market', 'New in [area]: [number] bedrooms, [best true feature]. [Price], [tenure], [any lease costs], EPC rating [rating], council tax band [band]. Viewings from [date]. Details at [link].', 'The best room', 'Thursday', 'Every detail must match the listing. Copy the rating from the EPC, and order one before you advertise. If the home is exempt, say so.'],
      ['To let', 'To let in [area]: [number]-bedroom [type], [one rent] a month, free from [date]. Deposit [amount], EPC rating [rating], council tax band [band]. Book a viewing at [link].', 'The living space', 'When it’s listed', 'In England, give one rent, never a range or “offers over”. In Scotland, add the registration numbers. Copy the rating from the EPC, and order one before you advertise. Agents in England must also link to their fees.'],
      ['Living in the area', 'Three things people like about [area]: [true thing], [true thing] and [true thing]. The station is [number] minutes’ walk from [place].', 'A street or a park', 'Any week', 'Time the walk yourself. Avoid saying who an area suits.'],
      ['A seller asked us', '“[Real question]” The short answer is [answer]. Every sale is different, so ask us about yours: [contact].', 'The person answering', 'Any week', 'Leave out names, and don’t give legal or tax advice.'],
      ['Before a valuation', 'Having your home valued? Have these ready: [boiler dates], [lease details], [planning papers]. It helps us, or anyone, give you a fair figure.', 'Papers on a table', 'January and March', 'Keep it useful whichever agent they choose.'],
    ],
  },
  accountants: {
    lead: 'We found no current UK survey we’d trust on how small businesses choose an accountant. So use posts to remind the clients you have, and to sound like a person to the people they send your way.',
    facts: [
      ['November is when people look', 'UK Google searches for “accountant near me” are highest in November, dip in December, then are above average from January to March.', ownSearches],
      ['A new group starts in April 2027', 'Sole traders and landlords with qualifying income over £30,000 in the 2025 to 2026 tax year must use Making Tax Digital for Income Tax from 06/04/2027. Many will have questions.', ['When to sign up for Making Tax Digital (GOV.UK)', 'https://www.gov.uk/guidance/check-when-to-sign-up-for-making-tax-digital-for-income-tax']],
    ],
    plan: [
      ['Where', 'Start with Facebook, for sole traders and landlords. Add Instagram if someone is happy to answer questions on camera. Keep your office details right on Google too.'],
      ['How often', 'Two posts a week. Write the year’s deadline reminders in one sitting, so January looks after itself.'],
    ],
    dates: [
      ['Self Assessment', '31/01/2027, a Sunday', 'Early January', 'File, pay, and what to do if you can’t pay'],
      ['Making Tax Digital, over £30,000', '06/04/2027', 'January', 'Who has to join and how to sign up'],
      ['New tax year', '06/04/2027', 'Mid March', 'What to do by 5 April'],
      ['Second payment on account', '31/07/2027', 'Early July', 'Who pays and how to ask to reduce it'],
      ['Looking for an accountant', 'November to January', 'Late October', 'What it costs and how to switch'],
    ],
    drafts: [
      ['One deadline', '[Deadline] is on [date]. It affects you if [who it covers]. What to do now: [one step]. The official page is here: [GOV.UK link].', 'A plain card with the date', 'Three weeks before, then one week before', 'Check GOV.UK on the day you post.'],
      ['What to send us', 'To finish your return on time we need [item], [item] and [item] by [date]. Not sure where to find one? Reply and we’ll tell you.', 'A tidy folder', 'Early January', 'Use your real cut-off date.'],
      ['A question this week', '“[Real question]” For most [type of client], [short answer]. It’s different if [exception]. This is for the [year] tax year.', 'You, answering on camera', 'Any week', 'Leave out names and details. Keep it general.'],
      ['Who does your books', '[First name] looks after [type of client] and has been here since [year]. Clients usually ask them about [topic].', 'Them at work', 'Any quiet week', 'Ask them first.'],
      ['What affects your fee', 'Our fee for [service] starts at [price including VAT] for [period]. It covers [items]. It doesn’t cover [items].', 'A simple list', 'November', 'The price must be one people really pay.'],
      ['Changing accountant', 'Thinking of changing accountant? You tell us, we write to your old one, and they pass on [what is handed over]. It usually takes about [your real time].', 'Your desk or front door', 'February', 'Only describe what you really do. Don’t criticise other firms.'],
    ],
  },

  'dental-practices': {
    lead: 'Lots of adults are anxious about the dentist, so calm posts help. Show who they’ll see, what it costs and what happens at a first visit.',
    facts: [
      ['Many adults feel anxious', 'The Adult Oral Health Survey 2023 interviewed 2,285 adults in England. 40% of adults with natural teeth had moderate or severe dental anxiety and another 15% had extreme anxiety.', ['Adult Oral Health Survey 2023 (GOV.UK)', 'https://www.gov.uk/government/statistics/adult-oral-health-survey-2023/service-use-and-barriers-to-accessing-care']],
      ['People can’t always find NHS care', 'In the same survey, 39% of those who’d used private care said it was because they couldn’t find an NHS dentist. Say clearly which patients you’re taking.', ['Adult Oral Health Survey 2023 (GOV.UK)', 'https://www.gov.uk/government/statistics/adult-oral-health-survey-2023/service-use-and-barriers-to-accessing-care']],
      ['Cost affects what people choose', 'In the same survey of adults in England, 30% said cost had influenced the type of dental care they chose, and 23% had delayed treatment because of it. Put your prices where people can see them.', ['Adult Oral Health Survey 2023 (GOV.UK)', 'https://www.gov.uk/government/statistics/adult-oral-health-survey-2023/service-use-and-barriers-to-accessing-care']],
    ],
    plan: [
      ['Where', 'Start with Facebook for families and older patients. Add Instagram if you do cosmetic work or braces. Keep your hours and phone number right on Google too.'],
      ['How often', 'One or two posts a week, each checked by a clinician. Getting it right matters more than posting more.'],
    ],
    dates: [
      ['New Year check-ups', 'January', 'Late December', 'New patient places and what a check-up costs'],
      ['National Smile Month', 'Mid May to mid June', 'Early May', 'One tip a week. Check the dates first'],
      ['Before school starts', 'Late August', 'Early August', 'Children’s check-ups'],
      ['Mouth Cancer Action Month', 'November', 'Late October', 'What you check for at an appointment'],
      ['Christmas closing', 'December', 'Early December', 'Opening hours and who to call'],
    ],
    drafts: [
      ['Taking new patients', 'We’re taking new [NHS or private] patients at [practice]. The first visit takes about [time] and costs [total price]. Call [number] or book at [link].', 'Your reception', 'January, then whenever it’s true', 'Take it down when you’re full.'],
      ['Your first visit', 'Been a while? At a first visit [name, GDC number] will [step one] and [step two], then talk you through any options and costs. Nothing starts until you say so.', 'The dentist you’ll meet', 'January or September', 'Only promise what always happens.'],
      ['If you’re nervous', 'Lots of people find the dentist hard. Tell us when you book. We can offer [real options], and you can stop us at any time by [signal].', 'A calm room', 'Any week', 'List only what you really offer.'],
      ['Meet the team', '[First name], [registered title] (GDC [number]), joined us in [year]. Outside work they [true detail].', 'Them at work', 'When someone joins', 'Use the exact title. Only say “specialist” if they’re on a GDC specialist list.'],
      ['What it costs', 'A [treatment] here costs [total price], including [items]. It may not suit everyone, so we check first at an assessment, which costs [price].', 'A simple price card', 'Any week', 'Never list Botox or any other prescription-only medicine.'],
      ['When we’re closed', 'We’re closed from [date] to [date]. If you need urgent dental care, call [your emergency number or local service]. We’re back on [date].', 'Plain text', 'Before each holiday', 'Check the urgent care number for your nation.'],
    ],
  },

  'independent-shops': {
    lead: 'We found no reliable UK figure for how many shop sales start on social media. What we can show is when people look for gifts, and what growing shops spend time on.',
    facts: [
      ['Growing shops tell their story', 'In a 2026 survey of 650 independent retailers in England, Scotland and Wales, 39% of growing shops were putting effort into telling their brand’s story, against 20% of shrinking ones. That doesn’t prove one causes the other.', ['Voices of Retail 2026 (Faire and Spring Fair)', 'https://www.springfair.com/news/voices-retail-2026-high-street-refuses-stand-still']],
      ['Gift searches start early', 'UK Google searches for Mother’s Day gifts are already twice their average in February, then peak in March.', ownSearches],
      ['Summer counts too', 'Searches for “gift shop near me” are highest in December, but August comes second.', ownSearches],
    ],
    plan: [
      ['Where', 'Use Instagram for the things you sell and Facebook for local people and events. Keep your opening hours right on Google too.'],
      ['How often', 'Three posts a week: two items, and one from behind the counter or about your hours.'],
    ],
    dates: [
      ['Valentine’s Day', '14/02/2027, a Sunday', 'Mid January', 'Orders and collection times'],
      ['Mother’s Day', '07/03/2027', 'First week of February', 'Gifts by price and last posting date'],
      ['Father’s Day', '20/06/2027', 'Mid May', 'Gifts by price'],
      ['Summer visitors', 'August', 'Mid July', 'Small things to take home'],
      ['Small Business Saturday', '04/12/2027', 'Early November', 'What you’ll have on in the shop'],
      ['Christmas', 'December 2027', 'Early October', 'Late opening and last order dates'],
    ],
    drafts: [
      ['Just in', 'New in today: [item] by [maker], [total price]. We have [number]. We’re open until [time], or message us and we’ll keep one for you until [day].', 'The item in someone’s hand', 'The day it arrives', 'Give the real number, and do keep it aside.'],
      ['Gifts under a price', 'Looking for a [occasion] gift under [amount]? Three we like: [item and price], [item and price], [item and price].', 'The three items together', 'Three to four weeks before', 'Check the prices are right today.'],
      ['Who makes it', '[Item] is made by [maker] in [place]. We found them [how]. We stock it because [real reason].', 'The maker, with permission', 'Any week', 'Only say handmade or local if it is.'],
      ['Late opening', 'We’re open until [time] on [date]. There’ll be [what’s on]. You can park at [where].', 'The shop lit up', 'A week before, then on the day', 'Change your hours on Google too.'],
      ['Last order dates', 'For [occasion], order by [date] for delivery or by [date] to collect. After that, pop in and we’ll help you choose.', 'A wrapped order', 'Two weeks before', 'Check your courier’s dates.'],
      ['Why we opened', 'We opened on [street] in [year] because [true reason]. The first thing we sold was [item].', 'An old photo', 'The shop’s birthday', 'Check the dates.'],
    ],
  },

  'gyms-and-studios': {
    lead: 'People join to feel stronger and better, and many are nervous about walking in. Make a first visit feel possible, then say when to come.',
    facts: [
      ['It’s not only about looks', 'In a UK study of more than 10,000 members, past members and possible members, 82% wanted physical strength and fitness and 79% wanted better mental health.', ['Consumer engagement report 2024 (ukactive, in HCM)', 'https://leisureopportunities.co.uk/news/UK-Actives-first-Consumer-Engagement-report-deep-dives-into-motivations-for-joining-and-leaving-gyms/353222']],
      ['Confidence gets in the way', 'In the same study, 43% of possible members said they lacked the confidence to go. Show the person who’ll meet them.', ['Consumer engagement report (ukactive)', 'https://ukactive.com/news/national-report-reveals-growing-consumer-demand-for-gyms-and-leisure-centres-as-ukactive-calls-for-government-to-slash-health-costs-for-nhs-and-business/']],
      ['So does the cost', 'The price put off 69% of possible members in that study. If you have a single class price or a short pass, say so.', ['Consumer engagement report (ukactive)', 'https://ukactive.com/news/national-report-reveals-growing-consumer-demand-for-gyms-and-leisure-centres-as-ukactive-calls-for-government-to-slash-health-costs-for-nhs-and-business/']],
    ],
    plan: [
      ['Where', 'Use Instagram for classes and coaches, and Facebook for local people and events. Keep your timetable and hours right on Google too.'],
      ['How often', 'Three posts a week: class spaces, a person and a tip.'],
    ],
    dates: [
      ['New Year', 'January', '27 December', 'Beginner starts, with no talk of bodies'],
      ['Lighter evenings', 'March and April', 'Early March', 'Outdoor sessions and charity runs'],
      ['Summer', 'July and August', 'Mid June', 'Short passes and easy ways back in'],
      ['Back to routine', 'September and October', 'Mid August', 'New timetable and beginner courses'],
      ['Gifts', 'December 2027', 'Mid November', 'Vouchers and January course places'],
    ],
    drafts: [
      ['Spaces this week', '[Class] on [day] at [time] has [number] spaces. It suits [level]. It costs [total price], and you can book at [link]. Bring [items].', 'The class, with permission', 'Sunday evening', 'Real spaces only.'],
      ['Your first time', 'First time here? [Coach] will meet you at [place], show you round and stay with you for [time]. You don’t need to be fit to start.', 'The coach at the door', 'January and September', 'Only promise what always happens.'],
      ['A member’s story', '[First name] started in [month]. They wanted to [their goal]. Now they [what they can do, in their words]. Thank you for letting us share it.', 'Them training', 'Once a month', 'Get a written yes. Leave out weight and body changes.'],
      ['What it costs', 'Membership is [monthly price] a month for [number] months, plus a [amount] joining fee. That’s [total price] in all. One class on its own is [price].', 'A simple price card', 'January', 'Keep the fee and the tie-in with the price. If there’s no tie-in, give the full cost of the first month.'],
      ['Meet your coach', '[First name] teaches [class] on [days]. They trained in [real qualification] and started because [true reason].', 'Them coaching', 'When someone joins', 'Check the qualifications.'],
      ['When it’s quiet', 'If you like space, come on [day] between [time] and [time]. That’s when it’s usually quietest.', 'The room at that time', 'Late January', 'Check your own entry data first.'],
    ],
  },

  'gardeners-and-landscapers': {
    lead: 'We found no UK survey on how people choose a gardener. For home trades in general, being recommended comes first, so help neighbours recognise your name.',
    facts: [
      ['Recommendations lead for home trades', 'Citizens Advice asked 3,438 people who had used a trader. 36% were referred by someone they knew and 11% found one on social media.', ['Home repairs report 2026 (Citizens Advice)', 'https://assets.ctfassets.net/mfz4nbgura3g/2WtMrQD2Ys1imNe2OnsHBS/230d28ee70c9240be911fcd39411db25/Built_to_fail__How_the_home_repairs_market_is_failing_consumers_FINAL.pdf']],
      ['May is the busiest month to be found', 'UK Google searches for “gardener near me” are about twice their average in May, and lowest in December.', ownSearches],
    ],
    plan: [
      ['Where', 'Start with your Facebook Page. Add Instagram if you design and build gardens. In local Facebook groups, write a post by hand and follow the group’s rules.'],
      ['How often', 'Two posts a week from March to September and one a week in winter. Take photos all summer and save some for January.'],
    ],
    dates: [
      ['Planning a new garden', 'January', 'Late December', 'Last year’s projects and how design works'],
      ['Fencing', 'February and March', 'Late January', 'Storm repairs, then spring jobs'],
      ['Patios and paving', 'March and April', 'Mid February', 'Finished projects and how long the wait is'],
      ['Regular gardening', 'April to June', 'Mid March', 'Space on your round'],
      ['Hedges', 'September to February', 'Late May', 'Take bookings now and cut from September'],
      ['Autumn tidy', 'October and November', 'Mid September', 'Leaves, bulbs and cutting back'],
    ],
    drafts: [
      ['Before and after', '[Town], [month]. Before: [what it was like]. After: [what it’s like now]. It took [number of people] of us [time]. If yours has got away from you, send a photo to [number].', 'The same spot from the same height', 'The day you finish', 'Ask the owner. Give the town only.'],
      ['Space on the round', 'We have space for [number] more regular gardens in [area] on [day]. A visit is [time] and costs [total price]. Message us with your postcode area.', 'You at work', 'March', 'Real spaces only. Say if waste is extra.'],
      ['A job for this month', 'One job for [month]: [task]. It helps because [reason]. If you only have ten minutes, do [part of it].', 'The job being done', 'Start of the month', 'Make sure it suits the weather this year.'],
      ['Hedges and nests', 'Before we cut a hedge we check for nests, and if there’s one in use we wait. If yours needs doing, ask us now and we’ll plan it for [month].', 'The hedge', 'May', 'Only post this if you always check.'],
      ['A garden in stages', 'Week [number] in [town]: [what was done]. Next is [next step]. The part people don’t see is [groundwork].', 'The same view each week', 'Weekly', 'Agree it with the owner first.'],
      ['Planning for spring', 'If you’d like a new [patio or border] for summer, now’s the time to talk. We’re booking design visits for [months]: [contact].', 'Last summer’s project', 'January', 'Be honest about the wait.'],
    ],
  },

  'pet-businesses': {
    lead: 'We found no UK survey on how owners choose a groomer, walker or boarder. Our suggestion is to be easy to check, easy to book and clearly local.',
    facts: [
      ['Grooming is steady most of the year', 'UK Google searches for “dog groomer near me” change little from month to month. They’re highest in May and August and lowest in December.', ownSearches],
      ['Boarding searches peak in May', 'Searches for “dog boarding near me” are highest in May, before the summer holidays. Post your free dates in April.', ownSearches],
      ['January is for walkers', 'Searches for dog walkers and puppy classes are highest in January.', ownSearches],
    ],
    plan: [
      ['Where', 'Start with Facebook for local owners, and Instagram for finished grooms and days out. Keep your hours and phone number right on Google too.'],
      ['How often', 'Three posts a week: two dogs, and one free slot or tip.'],
    ],
    dates: [
      ['New puppies', 'January', 'Late December', 'First visits and puppy classes'],
      ['Dog walking', 'January', '27 December', 'Areas, days and free places'],
      ['Summer boarding', 'July and August', 'Mid April', 'Dates left and how a trial stay works'],
      ['Warm weather coats', 'May to August', 'Late April', 'Brushing, paws and ears'],
      ['Fireworks', 'Late October and early November', 'Early October', 'Walk early, and speak to your vet if they struggle'],
      ['Christmas', 'December 2027', 'Early November', 'Last grooming dates'],
    ],
    drafts: [
      ['Dog of the day', 'This is [dog’s name], a [breed] from [town]. Today we did [what was done]. [One true detail about them]. Our next free slot is [day and time].', 'The dog, relaxed', 'Any day', 'Ask the owner first.'],
      ['A slot this week', 'We have a [service] appointment on [day] at [time], for a [size] dog. It costs from [total price]. Message us with your dog’s breed and last groom.', 'The empty table', 'The same week', 'The “from” price must be one people really pay.'],
      ['A puppy’s first visit', 'First visits here are short. We [step one], [step two], and stop if they’ve had enough. Come from about [age], once your vet says it’s fine.', 'A puppy on the table', 'January', 'Describe your real routine.'],
      ['Check who you’re leaving them with', 'We hold [certificate], we’re insured for [amount] and our licence is [name and number, if you need one]. Ask anyone you use for the same.', 'Your certificate on the wall', 'Every couple of months', 'It must all be current. Don’t suggest you hold a licence that doesn’t exist.'],
      ['Holiday dates', 'We have [number] boarding places left for [dates]. New dogs need [trial stay or visit] first, and the next dates for that are [dates].', 'Where they sleep', 'April', 'Stay within your licence limit.'],
      ['Between visits', 'Two minutes with a [brush] on [area] helps to stop knots. Start at [place]. If the coat is already matted, don’t cut it. Call us on [number].', 'Your hands, brushing', 'Any week', 'General tips only. No claims to treat skin or anxiety.'],
    ],
  },

  'photographers-and-weddings': {
    lead: 'Couples start looking in January. Be ready with your free dates, your recent work and a post that shows who you are.',
    facts: [
      ['December is quiet, January isn’t', 'One wedding marketer looked at five years of UK Google Trends data. Searches rose from December to January every year for venues, photographers, dresses, hair and make-up, florists and cakes.', ['When couples are searching (Becky Lord)', 'https://beckylord.co.uk/wedding-businesses-when-are-couples-really-searching-for-you/']],
      ['The venue comes first', 'The same article says couples usually book the venue, then the photographer. Hair, make-up, flowers and cakes often come much later.', ['When couples are searching (Becky Lord)', 'https://beckylord.co.uk/wedding-businesses-when-are-couples-really-searching-for-you/']],
      ['Family photos have two peaks', 'UK Google searches for “family photographer near me” are highest in March, then rise again in November.', ownSearches],
    ],
    plan: [
      ['Where', 'Start with Instagram for your work. Use Facebook for family, newborn and school photos. Keep your contact details right on Google too.'],
      ['How often', 'Two or three posts a week. Save pictures in the summer for the winter, and show your face now and then.'],
    ],
    dates: [
      ['Newly engaged couples', 'January', '26 December', 'Dates left, how to book and who you are'],
      ['Family sessions', 'March', 'Mid February', 'Mother’s Day vouchers and spring dates'],
      ['Venue searches rise again', 'August', 'Mid July', 'This summer’s weddings and next year’s dates'],
      ['Newborns', 'September', 'Early August', 'How early to book and how it works'],
      ['Christmas pictures', 'November', 'Early October', 'Last order dates for prints'],
    ],
    drafts: [
      ['Who you’ll spend the day with', 'Hello, I’m [name]. I [what you do] for weddings in [area]. On the day I [how you work]. If that sounds right for you, I have [number] dates left in [year].', 'You, then three pictures of your work', 'January', 'Give the real number of dates.'],
      ['One wedding', '[First names] at [venue], [month]. My favourite moment was [true moment]. Flowers by [name], cake by [name], photos by [name].', 'Six to ten pictures', 'Two to four weeks after', 'Ask the couple. Credit everyone.'],
      ['Dates left', 'For [year] I have [number] Saturdays left: [dates]. Weekdays are more open and cost [total price]. A deposit of [amount] holds the date.', 'One strong picture', 'January and August', 'True dates and the full price.'],
      ['A venue you know', 'Getting married at [venue]? The best light is [time and place]. If it rains, we use [spot]. I’ve worked there [number] times.', 'Your own pictures there', 'Any week', 'Don’t suggest the venue recommends you unless it does.'],
      ['Family sessions', 'A family session is [time] at [place], and nobody has to smile on demand. You get [number] pictures for [total price]. The next dates are [dates].', 'A family, with permission', 'February and October', 'Ask the parents before you show children.'],
      ['Last date for prints', 'For prints or albums by [occasion], order by [date]. Not sure which to pick? I’ll help you choose by [how].', 'A print in someone’s hand', 'Early November', 'Check your print lab’s dates.'],
    ],
  },

  'bnbs-and-holiday-lets': {
    lead: 'Friends, family and searching online are the top sources of holiday ideas. Give past guests something to pass on, and post your gaps early enough to fill them.',
    facts: [
      ['Friends and family come first', 'ABTA asked 2,082 UK adults where they get holiday ideas. 42% said family and friends, 37% said searching online and 24% said social media. That covers all holidays, not only UK stays.', ['Holiday Habits 2026 to 2027 (ABTA)', 'https://www.abta.com/news/ai-catches-social-media-source-holiday-inspiration-traditional-sources-still-have-biggest-say']],
      ['Dogs can bring bookings', 'Sykes says owners on its books who accept pets get more bookings and earn more on average. That’s one letting agency’s own data, and it doesn’t say how many owners it looked at. If you take dogs, say so.', ['Holiday Letting Outlook 2026 (Sykes Holiday Cottages)', 'https://www.sykescottages.co.uk/blog/wp-content/uploads/2026/04/PR-26-02-HolidayOutlookReportV5-2.pdf']],
      ['January to plan, August to fill', 'UK Google searches for “dog friendly cottages” peak in January. Searches for “last minute cottages” peak in July and August.', ownSearches],
    ],
    plan: [
      ['Where', 'Start with Facebook for past guests, and Instagram for the views, the rooms and the area. Keep your photos and directions right on Google too.'],
      ['How often', 'Two posts a week: one about the area, and one about a room, a gap or breakfast.'],
    ],
    dates: [
      ['Planning the year', 'January', '27 December', 'Best dates, and whether dogs are welcome'],
      ['Easter', '26/03 to 29/03/2027', 'Early February', 'What’s open, and short stays'],
      ['May bank holidays', '03/05 and 31/05/2027', 'Late March', 'Three-night stays'],
      ['Last-minute summer', 'July and August', 'Late June', 'Gaps, by date'],
      ['Autumn breaks', 'September to November', 'Mid August', 'Quiet walks and half term'],
      ['Christmas and New Year', 'December 2027', 'September', 'Dates left and what’s included'],
    ],
    drafts: [
      ['A gap to fill', '[Room or cottage] is available from [date] to [date]. It sleeps [number] and costs [total price] for [number] nights, with everything included. Book at [link].', 'The room today', 'Two to four weeks before', 'Give the full price, with any visitor levy, and the energy rating if you have a certificate. In Scotland, add the licence number and the most guests allowed.'],
      ['What’s good this week', 'If you’re here this week: [true thing] and [true thing]. We went to [place] on [day] and [honest opinion].', 'Your own photo', 'Monday', 'Check it’s open.'],
      ['Bringing the dog', 'Dogs are welcome in [rooms]. It costs [price], and we leave out [real items]. The best walk from the door is [route], about [time].', 'A dog guest, with permission', 'January', 'Say what isn’t allowed too. If it advertises a stay in Scotland, add your licence details.'],
      ['Who you’ll meet', 'We’re [names]. We took this place on in [year] because [true reason]. If you want to know about [topic], ask [name].', 'You, at the door', 'Twice a year', 'True facts only.'],
      ['Been before?', 'If you stayed with us in [year], thank you. Since then we’ve [true change]. Past guests can have [real offer] until [date].', 'What has changed', 'February', 'It must be a real offer that really ends. In Scotland, add your licence details.'],
      ['Getting in and around', 'There are [number] steps to the front door, and the bathroom has [detail]. Parking is [detail]. If you’re not sure it’ll suit you, call [number].', 'The entrance', 'Any week', 'Measure and count it yourself first.'],
    ],
  },
};

const blanks = (esc, text) => esc(text).replace(/\[[^\]]+\]/g, '<mark>$&</mark>');

export const industryLinks = (slug) =>
  industries[slug] ? [['How customers choose', '#customers'], ['Posts to fill in', '#fill-in']] : [];

export function industrySections(slug, esc) {
  const page = industries[slug];
  if (!page) return '';
  return `

  <section id="customers">
    <div class="wrap">
      <div class="section-head">
        <h2>How customers <span class="hl">choose you</span></h2>
        <p>${esc(page.lead)}</p>
      </div>
      <ul class="ideas">
        ${page.facts.map(([h, p, [label, url]]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p>${url ? `<a class="src" href="${url}">${esc(label)}</a>` : `<span class="src">${esc(label)}</span>`}</li>`).join('\n        ')}
      </ul>
      <ul class="helps plan">
        ${page.plan.map(([h, p]) => `<li><b>${esc(h)}</b><span>${esc(p)}</span></li>`).join('\n        ')}
      </ul>
      <p class="fine">Sources checked on ${INDUSTRIES_CHECKED}. Where and how often to post are our suggestions. Facebook, counted with Messenger, reaches 94% of UK adults online (<a href="${ofcom[1]}">${esc(ofcom[0])}</a>). We found no UK study that shows which posts bring in the most bookings, so keep a note of what works for you.</p>
    </div>
  </section>

  <section id="start">
    <div class="wrap">
      <div class="section-head">
        <h2>When to <span class="hl">start posting</span></h2>
        <p>People look before they book. Start a few weeks ahead of each busy time.</p>
      </div>
      ${table(esc, 'When to start posting in 2027', ['Busy time', 'Start posting', 'When', 'What to say'], page.dates.map(([busy, when, start, say]) => [busy, start, when, say]))}
      <p class="fine">Our suggestions for 2027, guided by how UK Google searches rose and fell from 2022 to 2025. Your own diary is the better guide.</p>
    </div>
  </section>

  <section id="fill-in">
    <div class="wrap">
      <div class="section-head">
        <h2>Posts to <span class="hl">fill in</span></h2>
        <p>Copy one and replace each highlighted part with your own facts. If you can’t fill a gap truthfully, leave that line out.</p>
      </div>
      <ul class="drafts">
        ${page.drafts.map(([h, text, photo, when, check]) => `<li>
          <h3>${esc(h)}</h3>
          <blockquote class="example-post"><p>${blanks(esc, text)}</p></blockquote>
          <dl><dt>Photo</dt><dd>${esc(photo)}</dd><dt>When</dt><dd>${esc(when)}</dd><dt>Check</dt><dd>${esc(check)}</dd></dl>
        </li>`).join('\n        ')}
      </ul>
    </div>
  </section>`;
}
