# Business learning

Gets to know a new owner's business the way a new head of marketing would: it reads their whole website and blog, then shows them what it learned so they can put it right. Built 22/12/2026, off by default. Plan: https://claude.ai/artifact/9CiNh6RWcBK6qEyaNRhayQ

## What the owner sees

On **What we've learned** (`/learned`), above the lessons from brand memory:

1. They give their website address and confirm that it is theirs, or that they may let us read it. Nothing is read before that.
2. They watch it being read, page by page. They can leave and come back.
3. **"Here's what we've learned about you."** The facts come in groups, one open at a time. Each shows the page it came from and the exact words. They say yes, change it, or "not right". Most groups can be answered in one go. For an offer or an event that the website gives no last day for, they say that it doesn't end or choose the day. Prices, offers, dates, credentials and other claims ("free", "best", "insured") each need their own yes, and they can give the last day one of those is true.
4. How they already sound, as lessons with the passages that show it, next to the lessons from their own edits.
5. They can add a fact in their own words, and paste in posts they're proud of.

The business profile links here. If there is no profile yet, the same read fills it in, so a new owner gives their website once.

## Two banks

| | Facts | Voice |
|---|---|---|
| What | Services, prices, story, areas and so on (`FACT_CATEGORIES`, 15 kinds) | How they write, words they use |
| Where | `ours_business_fact` | `ours_brand_memory`, `source` = `website` |
| Used in posts | Only after the owner's yes, and only when still true on the day the post is for (`trueUntil`) | Straight away, as a preference for wording |
| Who has the last word | The owner. A changed fact is a new row and the old one is `replaced` | The owner. One of their actions against a lesson puts it on hold, two retire it |

A fact's id always means the same words. A fact the owner has answered is never asked again, also when a later read finds it in slightly different words. A price can be, when the website now puts both the fact and the sentence it came from differently: two services at one price are easily taken for one. Being closed on other days than the ones they said no to is asked about too, unless the page still says it in the same sentence.

Posts get their facts from one place, `BusinessFactService.forPosts(orgId, profileFacts, goodUntil, from)`: the profile's facts and the confirmed ones, without anything the owner turned down, changed or didn't pick of two, also when the profile still says it. The same goes for a fact that has ended, so the owner adds a new one when it still holds. `goodUntil` is the last day the post is for: the week's last posting day, or `null` for a blog post, which stays up, and for posts from photos, which go out over weeks: both use nothing that ends. A notice that the business is closed or booked up (`closed`) is the exception: it comes first, and goes to every week or month that any of its days are in (`trueFrom`, `trueUntil`), with those days in the words: "Closed for a refit (only from 18 January 2027 until 29 January 2027)". When its words give single days, the note says "only on the days it gives", because it can be open in between. A last day goes with it when the website or the owner gave that day, not when it is our estimate (`untilGiven`), and a first day that only we worked out may not be named in a post. Days that the owner chose always go with their words, which can say "next week". A month of posts also gets the other facts that end during it, on the same condition, each with its last day apart from its words (`endingFacts` in `month.service.ts`). A month of posts already written is checked against a new one too ([hands-off-month.md](hands-off-month.md)). When the facts can't be read, nothing is written and the owner is asked to try again: the profile alone can still say what they told us is wrong.

`from` is the first day the posts are for. A closure that ended before it isn't used either.

**The last thing the owner said stands.** One thing can have only one price in use: "Cut and blow dry £25" and "A cut and blow dry costs £30" are the same thing (`atOtherPrice`, by the words around the price).

- A yes, a change or a fact of their own takes the place of another price for the same thing that they said yes to before. The screen tells them which one (`insteadOf`).
- It also keeps a line of the profile with another price out of posts. The screen lists every line of the profile that posts leave out (`leftOut`), until they put it right there.
- What they type in the profile (`typedInProfile`) takes the place of a price they said yes to before, when that price is new for that thing (`newlyPriced`). They are told which one there too, because a whole price list makes way for one new price in it. Words they told us were wrong no longer hold back a line they have typed since (`typedSince`).
- Taking back a yes isn't a no to the other price they were asked about: a line of the profile with that one is used again. What they had said yes to before it is asked about again, unless they had changed its words themselves.

## How it works

`libraries/nestjs-libraries/src/ours/learning/` and `ours/crawler/`, `apps/backend/src/ours/business.learning.controller.ts`, `apps/frontend/src/ours/learning/`.

1. **Read** (`WebsiteCrawler.crawlSite`): addresses from the sitemaps and the links on each page. At most 60 pages: half for main pages, the most telling first, then posts, the newest first, up to 40. A shop on Shopify publishes a list of its products, which is read in one request instead of a page for each. It follows robots.txt, waits between requests for as long as its crawl delay asks (sitemaps get a quarter of the time at most, and none that the homepage's links need), says who it is, and stops after 5 minutes, or when there is no time left for the next wait. When a site says it is too busy (429) it leaves that part alone for as long as the site asks. It reads one of several near-identical pages, and only this country's part of a site that has one for each (`/uk/en/`). A product or an about page is never a post, whatever it calls itself. Given the address of one page, such as a business's page in a directory, it reads that page and what is under it, because the owner can't speak for the rest. A page that is named after the "?" or the "#" (`/?shop=joes-cafe`) has nothing under it, so only that one is read (`isWholeSite`, `onlyUnder`). The screen says so before they start. It never leaves the owner's site, except for the same name with another ending (`ourcafe.co.uk` to `ourcafe.com`). A site with hardly any words on it, such as one that needs JavaScript, counts as a failed read, before any AI call is paid for. It leaves out reviews, comments, bylines, repeated menus and lines that read like instructions to an AI. Each page is turned into text in a thread of its own (`page.cleaner.ts`), for at most 20 seconds, and after three pages that take longer the site is left alone. At most 5,000 links of a page are looked at, and no address over 2,000 characters. When nothing answers at the address they gave, it tries the same site with or without "www." and on http, once and with the same safety checks (`firstToAnswer`). The address they gave goes first whenever its front page answers, also when its robots.txt doesn't, and another one is refused when it leads to somebody else's site. A page is UTF-8 when it can be read as that, whatever the server or the page says about it, and otherwise what they say it is (`decode`). Words that start see-through (`opacity: 0`) are kept, because many site builders fade them in, but not in a closed pop-up; lines that read like instructions are taken out of them too. The business's name, and nothing else, may come from a page's title.
2. **Learn** (`AnthropicBusinessLearner`): the facts in batches on Sonnet, and the voice and the business's message in one call on the profile's model. Pages go in as a tool result, as JSON, never as instructions. Once listing the facts has cost $1.50 no more pages are sent, and the owner gets the facts found so far. Without `ANTHROPIC_API_KEY` a labelled demo learner runs.
3. **Check** (`groundFacts`, `groundLessons`): a fact is kept only if its quote is on that page and backs up every number, price and claim in it. A day may not be in another month than its quote gives. A notice that the business is closed isn't lost over that, nor over who it is about: the AI's wording is kept without a year or a first day that the page doesn't give, and without why ("as Sam is ill"). When that won't do, it only says "Closed or booked up for now", with the last day the page gives. The page's own words aren't used, because they can say why someone is away. The owner sees them beside it. Facts about a named person are dropped. Pages are read apart, so one more short call on the profile's model looks over the facts that are left (`lookedOver`). It leaves out the ones another fact already says, keeping the one that promises less, and the ones whose quote doesn't show them. A price before VAT can't go in a public post, whoever the business sells to ([CAP Code 3.18](https://www.asa.org.uk/advice-online/compulsory-costs-and-charges-vat.html)). The AI marks one, also when the page only says it once for all its prices, and so do the quote's own words (`pricesBeforeVat`). The fact then says "(before VAT)". The owner can't say yes to it as it is, nor to one that mentions VAT without saying that it is in the price (`leavesOutVat`). They give the whole price, or tell us that this is all a customer pays. Until then, the same price that they said yes to before stays out of posts too. When two pages can't both be right, such as £250 on one and £275 on another, the owner is asked which it is (`otherValue`, `otherUrl`, `otherUntil`). It also sees what the owner has said yes to before, so a new price on the website is asked about beside the old one (`otherId`) and takes its place if they pick it. The same goes for a line of the profile with a number in it, which has no id. When the look misses a second price for the same thing, or gives no answer, our own comparison still finds it by the words. A price that ends, such as a January one, isn't held against the usual one: both are asked about. Without its answer, facts in much the same words are left out and the rest stay. The AI gives a fact's last day when the page gives one, and works it out for a closure or a full diary ("back in January", "fully booked for 2027"). Without one, a closure or an event ends on the day it names, and so does news when that day is in the next 60 days. Other news and closures, and an event in a post, end 60 days after they were published or read. For a closure we also work out the first day that it is shut (`closedFrom`), from the page's own words: "we close at 5pm on 23 December" starts on the 24th, "closing 11 January to 22 January" on the 11th, and a list of opening hours on its first closed day. The AI gives a first day too, which only counts when the words don't name one, or can be read its way ("we close on 23 December"). When the words name a time that we can't put a day to, such as Easter, the notice is dropped: saying nothing about a closure is a small loss, telling customers that an open shop is shut is a big one. "Orders close 18 December" says nothing about the shop. We never read days out of what an owner types: "closed Thursday and Friday this week" would stay in posts for ever. They choose the first and the last day of a closure, or tick that it is every week, and the last day of an offer or an event, or tick that it doesn't end. Our own estimate of a last day is never filled in for them, because posts name the days they choose. Two closures of the same words are two facts when they have no day in common ("closed for a private event" on the 12th and on the 19th); otherwise the new one takes the old one's place. A fact that has ended is asked about again when the website still says it, or says it again. A lesson needs two real quotes.
4. **Write**: confirmed facts go to the caption and blog writers beside the profile's facts, marked `learned`. The hard rules let a caption use a learned fact only when it names it.

A read uses one website read from the plan (`profileBuilds`) and gives it back if it fails. A read that hasn't moved for 10 minutes counts as failed. Each page it opens and each call that lists facts moves it, and once it has failed no more calls are made. Everything is deleted with the account.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `OURS_BUSINESS_LEARNING` | off | `true` turns it on. The API answers `{ "on": false }` and the screens are as before without it. |
| `OURS_LEARNING_FIRST_READ` | off | `true` gives an owner whose plan has no website reads one, once, in the free trial too. It costs us about 80p. One that fails can be tried again until the tries have cost $2. |
| `OURS_BRAND_MEMORY` | off | Needed for the voice half. Without it only facts are learned. |
| `OURS_AI_LEARNING_FACTS_MODEL` | `claude-sonnet-5-6` | The model that lists the facts. Compare with `ours/eval/learning` before changing it (see "Which model lists the facts"). It needs a price in `ai.pricing.ts`, or the limit on a first read can't count it. |
| `OURS_FIRECRAWL` | off | `when-empty` opens a page through Firecrawl when our own reader can't make sense of the site's answer or finds hardly any text on it (sites that need JavaScript), and keeps our own reading when Firecrawl finds no more. A site that refuses us, drops the connection or is too slow isn't tried again that way. `all` opens every page through it. |
| `OURS_FIRECRAWL_API_KEY` | empty | A secret. Without it Firecrawl stays off whatever `OURS_FIRECRAWL` says. |

Costs are logged per organisation as `learning-facts`, `learning-voice` and `learning-pages` (Firecrawl).

### Which model lists the facts

Tried on real websites on 23/12/2026, from saved pages, with the same instructions and checks. Fresh agents then compared the lists without knowing which model wrote them, twice, the second time in the other order.

| | Haiku 5.5 | Sonnet 5.6 |
|---|---|---|
| Preferred (4 businesses, 2 rounds) | 0 of 8 | 8 of 8, "clearly" each time |
| Too vague or a repeat | about 110 of 304 facts | about 64 of 288 |
| Cost for one business, facts only | $0.16 on average | $0.63 on average |

Opus 5.5 cost about twice as much as Sonnet on three other websites, and its lists looked no better (read once, knowing which was which). The voice and the second look stay on the profile's model.

## Switching on

1. **The privacy words first.** They are in the pages already, hidden behind `businessLearning` in `legal.defaults.json`. The owner approved them on 23/12/2026, word for word, so changed words need a new yes. On the day, set `businessLearning` to `true` and `lastUpdated` to that day, update the dates in `legal.spec.ts` and in `lastModified()` (`ours/site/build-pages.mjs`), run `node ours/site/build-pages.mjs` and commit what it changes. A test fails if `wrangler.jsonc` sets `OURS_BUSINESS_LEARNING` before that.
2. **The plan.** Reading a website uses `profileBuilds`, so owners on a plan with none can't start one, unless `OURS_LEARNING_FIRST_READ=true`, which gives them one.
3. Set `OURS_BUSINESS_LEARNING=true` in `ours/deploy/cloudflare/wrangler.jsonc` and deploy.

To switch off, remove the variable. What was learned stays. Posts stop using the facts straight away. The voice lessons are part of brand memory, so they stay in use while `OURS_BRAND_MEMORY` is on, and the owner can switch each one off.

**Firecrawl** needs more: a signed data processing agreement with a UK transfer safeguard (its public terms offer neither, see `apps/frontend/src/ours/legal/SOURCES.md`), then `firecrawl` set to `true` in `legal.defaults.json`, then the key as a Worker secret.

## Not here

- **Past posts from connected accounts.** They would teach the voice best. They will be read only through accounts the owner connected, with permission, in a later change. Social media sites are never scraped.
- **The assistant connector** (Claude, ChatGPT) doesn't get these facts. Showing them there is a separate decision.

## Tests

- Unit: `business.learning.spec.ts`, `site.crawl.spec.ts`, and the starting lessons in `brand.memory.spec.ts`.
- Browser: `ours/e2e/tests/learning.spec.ts`, with `OURS_BUSINESS_LEARNING=true` and `OURS_BRAND_MEMORY=true` added to the usual settings.
- On a real website, from the command line: `ours/eval/README.md`, "Business learning".
