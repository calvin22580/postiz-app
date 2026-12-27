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

const NUMBERED = `Post 1: Meet Sam, who joined the team this week and has already fixed the kettle.

Post 2: We have two gaps left before the end of the month. Message us if you want one.

Post 3: A big thank you to everyone who came along on Saturday. What a day it was.`;

const TABLE = `| Date | Post |
|---|---|
| 05/01/2027 | Our winter menu starts today, with a soup that changes every morning. |
| 07/01/2027 | Meet Sam, who joined us this week and makes a very good flat white. |
| 09/01/2027 | We are open late on Saturday, so come in after the match and warm up. |`;

const DATES = `05/01/2027
Our winter menu starts today, with a soup that changes every morning.

07/01/2027
Meet Sam, who joined us this week and makes a very good flat white.

09/01/2027
We are open late on Saturday, so come in after the match and warm up.`;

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
  'two days': 'Monday\nWe are closed for the bank holiday, so have a lovely long weekend and see you soon.\n\nTuesday\nWe are back from nine o’clock, with the kettle on and the first loaves out of the oven.',
};

describe('several posts pasted as one', () => {
  it.each([
    ['a week from an assistant', CAFE, 3], ['cells of a spreadsheet', GIFTS, 4], ['numbered days', GROOMER, 4],
    ['two weeks of dates', YOGA, 4], ['numbered posts', NUMBERED, 3], ['a table an assistant drew', TABLE, 3], ['dates over each', DATES, 3],
  ])('counts %s', (_, text, posts) => expect(severalIn(text)).toBe(posts));

  it.each(Object.entries(ONE))('leaves %s alone', (_, text) => expect(severalIn(text)).toBe(0));

  it('leaves two alone', () => expect(severalIn(NUMBERED.split('\n\n').slice(0, 2).join('\n\n'))).toBe(0));
});
