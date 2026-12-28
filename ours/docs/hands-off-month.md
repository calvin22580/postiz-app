# A hands-off month of posts

An owner asks for a month, and gets four weeks of posts for their text and video channels, with every picture and video finished, ready to approve in one go. Decided by the owner of Kanosena on 22/12/2026: one month at a time is part of the £29 plan, and it should need as little as possible from the customer.

**State:** built and off, the screen included. `OURS_MONTH=true` switches the feature on; until then the menu has no entry, `/month` says it isn't open, and nothing changes for customers.

## In the app

| Part | File | What it does |
| --- | --- | --- |
| Tables | `OursMonth`, and `monthIdea` on `OursCaptionDraft` | One row for each month: its status, its plan (ideas, cards, scenes, drawings, what is held back), what the Checker still doubts and what the owner has told us since (`news`). Its posts are ordinary caption drafts, so editing, turning down, limits, approval and erasure are the ones the weekly posts already have |
| Service | `ours/month/month.service.ts` | Starts a month for the next free Monday, writes it in the background, saves it whole or not at all, and says what the owner has to look at. The next month opens ten days before this one ends. One that fails leaves this month on the screen, and three failed goes in a week stop there. On a plan with a fair-use AI limit no month is started once that limit is used up, and every customer has a limit of their own ("What it can cost") |
| Pictures and videos | `ours/month/month.media.service.ts` | Draws a post's card when it is looked at. A video is made the first time it is played or approved, one at a time, and kept for the idea's other channels. A request waits 40 seconds at most: the video goes on being made, and the screen asks again |
| Endpoints | `apps/backend/src/ours/month.controller.ts` | `GET /ours/month`, `POST /ours/month/write`, `POST /ours/month/news`, `GET /ours/month/posts/:id/video`. Approving, editing and turning down go through `/ours/captions`, and so does taking back a yes that waits for the paid plan (`POST /ours/captions/:id/take-back`) |
| Screen | `apps/frontend/src/ours/month/` | "Your month" (`/month`), on the parts the weekly posts' screen shares (`useReview`, `ApproveAll`, `CaptionCard`) |

A month is for at most three channels. With more connected, the owner picks before it is written, starting from the ones their last month was for; with three or fewer it is for all of them, and the page says which.

What the owner sees, in this order: the whole month at a glance; "Anything happened this week?"; one list of the prices, dates and advice to run an eye over; the ideas the Checker wasn't sure about; every idea by week, one version of its words with each channel's own underneath; and what was held back and why. A bar at the bottom of the screen approves everything together.

- Only a Checker doubt keeps an idea out of the one approval, until the owner presses "It looks right". Most ideas name a price, a date or some advice, so asking about each would put the work back on the owner. They go on the one list instead.
- "It looks right" is about the words the owner saw: the card shows the channel's own wording that was in doubt. If they change, it asks again. The idea stays where it is until the page is next opened, so nothing moves while somebody reads or types.
- "Approve the month" confirms the channels first, then approves one post at a time, each at the version on the screen. A post's picture or video is made before the post counts as approved, so a restart meanwhile leaves it waiting. The page has to stay open meanwhile. A post with a video that nobody has played yet takes 15 to 20 seconds.
- A plan's limit on scheduled posts still counts. A free trial with fewer posts than the month has gets as far as it can, and the bar says how many are left and why.
- In a free trial the screen says what a month is, and that the first one can be written once the trial has become a paid plan. `OURS_MONTH_IN_TRIAL=true` gives trials one too: the whole month is written and can be approved in one go. Its first week is scheduled there and then (`trialApprovesTo`). Posts already scheduled go out after a trial ends, so for the later weeks the yes is kept on the draft instead (`approvedAhead`: the channel, the choices and the version the owner saw) and nothing is on the calendar yet. When the paid plan starts, `tellNewPayers` (every five minutes, for months marked `waitsForPlan`) schedules those posts through the ordinary approval, with all its checks. A post whose video isn't ready, or that fails for a reason of ours, keeps its yes and is tried again on the next sweeps for an hour (`AHEAD_TRIES`). Then the bell in the app says once what is on the calendar and what still waits for a yes (`atPlanStart`), and an email to the owner says it too when something does. A post that changed after the yes isn't scheduled: the screen asks again. The owner can take a yes back while it waits, and it is let go when the trial ends without a payment, a day after the plan first read as cancelled or over (`planOverSince`) and Autumn has said so again, and not while a declined card is being tried again. So someone who cancels a day or more before the end and buys again later is asked again for every post. The note about the paid plan needs Redis, like the reminder: without it the posts are still scheduled, and the owner is told once it is back. If our copy of the plan was read before the first payment was due, Autumn is asked again first, and nothing is scheduled until it answers. A month can't be written more than ten days before the last one ends, so a 7-day trial gets one.
- Once a month of posts, the bell and an email say how many posts wait for a yes and when the first is due, while that is 12 to 48 hours away (`remindOwners`, 8am to 7pm). Only posts with a channel to go to count, and not one they have already said yes to in a trial (unless it changed since, and needs another yes), and in a trial the first one due is one of the first week's. Not within three hours of a change to the month, nor for a plan that has ended or is cancelled, a closed business, or one with no working channel for them. It needs Redis. The bell's words are the record that it was said, so change `inYourMonth` with care. Both emails name the business, open the month they are about (`/month?month=<id>`) and follow "Success Emails" in the settings.
- Approving needs somewhere for the posts to go. While real channels are off (`OURS_REAL_CHANNEL_POSTS`), the bar says the posts can't be scheduled from here yet, rather than asking for channels the owner may have connected already.
- A plan without photo touch-ups shows the owner's photos and nothing about touch-ups.
- A week before a month's last day, the bell and an email say once that the next one can be written (`offerNextMonths`, until three days before that day, in the same hours). Only on a running plan that isn't cancelled, with a working channel and room within the limits, when the owner approved something in this month and the next isn't there yet. Nothing is written until they ask. The bell's words are again the record (`runsUntil`), and the email is like the other two.
- Once their first post is scheduled, "Your first week" tells an owner with no month that one can be written (`month.offer.tsx`). Not in a trial that doesn't come with one.

- Turning an idea down, and saying why, counts once towards what the brand memory learns, however many channels it was for.
- "What worked" leaves a month's own pictures out of the comparison of graphic layouts.

### The owner's own photos

With photos switched on (`OURS_PHOTO_EDITS`), "Your photos" is on the month screen, before "Write my month" and under a finished month, where new ones are for the next. Owners can add several at once, and "Write my month" waits until they are in.

- Before a month is written, Claude looks at each photo it hasn't seen, one a call, and writes one or two sentences on what can be seen in it (`photos/readers/`, cost feature `photo-read`). The note is kept with the photo, so each version is read once: a new touch-up, or going back to the original, is read again. The makers get the notes, never the photos.
- A photo that shouldn't be posted is left out: a child's face, somebody's private details, something embarrassing, a screenshot, one too dark to make out, or one Claude won't describe. The owner sees "Not used" on it and why (`PHOTO_LEFT_OUT`). Owners confirm, when they add photos, that anyone in them agreed to be shown. The writer never says who they are.
- On any post still waiting for a yes, "Use your own photo" puts one of theirs on it instead of our picture or video, on every channel it goes to (`month.photo.tsx`, `PUT /ours/captions/:id/photo`, as for the weekly posts). One photo added there goes straight on. It is theirs to choose, so one we would have left out can be used, with the reason shown. The post's words don't change. An approved post keeps the photo that went on the calendar with it, also once that photo is deleted from the list, so later news is never checked against our unused picture. A post they have said yes to ahead of their paid plan needs its yes taken back first.
- Photos an earlier month used are listed last, so new ones are picked first. The writer is told to leave no usable photo out while drawings go in, unless there are more photos than ideas, and to use none more than twice in a month.
- A photo that couldn't be read is left out of this month only, and never stops the month or the other photos. The next month tries it again.
- A post's version includes a short stamp of the photos it uses (`photoStamp`). If one is swapped for its touch-up, or deleted, after the owner looked, that post has to be looked at again, and only that one. The whole version has to stay within the 64 characters the approval request takes. A deleted photo leaves the card's words, or the business's name.
- A photo AI has touched up asks for the platform's AI label, in a picture or a video.
- Words the owner has put on a photo ("Words on your photo") aren't drawn on a month's cards, which bring their own. They are on a photo the owner puts on a post.

### The owner's news

A note about something small that happened is what makes a month sound like the owner (see round 3 below), and a day they are closed is what makes it wrong. So on a finished month they can type one line, whenever they like: "Anything happened this week?"

- Our own steps (`addNews` on the makers) write one post about it, check it like any other, and put it right once. It waits for the owner's yes with the rest. When one detail is missing, there is no post and the screen asks for it. When the note is only for us (a bad week, a customer's private business), there is no post, the screen says it stays between us, and the next month never hears of it. When they ask for nothing to go out for a while, every approved post in that time comes off the calendar. When they tell us of a death or a serious illness and don't say, we ask whether they'd like that.
- The same step lists the posts still to come that the note makes wrong, each with one plain sentence on why, in the next month too when that is written. One that is waiting for a yes says so on its card, and needs its own "It looks right": its version changes, so a screen from before the news can't approve it. One that is already approved **comes off the calendar into drafts straight away** (`takeOffCalendar`), because the owner may not open the page again before it is due. It says "Off your calendar", and only the owner can schedule it again, in the calendar.
- It reads the posts as they stand now: moved or reworded in the calendar, turned down, or already out. They are read again once it knows which are wrong, so one the owner has dropped meanwhile is left alone, an approved one they have reworded or moved stays where it is and the panel asks them to look at it again, one approved meanwhile comes off (one being approved at that moment is waited for, `BEING_APPROVED_S`), and one that has gone out is said to have gone. The screen holds "Approve" until it is done.
- What a restart cuts off is finished without the owner: every five minutes the backend looks for a month or a piece of news that has gone on too long (`sweep`), says it failed, and takes any posts still waiting to come off the calendar off it. A post whose approval was cut off before it reached the calendar, a weekly one too, waits for a yes again (`finishCutOff`). With the month switched off nothing sweeps, so a weekly post is put back only when the owner opens the weekly screen. Approvals from before the January 2027 release can have a calendar post their draft doesn't know about, and are matched to it (`savedFor`) until 01/02/2027. If that release comes later than this, move the date (`SAVED_APART_UNTIL`) first.
- The reasons are saved before anything comes off the calendar (`saveNews`, then `takeOffCalendar`, then `finishNews`). If that breaks off, the card says which posts are still going out.
- The owner tells us on the month going out now. The next one can be written before it ends, and then both are on the screen, one at a time (`GET /ours/month?month=<id>`), and a note waits until a next month being written is ready.
- One note at a time, 12 a month, and at most a dollar each (`NEWS_BUDGET_USD`), logged as `month` and `month-check` like the rest. Reading photos the owner has added since comes on top (`photo-read`), and each is read once. One that is still being worked on after ten minutes counts as failed, and can be sent again.
- What they said in the last six weeks goes to the next month as facts, with the day they said it. The same step works out the last day a note holds ("20% off this Friday" ends that Friday) and keeps it with the note (`trueUntil` in `news`), empty when there is none or nobody could say, and when it isn't a real date or is before the day of the note. A note that is over before the next month starts isn't passed on, and the checks refuse a post that uses one after its last day.
- A post about news has words alone or one of the owner's photos, never a new drawing, so it is ready in a minute or two.

Tried with the real AI on 23/12/2026: ten notes on a made-up greengrocer's paid month, $0.77 and about 15 seconds each. Eight became posts, with the owner's own words kept. "Awful week, thinking about packing it in" stayed private, a customer's name, street and age were left out, and "doing an offer on apples" was asked about. It named the five posts the notes made wrong, and a second reading of the month found no others. One post gave the same cooking tip as one that had gone out the day before, because the test hadn't said what was already out (the app does). `news.json` now has seven harder ones as well.

A closure the owner adds, changes or says yes to under "What we've learned" after the month was written is told to the month the same way, by itself (`checkClosures`), because approved posts would otherwise go out for a day they are closed. It isn't counted against the twelve pieces of news, but does count towards the customer's limit. When the check breaks off, a restart included, it is tried once more. A closure they take back and say again is checked again. Later months and news never get it as news, only as the fact it is by then. "What we've learned" says that it is checking, how many posts need another look, which are still going out because we couldn't take them off, which stay off for a closure that no longer holds, or that we couldn't check and the owner should look through the month themselves (`closureCheck`). Only closures: a price they change there goes to the next month, not back to posts they have already approved.

Known limits: a post the owner had turned down when the note came isn't checked, so bringing it back later says nothing about it. And scheduling a post again after it came off uses another of the plan's scheduled posts where the plan counts them, because that count is the billing code's.

The app doesn't yet give the maker the business's earlier posts (`pastPosts`) or the ones that did well (`liked`). Only the test runner does. What it does pass on is what the owner turned down, and what last month's approved posts said, once for each idea (`toldBefore`).

Still to come: those two lists, a reminder to answer the weekly question, pausing everything, holding posts when a fact in the profile changes, TikTok's choices for each post, rewriting a month's post with AI, changing the words on a card, and "more like this".

## How a month is made

| Part | File | What it does |
| --- | --- | --- |
| The plan of a month | `ours/month/month.plan.ts` | Four weeks from a Monday, 14 ideas, 3 videos (6 when TikTok or YouTube is one of the channels), at most three channels. The caption platforms plus the video-only ones |
| Makers | `ours/month/makers/` | One adapter (`MonthMaker`) with three versions, below |
| Checks | `ours/month/month.check.ts` | The weekly captions' hard rules, on posts, pictures and videos, but stricter on details: a price, a phone number, a handle and a link count only whole, except that a link may be the front page of the business's own site. A post may be advice alone. Then notes on what makes a page dull (repeated openings, near copies, machine wording), how the month's typing differs from the business's own, any second try at a post the owner turned down, and any copy of one they liked |
| The Checker | `ours/month/checkers/anthropic.month.checker.ts` | Reads every claim against the facts, whoever wrote it, and asks the model for both AI versions |
| Cards | `ours/month/month.card.ts` | Draws a card from its words, a small drawing or the owner's photo, in the business's colours |
| Videos | `ours/month/month.video.ts` | Turns a video idea's cards into an MP4 with ffmpeg, one scene at a time, each part coming in after the last. The owner's photo moves slowly under the words, or a short clip made from it plays there |

The three makers get the same facts, the same rules on truth and the same notes on writing (`month.prompts.ts`), so comparing them is fair:

- **`anthropic`** (`anthropic.month.maker.ts`, `--maker code` in the test runner): our own fixed steps on the Messages API. Plan, write, check every claim, edit the month as a whole, check what changed, draw a few at a time, then look at those and redraw the ones that failed. One retry to put a broken rule right, then the piece is left out. Once the posts are written and paid for, a later step that fails (the fact check, an edit, the drawings) never loses them: the month goes on and says what wasn't done, as a doubt for the owner. A month with nothing left in it is an error.
- **`managed`** (`managed.month.maker.ts`): one Claude Managed Agents session. The agent decides how to work, runs our checks itself as a program in its sandbox (`ours/eval/month/check.ts`, which also lays out its drawings, cards and video scenes for it to look at), and is sent back by a separate grader until the month meets a rubric. It has file and shell tools only: no internet, no tool of ours, no helpers, and a hard budget. What it hands in goes through our checks and the Checker like any other month. The session and its files are deleted afterwards, because Anthropic keeps them until they are. The one exception is a month we couldn't read: that session is kept, and its id is in the error.
- **`demo`**: free and labelled, for local work and tests. The app uses it when there is no key.

Neither AI version can approve, schedule or publish. That stays with the owner.

## What makes a month worth reading

A blind practice round on 22/12/2026 showed what weekly posts get wrong: every post built the same way, website wording, no news and nobody talking. So both AI versions:

- start with the calendar: what this business's customers are doing, buying or worrying about in each of the four weeks. Each week has a post that would be wrong in any other month;
- have one or two posts that people would send to a friend and only a page in that place and that trade could make: a local word for something it sells, a thing its customers have argued about for years;
- are made to differ from the months we write for others where it costs nothing. Each business has times of day of its own (`timesFor`) and about a third of the shopping days and national days, plus any its facts name (`datesFor`), picked from its id, so they are the same every time;
- decide first why people follow this business (`followedFor`). Most are followed for "help": a plumber's or a restaurant's followers want the answer, the price and how to book, so the caption carries all of it, however short the business's own posts are, in 25 to 50 words under most pictures. The owner looks for their own business in the month, so at least five ideas of 14 are about what it does or sells, with the price and how to get it whenever the facts give them. Useful isn't the same as for sale: about four more help a reader who buys nothing. Nor is it a manual: at least four more are people, what people always ask or a joke of the trade (no jokes where people come with something serious, such as a will, a funeral or their health). A few are followed for "company", for the joke, the thought or the brand itself, and there short and dry wins, though about a third of the ideas still give people something to do;
- give the reader something (`gives`) in at least 8 ideas of 14: a thing to try, a question they'd enjoy answering, a date, a dish or a book by name. A headline is answered in the same post, unless the picture finishes a joke, and no caption is Typed Like A Headline, however often the business does it, because there is no article to click;
- type the way the business types, and copy the mix rather than the average. Code picks up to 14 of its earlier posts, from the shortest to the longest (`modelsOf`), and each idea is typed like one of them (`like`): broken into lines the same way, with the same sort of emoji and hashtags, and as long when people follow it for company. The month is then compared with how often they do each thing (`habitsOf`), counted for each channel they came from (`pastPosts` say which), because a business that is brief on one channel needn't be on another. How often they use emoji and exclamation marks is the one thing expected everywhere. Those habits win over the channel's style notes and over our own rules about shapes. Its facts never come from there;
- keep out what the owner took out of a post. With brand memory on, the maker sees up to 12 posts they changed, as we wrote them and as they left them (`edits`). A lesson needs more than one example, and a word they removed once is one they notice when it comes back;
- never bring back a post the owner turned down (`refused`, with why), in other words either, though its subject can come back once what was wrong is put right. Most of its words again is a broken rule, half of them is a note, and so is a very short one inside a longer post ("Morning all!"). One that was turned down for want of a photo, a date or an answer stays held until the facts have it;
- say nothing that disagrees with what last month's posts told followers (`recentPosts`, each with the day it went out, so "this Friday" in one is never taken for this month's), unless a fact says so now, and don't give the same tip or joke again. They are never a source of facts;
- do more of what went down well (`liked`, posts the owner or their followers enjoyed): at least three ideas do what made those good with something else, never the same post again;
- tell what happened to the owner on that day or the next, in their own words with one thing their note didn't have (a time, a detail, a line of ours), and only once when it is small. A note isn't used at all when it won't be true at that hour, when a stranger wouldn't understand it, or when it needs a photo we haven't got. What is only for sale or announced is one plain post, with a reminder before its last day, never the story of the week, and nothing is announced without its day, its place and a way to get it. Every detail in a note is either in a post or held back (`held`, eight at most), with the one thing each is waiting for, so the owner can see what a photo or a short answer would unlock. The other questions for them (`questions`, five at most) start with what changes every week and only they know (what has just come in, who is on), then when they are open over a bank holiday or Christmas, if no fact says;
- say what people have to book or order ahead in the first week, and give a last day to order or book, and the hours over a holiday, a post of their own, with a reminder when it is nearly here. Anything else comes back only with something new in it, a week later or more, and no more than twice on a channel;
- never hold back a warning. When nobody has said whether something still holds, an offer or a claim waits, and a warning goes out in words that hold either way ("bring cash while the card machine is down");
- hold back a post that leans on an answer the owner has been asked for, use neither of two facts that disagree until they say which is right, and work through every date and sum in our own advice the way a customer would;
- go only to the channels where the idea is good in its own right, with at least ten on each channel that takes pictures;
- never sign a staff member's name under words that person didn't write, unless the owner has said every post is signed that way;
- are a mix: what people want from it at this time of year, no more than four ideas of advice out of 14 (five for a business followed for help), something to buy or book, questions, and good company (the trade, the place, the season). At least five are ones only it could post, and each tip starts from a dish, a job, a part or a person in the facts, so that it couldn't be anybody's;
- write a video's words for the many who never play it. On a channel for videos alone they are one line that makes the video's own point, not a title and not a spare fact;
- don't sound like one writer with many clients: no dry narrator, few posts about "somebody" or "everybody", few sentences joined with "so";
- say it and stop: a last line that only rounds off or winks goes, nothing explains itself in a second sentence ("That's the salt."), and a limit never gets a sentence of its own. For a business followed for company, at least five ideas in 14 are one thing said and nothing more;
- go out at the time of day that suits them (`MONTH_TIMES`, moved by up to 40 minutes for each business), at a slightly different minute every day (`timeOfPost`);
- give a phone number, a link or an address in at most one post in three on a channel (a price in no more than half), and never say "ring now" when nobody is in;
- never give the owner a view or a piece of disputed advice they haven't given. A month asks the owner instead;
- give each idea a shape (`MONTH_SHAPES`): a single line, a tip, a notice, a list. No shape more than four times, or twice running, and only one post a month asks which side people are on. At most three cards or first scenes ask a question;
- keep the words that limit a fact with it ("up to", "selected", still being made), say that something is sold only here the way the fact says it, and never ask people to look at something that isn't there in that month;
- never fall into a turn of phrase of our own: any three words together that are in three ideas or more, and in none of its own posts, go back to the editor. So do four habits, when they are commoner than on its own page: saying when somebody is in, the evening as the reason to post, a line that starts "One for", and a sentence that starts "That's";
- make the shortest version a whole thought too, with the line that makes the idea worth reading still in it, never a label with a list under it or notes from the longer one;
- keep to one idea a post, and rewrite any line a competitor could post unchanged.

This took several rounds to find, all written for free and marked blind by other models:

1. The first months won all six head-to-heads against today's weekly writer, but 55 of 99 posts said nothing about the business.
2. The second tied nearly every post to it (18 of 99 said nothing), and judges found those months duller and preferred the first ones.
3. The third asked for both, and wrote each month twice: from the facts alone, and with one short note a week from the owner. The months with the notes took 23 of 24 votes. Judges could still tell that a machine had written every month.
4. The fourth used six real businesses, with their own earlier posts to learn from. Ours won 45 of 48 votes against the posts those businesses had really written, with one invented detail in 394 posts. Three things were still wrong. Small businesses sounded more like themselves in their own posts, because "sound like them" made the writer tone their habits down: now they are counted. Three months never mentioned Christmas: now the calendar comes first. And the months with the owner's notes lost to those without, 31 votes to 17, because real notes were mostly promotions and left holes: now only what happened leads.
5. The fifth beat the fourth in 66 of 96 votes, and nothing was invented in 396 posts. But when judges saw older posts and then two feeds, they picked the real team 48 times out of 48. Ours copied how a business types on average and lost the spread: every post was finished, all went out at 17:30, and a fifth of one shop's posts are 12 words or fewer when none of ours were. Notes were tidied up, told late, told three times or dropped without a word. Now each idea has a model, times vary, and the owner is asked about whatever was left out.
6. The sixth won all 48 votes against the businesses' own posts, with nothing invented in 194, and lost to our own fifth by 36 votes to 12. Keeping every post as long as its model made a tradesperson's and a restaurant's months short and less useful, and habits counted on one channel shrank the captions on another. Two posts refused in round 5 came back, and deadlines were mentioned once. Judges still picked the real team every time: what gives us away is what only an owner has, their photos, their names and their news. Now length depends on what people follow the business for, habits belong to their channel, refused posts are carried forward, and most ideas have to give the reader something.
7. The seventh won all 72 votes against the businesses' own posts, beat the sixth by 38 votes to 10 and was ahead of the fifth by 28 to 20, which isn't proven. Of its 196 posts, 83% were fit to go out as they were, nothing was invented and no refused post came back. Two pieces of our own advice were wrong, both in the sums: a present ordered on the last day can't be wrapped and posted on in time, and ten guests and the person booking are eleven. Trades and restaurants had turned into price lists, one firm's habit of typing headlines made ten of its posts look like broken links, and dates mentioned twice cost variety. Now free help is counted apart from prices, headlines aren't copied, and a subject needs something new to come back.
8. The eighth, written for four of the businesses, beat the seventh by 23 votes to 9 and the fifth by 25 to 7. 86% of its posts were fit to go out as they were, nothing was invented, one piece of advice was loose, and one refused post came back in other words. Judges marked variety and balance highest, then timing. The words with videos were weakest (75% fit), because they made little sense to people who hadn't played them. Tips could have been any firm's, holiday hours and last order days were tucked inside other posts, and one dry voice was starting to show in every business. Now there is a list of posts to do more like, a list of what is held back and why, a floor under people and local posts, and a check for the writer's own habits. The next months are written by the app's own code, not by practice sessions.

9. The first paid month (23/12/2026) was for a made-up greengrocer, three ways from the same facts.

   | | Our own steps | Managed Agents | Today's weekly writer, four times |
   |---|---|---|---|
   | Cost | about $1.45, drawings included | $3.06 | $0.20 |
   | Time | about 9 minutes | about 14 minutes | 88 seconds |
   | Ideas, posts, videos | 14, 33, 6 | 14, 33, 6 | 20, 40, 0 |
   | Still flagged by the checks | 4 | 3 | 82 |

   Read side by side, the first two are close: specific, local, with nothing made up. Each found things the other missed. Ours lost its drawings (one answer held them all and ran out of room) and never said the veg comes from local growers. The session's first try had seven ideas of advice and told people to ring a closed shop; its grader sent it back once, and the $3 budget ran out before it could be graded again, so a session needs about $4. Today's writer gave the opening hours in 12 of its 20 ideas.

10. Then four real businesses, both AI versions, from the same facts and earlier posts (23/12/2026), marked blind by two judges. Both versions won all four against the businesses' own posts, and neither was clearly better than the other.

   | | Our own steps | Managed Agents | The businesses' own posts |
   |---|---|---|---|
   | Fit to go out as they were | 71% to 86% | 71% to 93% | 14% to 43% |
   | Cost of a month | $1.75 to $2.22 | $3.79 to $3.86 | |
   | Time | 10 to 13 minutes | 14 to 16 minutes | |

   So the app uses our own steps: half the cost, and the only version that checks its facts and puts them right before it finishes. No session passed its own grader before its budget ran out. Managed Agents stays in the test runner, to compare again. Judges picked ours as the AI one 31 times out of 32. The worst mistakes were about time: posts gave a restaurant's email address two weeks before its phones broke, and still asked for cash days after a note that said "today". Tips any firm could post were the weakest part. There are rules for both now.

11. Then two of those four and four new ones, with those rules in and our own steps only (23/12/2026): eight months, two of them written a second time with lists of posts that had gone down well and posts turned down. $1.63 to $2.21 a month, about 11 minutes each, no doubts left and no broken rules. Read in full, every notice came on its day and stopped when it should: phones out of order from the 10th meant no phone number in any later post, and cash for one day only was left out. Prices, dates and hours matched the facts. Read side by side, though, three of the six had the same joke for Black Friday (something black) and two the same tip for wrapping presents on the same day. No reader of one page would notice, but a street of customers would, so a date's first joke is now treated like a trade's first tip. The business with the least news of its own had the most posts about its suppliers.
    - Marked blind by 38 fresh readers: 21 votes to 3 against the businesses' own posts, 80% fit to go out untouched (90% on Instagram, 61% on TikTok), and no made-up claim in 263 posts.
    - Lists of liked and turned-down posts made no clear difference.
    - With the names off, every reader took our six pages for the work of one writer, and three of ours among three real ones were picked out together every time. Emoji and full stops changed from page to page. The thinking didn't: a fact, the reason, a careful limit and a dry last line, the same kinds of post in every trade, the same turn on the same date, even the same minute.
    - The rules added for this round didn't help: readers preferred the round before by 16 votes to 8, mostly for a warning we now held back and for its warmth.

    So each month now starts from the business's own page, and what can differ from one business to the next is picked for each one.

12. The same six again with that in (23/12/2026), 197 posts, $1.70 to $2.05 a month, nothing left out and no doubts. Marked blind by 31 fresh readers: 23 votes to 1 against the businesses' own posts, 81% fit to go out untouched (83% on TikTok, up from 61%), and no made-up offer or price. No minute was shared by three businesses any more.
    - Three of ours among three real pages were still picked out together by 7 readers of 10, down from all 4. What gave them away was in every month whatever the page: about one tip in four posts and one household joke in five, a closing time on the end ("open till 9 tonight"), and "One for…" as a last line.
    - Readers liked the round before better, by 24 votes to 12, because the most local posts had gone: dialect words, a thing people argue about.
    - A few facts were stretched. A drink still maturing was written up as finished, and "only available here" was turned into an argument that wasn't true. Posts also said things that came from neither the owner nor the facts, such as where a record was made. The Checker now lists those (`added`), and the owner is shown them before they approve.

    So the page's own posts were made to set how many tips and jokes a month has, the local ones were protected, and the checks look for turns of phrase the page itself never uses.

13. Three of them once more that way, plainer on purpose (23/12/2026): $1.67 to $1.95 a month. It was a mistake, and we went back. 36 fresh readers preferred the ninth practice round (lesson 11) by 31 votes to 5 and the tenth (lesson 12) by 32 to 4. Against the businesses' own posts it won 7 and lost 5, where the round before had won 11 to 1 for the same three. 72% were fit to go out, down from 79%. Readers called the posts price lists and stock lists. What had won before were the posts people answer or send on.
    - It didn't fix what it was for either. 6 readers of 10 still picked our three out as one writer. The old habits went and new ones came: sentences cut to labels, a heading with a list under it, "themselves" and "their own". Forbidding habits only moves them.
    - 13 of the 14 posts that both judges would change were on Bluesky, and the Instagram version of the same idea nearly always passed. The short version had lost the sentence that makes the idea land.
    - Nobody but us ever sees three of our businesses side by side, so that test is a check from now on. Posts people like come first.

    So the ideas, the warmth and the mix are lesson 11's again. What stays from later rounds: each business's own times and dates, one honest line under a video, warnings that are never held back, the words that limit a fact, whole prices, and the facts we added shown to the owner.

14. The same three again that way, before and after a last step that saw only the business's own posts and typed each finished post the way they would (23/12/2026): about $1.85 a month and $0.34 for the step. Marked blind by 26 fresh readers.
    - Before the step it is the best round yet: 23 votes to 13 against the ninth practice round, 9 to 3 against the businesses' own posts, 72% fit to go out, no made-up offer or price and no price without VAT.
    - The step lost, 10 votes to 24, so it is gone. It padded ("There might be", "This is a"). It won on Bluesky alone (48 to 32), where the writer had left notes and the step had made whole sentences of them.
    - Its one loss to a business's own posts was to named new arrivals. No website can tell us those: they have to come from the owner.
    - "Maturing" was lost from a drink for the third round running, though the Checker is told to look for it.

    So the writer is told to use whole sentences, above all where there is least room, and to give a post one purpose. Our own code now looks for a limit that a post lost (`limitProblems`): on the 425 posts of the last three rounds it finds five, and four of them are real. The voice stays as it is from here. The next gain is news from the owner.

15. The same three once more with that in (23/12/2026): about $1.90 a month, nothing left out and no doubts. Marked blind by 24 fresh readers, it drew with the round before, 36 votes to 36, and beat the businesses' own posts 23 to 1. 78% were fit to go out, up from 72%, and Bluesky rose from 62% to 71%. No claim was found that the facts don't support, and every limit and VAT price was kept.
    - All eight votes on one business's TikTok went the other way, because two of its six videos were about the same drink. The plan now keeps a subject to one video.
    - Whole sentences often came out as one long one. The writer is told that two short ones are better.
    - The two versions win different halves of a month: readers choose the ideas, not the wording.

    So the wording is finished. The three small rules that came out of this round (those two, and that nothing sounds as if a big job could be done by a date that is nearly here) haven't been tried on a paid month.

So a note from the owner helps when it says something small that happened, and not when it is another offer. The month screen asks for one line a week ("The owner's news", above). It should also ask whether they have posted it already.

The numbers are the checks' job, not the writer's: writers told to keep ten counts at once spent more effort counting than reading. What the checks find goes to the editing step as notes. They never remove a post.

## Rules it keeps

- Facts come only from what the business has said and the owner confirmed. General advice is allowed, because it is what makes a page worth following, but each idea lists the advice it relies on so the owner can check it.
- A fact with a last day (`trueUntil`: an offer, an event) is never used after it. An earlier post can only take something away: if one says the phone is down, the month doesn't send people to it and the owner is asked.
- Pay in a job advert and anything about credit ("0% finance") stay out until the owner has confirmed the wording, because the law says how they are advertised.
- A price with VAT left off stays out, and the owner is asked what it comes to with VAT in. That is the UK's advertising code for anything the public can buy ([CAP rule 3.18](https://www.asa.org.uk/advice-online/compulsory-costs-and-charges-vat.html)), and plenty of trades' own websites say "+ VAT". We never do the sum ourselves, because some work has a lower rate. Our own code leaves out a post that still gives one, and one that gives a price whose fact says "+ VAT" as if it were the whole price. A business that sells only to businesses is treated the same.
- The hard rules run last, whoever wrote the month. The Checker's doubts are shown to the owner; they don't delete a post by themselves. Something we added that it couldn't tie to a post is shown with them.
- Pictures are drawn cards or the owner's own photos. No realistic AI pictures of work that didn't happen.
- The AI describes a drawing as SVG. We rebuild it from an allowed list of shapes, numbers and colour names, so nothing else in it is ever drawn or served.
- A photo is left out when it shows a child's face, or something that may be somebody's private business: a home address, a number plate, a letter, a screen. What a firm puts on its own sign, van or menu isn't private.
- When the facts don't say something a customer needs (order ahead? what time?), the post says to ask first, and the owner is asked.
- Every month works with nothing more from the owner. Photos make it better; their absence never leaves a gap.

## What it can cost

Both AI versions take a limit in US dollars for one month. Our own steps give each call only as much room as the money left can pay for, and don't start one that would have too little. A Managed Agents session has it as its budget, less a dollar, because the request that crosses a budget still finishes and our own fact check comes after it. A call that broke off counts as all it could have cost, and is asked again when the money left can pay for it. A session is asked for once only, so a lost reply can't start a second one. A model without a known price counts as the dearest one we know. Each call is logged against the organisation as it is billed, as `month` (the writer's) and `month-check` (the Checker's), so a restart half-way hides nothing but the call it cut off. What a session costs beyond its tokens is logged when it ends.

One customer has a limit too, because the £29 plan has no AI limit of its own: `OURS_MONTH_CUSTOMER_MAX_USD`, $8 in any 28 days, counted from the usage log (`month` and `month-check`). A month starts only when a whole month's budget still fits, and a piece of news only when its dollar does. Two started in the same second can both pass, so it can go over by a dollar once. `0` stops all of it. A model without a known price counts as the dearest one we know. A good month costs about $2 and a piece of news about 8 cents, so two months written close together, with all twelve pieces of news each, come to about $6. Over the limit the owner is asked to get in touch, and the log has a warning.

Two small things come on top of that limit. Looking at the owner's photos (`photo-read`) is under half a penny each (measured), once for each version, and at most 24 photos. Learning from the posts they changed and turned down (`memory-update`) is one short call before a month, and only when they did either. The limit in Anthropic's console counts everything.

Sonnet 5.6 makes the small drawings (`OURS_AI_MONTH_DRAW_MODEL`) and the model that writes looks at how they came out. On the first paid month's 27 drawings (23/12/2026) Sonnet's looked as good as Opus 5.6's side by side, for $0.19 against $0.59 of drawing. Our reader turned all of Haiku 5.5's away, before it took attributes in single quotes, so Haiku hasn't had a fair try.

## Switching on

Off unless `ours/deploy/cloudflare/wrangler.jsonc` says otherwise. Each step needs the owner's word: it spends our AI money for customers, and puts posts on their real channels once they say yes.

**Before the release**

1. Agree the two choices, each a setting that can change later: whether a free trial gets a month (`OURS_MONTH_IN_TRIAL`; off, the screen says it comes with the paid plan) and whether the £29 plan gets one read of the owner's website (`OURS_LEARNING_FIRST_READ`, with business learning).
2. Set a monthly spending limit for the key in Anthropic's console. Our own limits are per month of posts (`OURS_MONTH_MAX_USD`) and per customer (`OURS_MONTH_CUSTOMER_MAX_USD`); the console's is the one that counts everybody.
3. Build the container's image and play a video on it. ffmpeg comes with it (`ours/deploy/cloudflare/Dockerfile`), 5.1 on Debian 12. Checked on 24/12/2026 with ffmpeg 5.1 held to one processor and 400 MB: a 20-second video took 21 seconds with words only and 37 with five large photos, and ffmpeg never used more than 325 MB. Node needs up to 160 MB more while it draws the cards. One video is made at a time. The image itself hasn't been built yet: the cloud machine can't reach Debian's packages.
4. Write one real month for our own business on a local copy (about $2) and read it, because the last changes since the paid tests were to the code around the writer.
5. Opus 5.6 and Sonnet 5.6 need Anthropic's 30-day data retention. Check that the account has it.
6. Change what the plan page and the website say the £29 plan includes, in the same release.

**The release**

1. Take a database backup: the month brings its own table and columns.
2. Store the key: `pnpm exec wrangler secret put ANTHROPIC_API_KEY`. This also turns the demo's answers into real ones for every other AI feature a plan allows. The £29 plan and its trial allow none, so only our own accounts on older plans notice.
3. Commit `OURS_MONTH=true` and `OURS_REAL_CHANNEL_POSTS=true` in `wrangler.jsonc`, and deploy with `MONTH_CONFIRMED=true` added to the usual command. The release check refuses one without the other, the month without its key, and either without the confirmation (`ours/deploy/cloudflare/README.md`, "The month of posts").
4. As a £29 customer: write a month, approve one post onto a real channel and see it in the calendar, play a video, then take the post off again.

**Photos, now or later**

`OURS_PHOTO_EDITS=true` puts "Your photos" on the month's screen, on the £29 plan too. Best switched on together with the month: their own photos were the first thing made-up owners asked for. A plan without touch-ups can add photos and is never offered one. First the privacy policy has to say that Anthropic's models look at them: the words are ready behind `photoReading` in `legal.defaults.json` and need the owner's yes. Set `lastUpdated` to that day too.

**Going back**

Take the settings out, delete the key (`pnpm exec wrangler secret delete ANTHROPIC_API_KEY`) and deploy straight after, without `MONTH_CONFIRMED`. While sign-up is open the release check refuses the key without the month. Between the two, a new month would be the labelled demo's. Afterwards the menu entry and the screen are gone and no month can be written. Posts already approved stay in the calendar and go out as planned.

With trials getting a month, look first for posts approved ahead that still wait for a paid plan: `OursMonth` rows with `waitsForPlan`, and their drafts with `approvedAhead` set. Nothing schedules those once the month is off, and nothing tells their owners. Tell each of them before switching off, or wait until none are left.
