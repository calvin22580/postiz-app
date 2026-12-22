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
// - Advice with no study behind it is called our suggestion.
// - No real business is named as an example, and nothing is said about price or
//   the trial here.
// - British English, DD/MM/YYYY. Field text is plain (escaped by the build).
import { table } from './basics.mjs';

export const INDUSTRIES_CHECKED = '22/12/2026';

const ofcom = ['Online Nation 2026 (Ofcom)', 'https://www.ofcom.org.uk/siteassets/resources/documents/research-and-data/online-research/online-nation/2026/online-nation-2026-report.pdf'];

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
      ['Price, location and word of mouth', 'In a 2025 survey of 716 salon guests in the UK and Ireland, price and location were the top reasons for choosing a new salon, and 61% rely on word of mouth. Make your prices and location easy to find.', ['Client survey (Phorest, in Hairdressers Journal)', 'https://hji.co.uk/phorest-consumer-survey-results-2025-future-salon-success']],
      ['Lots of people book late', 'Treatwell’s own figures for 2025 to 2026 say 47% of its appointments are booked within 24 hours and 52% outside normal working hours. It doesn’t say whether that’s the UK only. A gap tomorrow is still worth a post today.', ['Booking trends 2026 (Treatwell, in Professional Beauty)', 'https://professionalbeauty.co.uk/beauty-booking-trends-appointments-booked-within-24-hours']],
      ['The second visit is the hard one', 'The same 2025 survey report puts new client retention at 29%. Aftercare tips and a reminder give people a reason to come back.', ['Client survey (Phorest, in Hairdressers Journal)', 'https://hji.co.uk/phorest-consumer-survey-results-2025-future-salon-success']],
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
        ${page.facts.map(([h, p, [label, url]]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p><a class="src" href="${url}">${esc(label)}</a></li>`).join('\n        ')}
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
