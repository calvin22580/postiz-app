// @vitest-environment jsdom
// OURS: when the post editor says that a text looks like several posts.
import { describe, expect, it, vi } from 'vitest';
import { severalIn } from '@gitroom/frontend/ours/many-posts/many.posts.several';

vi.mock('@gitroom/frontend/components/layout/set.timezone', async () => {
  const dayjs = (await import('dayjs')).default;
  dayjs.extend((await import('dayjs/plugin/utc')).default);
  dayjs.extend((await import('dayjs/plugin/timezone')).default);
  return { newDayjs: (d?: string) => dayjs(d).tz('Europe/London') };
});

const CAFE = `Here's a week of social media posts for your café, ready to copy and paste! ☕

## Monday – Start the week right
**Caption:** Mondays are better with a proper flat white. ☕ We're open from 8am, so pop in on your way to work.
**Hashtags:** #MondayMotivation #CoffeeLovers
**Image idea:** A close-up of a latte on the counter

## Tuesday – Meet the bakes
**Caption:** Cinnamon buns, straight out of the oven and still warm. 🥐 They tend to go before lunch!
**Hashtags:** #FreshlyBaked #CinnamonBuns

## Wednesday – Ask a question
**Caption:** Settle an argument for us: jam first or cream first? 👇
**Hashtags:** #CreamTea #Scones

Would you like me to turn these into Instagram Stories as well, or create a full month of content?`;

const GIFTS = `Day	Platform	Caption	Hashtags
Monday	Instagram	New in: hand-poured candles that smell like a walk in the woods. 🕯️	#shoplocal #candles
Monday	Facebook	Our new candles are in. Come and have a sniff, we’re open until 5.	#shoplocal
Wednesday	Instagram	Wrapping is always free, and yes, we do the ribbon properly. 🎁	#giftwrap
Friday	Facebook	Handmade mugs from a potter down the road. No two are the same.	#handmade`;

const GROOMER = `Sure! Here are 4 posts you can schedule for the week:

1. **Monday (9am)** – "New week, fresh fluff! 🐾 We've got a couple of appointments left this week. Send us a message to book your pup in."

2. **Tuesday (12pm)** – "Top tip: brush little and often. Five minutes a day keeps the knots away, and your dog will thank you for it. 🐶"

3. **Wednesday (6pm)** – "Before and after! Swipe to see the difference a good groom makes. ✂️"

4. **Friday (5pm)** – "Friday faces! Which one of these would you take home? 😍"

💡 **Tip:** Posts with real photos of your own dogs will perform much better than stock images.`;

const YOGA = `Week 1:
Monday 29 December - 7:00am
The days between Christmas and New Year are made for slowing down. Roll out your mat, even for ten minutes.

Wednesday 31 December - 12:00pm
No resolutions here. Just a class where nobody minds if you can't touch your toes.

Week 2:
Monday 5 January - 7:00am
First class back tonight. If you've been meaning to try it, this is a good one to come to.

Friday 9 January - 8:00am
Who's coming on Monday? Bring a friend who's never been.`;

const YOGA_DATES = YOGA.replace(/^(?:Monday|Wednesday|Friday) /gm, '');

const NUMBERED = `Post 1: Meet Sam, who joined the team this week and has already fixed the kettle.

Post 2: We have two gaps left before the end of the month. Message us if you want one.

Post 3: A big thank you to everyone who came along on Saturday. What a day it was.`;

const TABLE = `| Date | Post |
|---|---|
| 05/01/2027 | Our winter menu starts today, with a soup that changes every morning. |
| 07/01/2027 | Meet Sam, who joined us this week and makes a very good flat white. |
| 09/01/2027 | We are open late on Saturday, so come in after the match and warm up. |`;

const BOLD = `**Monday:** New week, fresh bread. Come and say hello on your way to work.

**Tuesday:** Meet Sam, who joined us this week and makes a very good flat white.

**Wednesday:** Jam first or cream first? Settle it for us in the comments.`;

const HEADED = `### Monday – Meet the team
Sam joined us this week, and has already fixed the kettle for everyone.

### Wednesday – Behind the scenes
This is what the workshop looks like before you see your finished table.

### Friday – Thank you
A big thank you to everyone who came along. You made our week.`;

const WEEK_BESIDE = [
  'Week 1 – Monday 4 January 9am\nWe are back, and the kettle is on. Come and see what is new on the shelves this week.',
  'Week 1 – Wednesday 6 January 9am\nMeet Jo, who has made every one of our candles by hand for the last nine years.',
  'Week 2 – Monday 11 January 9am\nHalf of the winter range has gone already, so have a look before the rest does.',
  'Week 2 – Wednesday 13 January 9am\nA customer asked us how long a candle should burn for the first time. Here is the answer.',
].join('\n\n');

// what owners write as one post
const ONE: Record<string, string> = {
  'opening hours': 'Monday: closed\nTuesday: 9am to 5pm\nWednesday: 9am to 5pm\nThursday: 9am to 7pm\nFriday: 9am to 5pm\nSaturday: 10am to 4pm',
  'opening hours by dates': 'Our Christmas opening hours:\n\nThursday 24 December: 9am to 2pm\n\nFriday 25 December: closed\n\nMonday 28 December: closed\n\nTuesday 29 December: back to normal, see you then!',
  'opening hours, a day on each line': 'Monday\n9am – 5pm\n\nTuesday\n9am – 5pm\n\nWednesday\nClosed for training\n\nThursday\n9am – 8pm\n\nFriday\n9am – 5pm',
  'a week’s specials': 'Monday: leek and potato soup, £5\nTuesday: fish finger sandwich, £7\nWednesday: mushroom risotto, £9\nThursday: pie of the day and mash, £10\nFriday: fish and chips, £11',
  'a class timetable': 'Monday 6pm: beginners’ yoga at the village hall, £8\nWednesday 7pm: slow flow in the studio, £10\nSaturday 9am: family yoga, bring the children, £12',
  'numbered tips': '1. Water early in the morning, before the sun gets to it.\n\n2. Mulch well around the roots, so the ground stays damp for longer.\n\n3. Leave the grass a little longer than you think you should in July.\n\n4. Water the pots every day, and the borders only once a week.',
  'numbered tips from an assistant': '5 ways to look after your boiler this winter:\n\n1. **Check the pressure.** It should sit between 1 and 1.5 bar when it is cold.\n\n2. **Bleed your radiators.** Cold at the top means there is air in there.\n\n3. **Keep the flue clear.** Leaves and birds’ nests can block it.\n\n4. **Book a service.** Once a year keeps it safe.\n\n5. **Know your engineer.** Always ask to see their Gas Safe card.',
  'numbered tips under headings': '1. **Check your gutters**\nLeaves block them every autumn, and then the wet gets into the wall behind.\n\n2. **Look at the roof**\nA slipped tile is cheap to put right today and very dear after a winter of rain.\n\n3. **Try the outside tap**\nTurn it off indoors before the first frost, or the pipe can burst.',
  prices: 'Our prices for the new year:\n\nCut and blow dry – £38\n\nHalf head of highlights – £75\n\nFull head of colour – £95\n\nChildren under 12 – £15',
  'prices from a sheet': 'Cut and blow dry\t£38\nHalf head of highlights\t£75\nFull head of colour\t£95\nChildren under 12\t£15',
  'a long story': 'Ten years ago today I opened the door of this shop for the first time, with a borrowed till and no idea what I was doing.\n\nThe first customer bought a birthday card. The second asked where the bank was.\n\nI still have the pound coin from that card. It lives in a jar beside the kettle.\n\nThank you to every one of you who has come in since, even the ones looking for the bank.\n\nThere is cake on the counter until it runs out.',
  'a paragraph for each day of an event': 'What a weekend!\n\nFriday was set-up day, and it rained from start to finish. We got the tent up in the end.\n\nSaturday brought the sun, and more of you than we have ever seen in one field.\n\nSunday was for the clean-up, the last of the cake and a very long sleep.',
  'paragraphs with lines between': 'We have moved!\n\n---\n\nYou will find us at 4 High Street, next door to the post office, from Monday morning.\n\n---\n\nEverything else stays the same: same phone number, same faces, same biscuits.',
  'a recipe': '1. Rub the butter into the flour until it looks like breadcrumbs.\n2. Stir in the sugar and the currants.\n3. Add the milk a little at a time.\n4. Roll it out, and cut it into rounds.\n5. Bake for twelve minutes, or until golden.',
  'a list of what’s included': 'What you get with every valet:\n\n- Wheels, arches and tyres cleaned by hand\n- Seats and carpets shampooed and dried\n- Windows done inside and out\n- A proper wax, not a spray\n\nMessage us to book yours in.',
  'an event with its dates': 'Three dates for your diary:\n\nSaturday 9 January: craft fair in the town hall, 10am to 4pm\nSaturday 16 January: candle making for beginners, 2pm\nSaturday 23 January: pottery taster session, 11am\n\nBook at the counter or send us a message.',
  'a diary without a title': 'Saturday 9 January: craft fair in the town hall, 10am to 4pm\n\nSaturday 16 January: candle making for complete beginners, 2pm\n\nSaturday 23 January: pottery taster session for all ages, 11am',
  'opening hours with a sentence': 'Monday: Open 9am to 5pm, last orders 4.30\n\nTuesday: Open 9am to 5pm, last orders 4.30\n\nWednesday: Closed so the whole team can have a rest\n\nThursday: Open 9am to 8pm, with last orders for the kitchen at 7.30\n\nFriday: Open 9am to 5pm, last orders 4.30',
  'opening hours in bold': '**Monday:** Open 9am to 5pm, and last orders for the kitchen are at 4.30\n\n**Tuesday:** Open 9am to 5pm, and last orders for the kitchen are at 4.30\n\n**Wednesday:** Closed all day so the whole team can have a rest',
  'a pub’s week': 'Monday: quiz night at 8\nTuesday: pie night, two for £20\nWednesday: open mic, all welcome\nThursday: curry night from 6\nFriday: live music with The Lamplighters at 9',
  'a pub’s week with room between': 'Monday: quiz night at 8, teams of up to six, and the winners drink on us\n\nTuesday: pie night, with every pie made here and proper gravy on the side\n\nWednesday: open mic, and all are welcome whether you have played before or not\n\nFriday: live music with The Lamplighters, back by popular demand from last month',
  'a pub’s week in bold': '**Monday:** Quiz night at 8pm, teams of up to six, and the winners drink on us\n\n**Tuesday:** Pie night from 6pm, with every pie made here and proper gravy\n\n**Friday:** Live music from 9pm with The Lamplighters, back by popular demand',
  'a pub’s week, a day over each': 'Monday\nQuiz night in the back bar. Teams of up to six, and the winners get a round on the house.\n\nWednesday\nOpen mic. All are welcome, whether you have played for years or never been on a stage before.\n\nFriday\nLive music with The Lamplighters, who are back by popular demand after last month.',
  'market dates': 'Saturday 9 January\nLincoln farmers’ market, on the square by the cathedral, with all of our winter chutneys.\n\nSaturday 16 January\nNewark market, in our usual place by the fountain. Come early for the sourdough.\n\nSunday 24 January\nSouthwell, for the first time this year. Come and say hello if you are nearby.',
  'market dates with their hours': 'Saturday 9 January, 9am\nLincoln farmers’ market, on the square by the cathedral, with all of our winter chutneys.\n\nSaturday 16 January, 9am\nNewark market, in our usual place by the fountain. Come early for the sourdough.\n\nSunday 24 January, 10am\nSouthwell, for the first time this year. Come and say hello if you are nearby.',
  'market dates from a sheet': 'Date\tMarket\tWhat we’re bringing\n09/01/2027\tLincoln\tAll of our winter chutneys and the last of the Christmas puddings\n16/01/2027\tNewark\tSourdough, rye and a tray of cinnamon buns while they last\n24/01/2027\tSouthwell\tMarmalade, three kinds, and samples of all of them to try',
  'a class timetable in bold': '**Monday 6pm:** Beginners’ yoga at the village hall, bring a mat\n\n**Wednesday 7pm:** Slow flow in the studio with Sarah, all levels\n\n**Saturday 9am:** Family yoga, and children can come along too',
  'a class timetable, a time over each': 'Monday 6pm\nBeginners’ yoga at the village hall. Bring a mat if you have one, or borrow one of ours.\n\nWednesday 7pm\nSlow flow in the studio with Sarah, for anyone who has been coming for a few months.\n\nSaturday 9am\nFamily yoga, for you and your children, with a story at the end for the little ones.',
  'a course by weeks': 'Week 1: breathing and balance, and getting to know one another\n\nWeek 2: standing poses, with plenty of time for your questions\n\nWeek 3: putting it all together, and tea and cake afterwards',
  'a course by weeks, with its dates': 'Week 1: 5 January, 7pm: breathing and balance, and getting to know one another over a cup of tea\n\nWeek 2: 12 January, 7pm: standing poses, with plenty of time for all of your questions at the end\n\nWeek 3: 19 January, 7pm: putting it all together, and tea and cake afterwards for everyone who came',
  'a course by weeks, a date over each': 'Week 1: Tuesday 5 January 7pm\nBreathing and balance, and getting to know one another over a cup of tea and a biscuit.\n\nWeek 2: Tuesday 12 January 7pm\nStanding poses, with plenty of time for all of your questions at the end of the class.\n\nWeek 3: Tuesday 19 January 7pm\nPutting it all together, and tea and cake afterwards for everyone who came along.',
  'a diary by dates alone': '9 January: craft fair in the town hall, with stalls from all over the county\n\n16 January: candle making for complete beginners, and you take home what you make\n\n23 January: pottery taster session for all ages, with everything you need',
  'a building diary': 'Monday\nFoundations poured this morning, and the rain held off until we had packed up for the day.\n\nTuesday\nThe bricks arrived early for once, so Dave and I had the first four courses down by lunch.\n\nWednesday\nWindows in. You can see the garden from the kitchen now, which is what it was all about.',
  'a building diary by dates': '05/01/2027\nFoundations poured this morning, and the rain held off until we had packed up for the day.\n\n07/01/2027\nThe bricks arrived early for once, so Dave and I had the first four courses down by lunch.\n\n09/01/2027\nWindows in. You can see the garden from the kitchen now, which is what it was all about.',
  'one post from an assistant': 'Here’s a post for your page:\n\n1. **Check the pressure.** It should sit between 1 and 1.5 bar when it is cold.\n\n2. **Bleed your radiators.** Cold at the top means there is air in there.\n\n3. **Book a service.** Once a year keeps it safe and keeps you warm.\n\nWould you like me to write more posts like this?',
  'two days': 'Monday\nWe are closed for the bank holiday, so have a lovely long weekend and see you soon.\n\nTuesday\nWe are back from nine o’clock, with the kettle on and the first loaves out of the oven.',
};

describe('several posts pasted as one', () => {
  it.each([
    ['a week from an assistant', CAFE, 3], ['cells of a spreadsheet', GIFTS, 4], ['numbered days', GROOMER, 4],
    ['two weeks of dates', YOGA, 4], ['two weeks of dates without their weekdays', YOGA_DATES, 4], ['two weeks, named beside every day', WEEK_BESIDE, 4], ['numbered posts', NUMBERED, 3], ['a table an assistant drew', TABLE, 3], ['days in bold', BOLD, 3], ['days as headings', HEADED, 3],
  ])('counts %s', (_, text, posts) => expect(severalIn(text)).toBe(posts));

  it.each(Object.entries(ONE))('leaves %s alone', (_, text) => expect(severalIn(text)).toBe(0));

  it('leaves two alone', () => expect(severalIn(NUMBERED.split('\n\n').slice(0, 2).join('\n\n'))).toBe(0));
});
