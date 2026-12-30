// OURS: the rules every month keeps to, and what each maker does when a step,
// an answer or its budget fails it.
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { costUsd } from '../ai/ai.pricing';
import { datesFor, Month, MONTH_FOLLOWED, MONTH_HELD, MONTH_TIMES, MonthCard, MonthFact, MonthIdea, MonthPlatform, isMonthEnabled, platformsFor, timeOfPost, timesFor, videosFor } from './month.plan';
import { habitsOf, modelsOf, monthProblems, MonthRules, readMonth, undrawn, withoutPieces, withOutside } from './month.check';
import { MonthMakerError, MonthMakerInput, MonthMakerOutput, MonthNewsInput, NOT_WRITTEN } from './makers/month.maker';
import { AnthropicMonthMaker, applyChanges, newsSchema, planSchema } from './makers/anthropic.month.maker';
import { DemoMonthMaker } from './makers/demo.month.maker';
import { ManagedMonthMaker, producerAgent, PRODUCER_PROMPT, PRODUCER_RUBRIC } from './makers/managed.month.maker';
import { CHECK_PROMPT, EDIT_PROMPT, NEWS_PROMPT, PLAN_PROMPT, WRITE_PROMPT, businessBlock, planBrief } from './makers/month.prompts';
import { checkSchema, NOT_CHECKED, NOT_CHECKED_AGAIN, NOT_CHECKED_NEWS } from './checkers/anthropic.month.checker';

const facts: MonthFact[] = [
  { id: 'businessName.0', field: 'businessName', label: 'Name', value: 'Ninepenny Glass Rounds' },
  { id: 'services.0', field: 'services', label: 'Service', value: 'Gutter clearing from ground level' },
  { id: 'services.1', field: 'services', label: 'Service', value: 'Window cleaning for houses, every 4 or 8 weeks' },
  { id: 'phone.0', field: 'phone', label: 'Phone', value: '01632 960418' },
  { id: 'seasonal.burns-night-2027-01-25', field: 'seasonal', label: 'Burns Night', value: 'Burns Night: Monday 25 January 2027.', date: '2027-01-25' },
] as MonthFact[];

const rules: MonthRules = { facts, platforms: ['facebook', 'instagram', 'tiktok'], from: '2027-01-04' };
const input: MonthMakerInput = { ...rules, business: 'ninepenny', tone: 'cheerful', voice: [] };

const card = (words: string, over: Partial<MonthCard> = {}): MonthCard => ({ words, points: [], ordered: false, art: 'a blocked gutter', photoId: '', ...over });
const idea = (over: Partial<MonthIdea> = {}): MonthIdea => ({
  id: 'i01',
  day: 0,
  kind: 'useful',
  shape: 'tip',
  time: 'teatime',
  like: 0,
  title: 'Blocked gutters',
  angle: 'How to spot one from the pavement',
  gives: 'three signs to look for',
  format: 'picture',
  platforms: ['facebook', 'instagram'],
  factIds: ['services.0'],
  advice: '',
  photoWish: '',
  picture: card('Three signs of a blocked gutter'),
  scenes: [],
  posts: [{ platform: 'facebook', text: 'Green streaks down the wall under a gutter mean water is going over the edge.', factIds: ['services.0'] }],
  ...over,
});
// fourteen things found in a gutter
const NAMES = ['Leaves', 'Moss', 'Wasps', 'Frost', 'Pigeons', 'Rain', 'Putty', 'Soap', 'Twigs', 'Grit', 'Feathers', 'Slates', 'Acorns', 'Snow'];
const month = (...ideas: MonthIdea[]): Month => ({ followedFor: 'company', voice: [], ideas, drawings: [], held: [], questions: [] });
// their own earlier posts, from one channel or from nobody knows where
const theirs = (texts: string[], platform?: MonthPlatform) => texts.map((text) => ({ text, platform }));
const hard = (m: Month, r = rules) => monthProblems(m, r).filter((p) => p.hard).map((p) => `${p.key}: ${p.problem}`);
const soft = (m: Month, r = rules) => monthProblems(m, r).filter((p) => !p.hard).map((p) => `${p.key}: ${p.problem}`);
const post = (text: string, platform: MonthIdea['posts'][number]['platform'] = 'facebook') => ({ platform, text, factIds: [] });

describe('the switch and the channels', () => {
  it('is off unless it is switched on', () => {
    expect(isMonthEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(isMonthEnabled({ OURS_MONTH: 'true' } as unknown as NodeJS.ProcessEnv)).toBe(true);
  });

  it('sends only videos to a channel that takes nothing else', () => {
    expect(platformsFor('picture', rules.platforms)).toEqual(['facebook', 'instagram']);
    expect(platformsFor('video', rules.platforms)).toEqual(['facebook', 'instagram', 'tiktok']);
    // so a month for one of those alone is all videos
    expect([['facebook'], ['facebook', 'tiktok'], ['tiktok'], ['tiktok', 'youtube']].map((p) => videosFor(p as MonthPlatform[]))).toEqual([3, 6, 14, 14]);
    expect(planBrief({ ...input, platforms: ['tiktok'] })).toContain('All of them are videos');
    expect(planBrief(input)).toContain('Exactly 6 are videos');
  });

  it('posts in the part of the day the idea asks for, and never at the same minute every day', () => {
    const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    for (const { key, time } of MONTH_TIMES) {
      const times = Array.from({ length: 28 }, (_, day) => timeOfPost({ day, time: key }, 'instagram', 'ninepenny'));
      expect(new Set(times).size).toBeGreaterThan(10);
      for (const t of times) {
        expect(t).toMatch(/^[0-2]\d:[0-5]\d$/);
        // up to 40 minutes either way for the business, and up to 19 for the day
        expect(minutes(t) - minutes(time)).toBeGreaterThanOrEqual(-40);
        expect(minutes(t) - minutes(time)).toBeLessThan(60);
      }
    }
    // and not on every channel at once
    const at = (['facebook', 'instagram', 'tiktok'] as const).map((p) => timeOfPost({ day: 3, time: 'midday' }, p, 'ninepenny'));
    expect(new Set(at).size).toBe(3);
  });

  it('gives each business times and dates of its own, the same every time', () => {
    const businesses = Array.from({ length: 300 }, (_, n) => `business-${n}`);
    expect(timesFor('ninepenny')).toEqual(timesFor('ninepenny'));
    // nobody shares a minute with more than a handful of three hundred others
    for (const { key } of MONTH_TIMES) {
      const at = businesses.map((b) => timeOfPost({ day: 12, time: key }, 'instagram', b));
      expect(Math.max(...at.map((t) => at.filter((x) => x === t).length))).toBeLessThan(15);
    }

    const dates = [
      { id: 'black-friday-2026-11-27', name: 'Black Friday', kind: 'shopping' },
      { id: 'burns-night-2027-01-25', name: 'Burns Night', kind: 'national-day' },
      { id: 'christmas-day-2026-12-25', name: 'Christmas Day', kind: 'occasion' },
    ];
    const given = businesses.map((b) => datesFor(b, dates, facts.slice(0, 1)).map((d) => d.name));
    const has = (name: string) => given.filter((names) => names.includes(name)).length / given.length;
    expect(has('Christmas Day')).toBe(1);
    for (const name of ['Black Friday', 'Burns Night']) {
      expect(has(name)).toBeGreaterThan(0.25);
      expect(has(name)).toBeLessThan(0.42);
    }
    // a date the business itself talks about is always its own
    expect(businesses.every((b) => datesFor(b, dates, [{ value: 'Haggis supper for burns night, £24' }]).some((d) => d.name === 'Burns Night'))).toBe(true);
    const patrick = [{ id: 'st-patricks-day-2027-03-17', name: 'St Patrick’s Day', kind: 'national-day' }];
    for (const value of ["St Patrick's Day supper, £24", 'St Patrick’s Day supper, £24']) expect(businesses.every((b) => datesFor(b, patrick, [{ value }]).length)).toBe(true);
  });

  it('plans for the business’s own times and never shows its id', () => {
    const brief = planBrief(input);
    for (const { time } of timesFor('ninepenny')) expect(brief).toContain(`(about ${time}, `);
    // its id is ours, and no model sees it
    expect(brief + businessBlock(input)).not.toContain('ninepenny');
  });
});

describe('hard rules', () => {
  it('passes a post that sticks to the facts', () => {
    expect(hard(month(idea()))).toEqual([]);
  });

  it('refuses details no fact supports, in posts, on pictures and in videos', () => {
    const scenes = [1, 2, 3].map(() => ({ seconds: 4, ...card('From £15 a visit') }));
    expect(hard(month(idea({ posts: [post('Gutters cleared for £40, guaranteed.')] })))[0]).toMatch(/^i01:facebook: not in the facts/);
    expect(hard(month(idea({ picture: card('Rated 5 stars') })))[0]).toMatch(/^i01:picture: not in the facts/);
    expect(hard(month(idea({ format: 'video', scenes })))[0]).toMatch(/^i01:video: not in the facts/);
  });

  it('holds each channel to its own limits', () => {
    const long = idea({ format: 'video', posts: [post('a '.repeat(60), 'youtube')] });
    expect(hard(month(long), { ...rules, platforms: ['youtube'] }).join()).toMatch(/i01:youtube: /);
    expect(hard(month(idea({ posts: [post('Clear them in winter.', 'tiktok')] })))).toContain('i01:tiktok: this platform only takes videos');
  });

  it('lets a UK date be named only where it is cited, and never after the day', () => {
    const words = [post('Burns Night is Monday 25 January. Neeps on, windows clean.')];
    expect(hard(month(idea({ day: 18, posts: words })))).not.toEqual([]);
    expect(hard(month(idea({ day: 18, posts: words, factIds: ['services.1', 'seasonal.burns-night-2027-01-25'] })))).toEqual([]);
    const late = hard(month(idea({ day: 22, posts: words, factIds: ['seasonal.burns-night-2027-01-25'] })));
    expect(late.join()).toMatch(/i01:facebook: not in the facts: .*burns night/);
    expect(late.join()).toMatch(/i01:picture: goes out after Burns Night/);
    // a festival nobody gave us, and one a fact of the business's own names
    const love = (r = rules) => hard(month(idea({ posts: [post('Happy Valentines Day to every window in the street.')] })), r);
    expect(love()).toEqual(['i01:facebook: not in the facts: valentine’s day']);
    expect(love({ ...rules, facts: [...facts, { ...facts[1], id: 'news.0', value: 'Open on Valentine’s Day' }] })).toEqual([]);
  });

  it('lets a cited UK date go by any of its names, however the apostrophe is typed', () => {
    const dates = [
      ['shrove', 'Shrove Tuesday (Pancake Day)', '2027-02-09'], ['mothering', 'Mothering Sunday (Mother’s Day)', '2027-03-07'], ['valentines', 'Valentine’s Day', '2027-02-14'],
    ].map(([id, label, date]) => ({ id: `seasonal.${id}`, field: 'seasonal', label, value: `${label}: the day itself.`, date }) as MonthFact);
    const at = { ...rules, facts: [...facts, ...dates], from: '2027-02-08' };
    const said = (name: string, over: Partial<MonthIdea>, factIds: string[] = []) =>
      hard(month(idea({ day: 0, posts: [{ ...post(`Clean windows in time for ${name}.`), factIds }], ...over })), at);
    for (const [id, ...names] of [
      ['shrove', 'Shrove Tuesday', 'Pancake Day', 'Shrove Tuesday (Pancake Day)', 'pancake day'],
      ['mothering', 'Mothering Sunday', 'Mother’s Day', "Mother's Day", 'Mothers Day'],
      ['valentines', 'Valentine’s Day', "Valentine's Day", 'Valentines Day'],
    ]) {
      for (const name of names) {
        // cited by the idea, for its card too, or by the post alone
        expect(said(name, { factIds: [`seasonal.${id}`], picture: card(`Ready for ${name}`) }), name).toEqual([]);
        expect(said(name, {}, [`seasonal.${id}`]), name).toEqual([]);
        // and nowhere else: not uncited, nor with another date's id, nor afterwards
        const never = expect.arrayContaining([expect.stringContaining('i01:facebook: not in the facts: ')]);
        const other = dates.find((d) => d.id !== `seasonal.${id}`)!.id;
        expect(said(name, {}), name).toEqual(never);
        expect(said(name, {}, [other]), name).toEqual(never);
        if (id !== 'mothering') expect(said(name, { day: 27 }, [`seasonal.${id}`]), name).toEqual(never);
      }
    }
  });

  it('knows a fact said the way people say it', () => {
    const more = [
      'Any amount, by gift vouchers', 'Three courses for £35.00', 'In the 2025-2026 trade guide', 'Opened in 2012, and again in 2015',
      'Open 9.30 - 17.00', 'We engrave trophies and awards', 'Ring 01743 555 0123', 'We don’t do Black Friday sales',
    ].map(
      (value, n) => ({ id: `extra.${n}`, field: 'services', label: 'Service', value }) as MonthFact
    );
    const said = (text: string) => hard(month(idea({ posts: [post(text)] })), { ...rules, facts: [...facts, ...more] });
    for (const text of ['A gift voucher, any amount you like.', 'Three courses are £35 all week.', 'We are in the 2025 - 2026 trade guide.', 'We opened in 2012. 2015 was busier.', 'Open 9.30-17.00 this week.', 'There is no Black Friday sale here.']) {
      expect([text, said(text)]).toEqual([text, []]);
    }
    // and never makes more of it than it says
    for (const text of ['Three courses are £35.50 all week.', 'We have done this for 35 years now.', 'Ask us about our award for this.', 'Ring us on 01743 555 012 today.']) {
      expect([text, said(text).length]).toEqual([text, 1]);
    }
  });

  it('knows a cited day by its number, a site by its front page and a guarantee by either word', () => {
    const more = {
      ...rules,
      facts: [
        ...facts,
        { id: 'website.0', field: 'website', label: 'Website', value: 'https://www.ninepenny.example.co.uk/book-a-round' },
        { id: 'services.2', field: 'services', label: 'Service', value: 'A 7-day guarantee on every clean' },
      ] as MonthFact[],
    };
    const said = (text: string, factIds: string[] = []) => hard(month(idea({ factIds: [], picture: null, posts: [{ ...post(text), factIds }] })), more).join();
    const burns = facts[4].id;
    expect(said('Burns Night is the 25th, so get the front windows done before the guests come.', [burns])).toBe('');
    expect(said('Get the front windows done before the 25th, when the guests come.')).toMatch(/25/);
    expect(said('Burns Night is the 26th, so get the front windows done first.', [burns])).toMatch(/26/);
    expect(said('Have a look at ninepenny.example.co.uk when you have a minute.')).toBe('');
    expect(said('Have a look at ninepenny.example.co.uk/offers when you have a minute.')).toMatch(/offers/);
    expect(said('Every clean is guaranteed, so tell us if we miss a corner.')).toBe('');
    expect(said('Which days are free for you this week? Tell us and we will fit you in.')).toBe('');
    expect(said('Your first clean is free this week if you live nearby.')).toMatch(/free/);
    // the number alone, another month's, or another use of it
    for (const text of ['Round your street on the 25th.', 'Burns Night first, then closed until the 25th of March.', 'Burns Night is also the 25th anniversary of the round.']) {
      expect(said(text, [burns]), text).toMatch(/25/);
    }
    expect(said('Every clean carries our guarantees.')).toBe('');
    expect(hard(month(idea({ picture: null, posts: [post('Every clean carries our guarantees, and gift vouchers are on the van.')] }))).join()).toMatch(/vouchers, guarantees/);
  });

  it('reads phone numbers and opening hours however the facts write them', () => {
    const said = (values: string[], text: string) =>
      hard(month(idea({ factIds: [], picture: null, posts: [post(text)] })), {
        ...rules,
        facts: [...facts.slice(0, 3), ...values.map((value, i) => ({ id: `more.${i}`, field: i ? 'openingHours' : 'phone', label: '', value }))] as MonthFact[],
      }).join();
    for (const phone of ['01632 960418 (8am-6pm)', '01632 960418 24 hours a day', '01632 960418 07700 900123', 'Est. 1998. 01632 960418', '+44 (0)1632 960418']) {
      expect(said([phone], 'Ring us on 01632 960418 tomorrow, we are about.'), phone).toBe('');
      expect(said([phone], 'Ring us on 01632 960419 tomorrow, we are about.'), phone).toMatch(/960419/);
    }
    expect(said(['Est. 1998. 01632 960418'], 'We have cleaned windows since 1998.')).toBe('');
    for (const hours of ['Monday to Friday 09:00-17:00', 'Mon-Fri 9 a.m. to 5 p.m.', '9am to 5pm on weekdays']) {
      expect(said(['01632 960418', hours], 'Ring us tomorrow, we’re in from 9 and here until 5pm.'), hours).toBe('');
      expect(said(['01632 960418', hours], 'Ring us tomorrow, we’re in from 7.'), hours).toMatch(/7/);
      for (const open of ['We are open 9 to 5 this week.', 'We are open 9-5, Monday to Friday.']) expect(said(['01632 960418', hours], open), open).toBe('');
      expect(said(['01632 960418', hours], 'We are open 7 to 5 this week.'), hours).toMatch(/7/);
      expect(said(['01632 960418', hours], 'Ring us tomorrow, we’re in until 9pm.'), hours).toMatch(hours.includes('09') ? /9/ : /^$/);
    }
    expect(said(['01632 960418', 'Monday to Friday 09:00-17:00'], 'Look after your gutters and they are good after 9 years.')).toMatch(/9/);
  });

  it('takes the front page of its own site, and not of a site it only has a page on', () => {
    const own = (value: string, text: string) =>
      hard(month(idea({ factIds: [], picture: null, posts: [post(text)] })), { ...rules, facts: [...facts, { id: 'website.0', field: 'website', label: '', value }] as MonthFact[] }).join();
    expect(own('https://www.ninepenny.example.co.uk/rounds', 'Have a look at ninepenny.example.co.uk tonight.')).toBe('');
    expect(own('https://www.facebook.com/ninepennyglass', 'Have a look at facebook.com/ninepennyglass tonight.')).toBe('');
    expect(own('https://www.facebook.com/ninepennyglass', 'Have a look at facebook.com tonight, we are on it.')).toMatch(/facebook/);
    expect(own('A round is £25', 'A round is £25k, and worth every penny of it.')).toMatch(/£25k/);
  });

  it('is never held up by an earlier post full of hashtags', () => {
    const pastPosts = Array.from({ length: 8 }, () => `What do you think? ${Array.from({ length: 200 }, (_, n) => `#tag${n}`).join('')} 🏡`);
    const posts = Array.from({ length: 6 }, (_, n) => idea({ id: `i0${n + 1}`, day: n, posts: [post(`Is window ${'abcdef'[n]} clean? #a#b#c#d#e#f`)] }));
    const started = Date.now();
    monthProblems(month(...posts), { ...rules, pastPosts: theirs(pastPosts) });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('stops using a fact after the last day it is true', () => {
    const offer = { id: 'offer.0', field: 'offer', label: 'Offer', value: 'Conservatory roofs in January', trueUntil: '2027-01-15' } as MonthFact;
    const withOffer = { ...rules, facts: [...facts, offer] };
    const words = [post('Conservatory roofs in January, while it is quiet.')];
    expect(hard(month(idea({ day: 11, posts: words, factIds: ['offer.0'] })), withOffer)).toEqual([]);
    expect(hard(month(idea({ day: 12, posts: words, factIds: ['offer.0'] })), withOffer).join()).toMatch(/uses offer\.0, which is true only until 2027-01-15/);
    // an idea of words alone has no card to find it on
    const alone = (day: number) => hard(month(idea({ day, posts: words, factIds: ['offer.0'], format: 'text', picture: null })), withOffer);
    expect(alone(11)).toEqual([]);
    expect(alone(12)).toEqual(['i01:facebook: uses offer.0, which is true only until 2027-01-15']);
  });

  it('takes a learned fact’s details only where the piece lists it, which could be about another job', () => {
    const washer = { id: 'learned.0', field: 'learned', label: 'Learned', value: 'A tap washer changed is £45' } as MonthFact;
    const said = (factIds: string[]) => hard(month(idea({ posts: [{ ...post('Gutters cleared for £45.'), factIds }] })), { ...rules, facts: [...facts, washer] });
    expect(said(['learned.0'])).toEqual([]);
    expect(said(['businessName.0']).join()).toMatch(/^i01:facebook: only in a fact that isn't listed for it, .*£45/);
  });

  it('knows a detail from a fact that is over, or not known yet, even when the post doesn’t list it', () => {
    const offer = { id: 'offer.0', field: 'offer', label: 'Offer', value: 'Conservatory roofs £99 until 15 January', trueUntil: '2027-01-15' } as MonthFact;
    const news = { id: 'news.0', field: 'news', label: 'News', value: 'A gutter in the bakery took 3 hours', trueFrom: '2027-01-11' } as MonthFact;
    const withBoth = { ...rules, facts: [...facts, offer, news] };
    const said = (day: number, text: string) => hard(month(idea({ day, posts: [post(text)] })), withBoth);
    expect(said(4, 'Conservatory roofs are £99, so ring us now.')).toEqual([]);
    expect(said(25, 'Conservatory roofs are £99, so ring us now.').join()).toMatch(/i01:facebook: not true on 2027-01-29, the day it goes out: .*£99/);
    expect(said(2, 'One gutter took us 3 hours.').join()).toMatch(/not true on 2027-01-06/);
    expect(said(8, 'One gutter took us 3 hours.')).toEqual([]);
    const withPhoto = { ...rules, photos: [{ id: 'p1', shows: 'the bakery gutter', trueFrom: '2027-01-11' }] };
    const shown = (day: number) => hard(month(idea({ day, picture: card('A bakery gutter', { photoId: 'p1' }) })), withPhoto);
    expect(shown(6)).toEqual(['i01:picture: uses p1, which nobody has before 2027-01-11']);
    expect(shown(7)).toEqual([]);
    // so the photo is left out with the words, and one they already have stays
    const left = (day: number, words: string) => {
      const whole = month(idea({ day, picture: card(words, { photoId: 'p1' }) }));
      const gone = new Set(monthProblems(whole, withPhoto).filter((p) => p.hard).map((p) => p.key));
      const after = withoutPieces(whole, gone, withPhoto);
      expect(hard(after, withPhoto)).toEqual([]);
      return [after.ideas[0].picture!.words, after.ideas[0].picture!.photoId];
    };
    expect(left(6, 'A bakery gutter')).toEqual(['', '']);
    expect(left(7, 'A bakery gutter for £40')).toEqual(['', 'p1']);
    expect(left(7, 'A bakery gutter')).toEqual(['A bakery gutter', 'p1']);
    // nor is an idea left with a fact that is over
    const over = month(idea({ day: 25, factIds: ['services.0', 'offer.0'] }));
    const after = withoutPieces(over, new Set(['i01:picture']), withBoth);
    expect([hard(over, withBoth).length, hard(after, withBoth), after.ideas[0].factIds]).toEqual([1, [], ['services.0']]);
  });

  it('lets a post spell out the date the owner’s own news means, and no other', () => {
    const news = { id: 'news.0', field: 'news', label: 'News', value: 'new ladders coming next tues', trueFrom: '2027-01-08' } as MonthFact;
    const said = (text: string, factIds: string[]) =>
      hard(month(idea({ day: 6, factIds, posts: [{ ...post(text), factIds }] })), { ...rules, facts: [...facts, news] });
    expect(said('The new ladders come on Tuesday 12 January.', ['news.0'])).toEqual([]);
    expect(said('The new ladders come on Wednesday 13 January.', ['news.0']).join()).toMatch(/not in the facts: .*13/);
    expect(said('Something is coming on Tuesday 12 January.', ['services.0']).join()).toMatch(/not in the facts: .*12/);
  });

  it('notes the owner’s news told late or missing from a channel, advice in a row, and today by its name', () => {
    const news = { id: 'news.0', field: 'news', label: 'News', value: 'new ladders at last', trueFrom: '2027-01-05' } as MonthFact;
    const at = { ...rules, facts: [...facts, news] };
    const told = (day: number) => monthProblems(month(idea({ day, factIds: ['news.0'] })), at).map((p) => p.problem).join('\n');
    expect(told(10)).toMatch(/news\.0 is the owner's news from 2027-01-05, and is first told on 2027-01-14/);
    expect(told(3)).toMatch(/first told on 2027-01-07/);
    expect(told(2)).not.toMatch(/first told/);
    const tips = [0, 2].map((day, i) => idea({ id: `i0${i + 1}`, day, kind: 'useful' }));
    expect(monthProblems(month(...tips), rules).map((p) => p.problem)).toContain('i01 and i02 are advice one after the other');
    const says = (text: string) => monthProblems(month(idea({ day: 0, posts: [post(text)] })), rules).map((p) => p.problem).join('\n');
    expect(says('We start again on Monday, up your street.')).toMatch(/says Monday, which is today/);
    expect(says('The ladders come on Tuesday.')).toMatch(/says Tuesday, which is tomorrow/);
    for (const other of ['We work on Monday to Friday, in all weathers.', 'We start on Monday 25 January.', 'We start on Monday week.']) {
      expect(says(other)).not.toMatch(/which is (?:today|tomorrow)/);
    }
  });

  it('takes a price, a number, a link and a handle whole', () => {
    const more = { ...rules, facts: [...facts,
      { ...facts[1], id: 'price.0', value: 'Small windows £1.50 each, 80p for a skylight. Book at rounds.example.co.uk or rounds@example.test' },
    ] };
    const refused = (text: string) => hard(month(idea({ posts: [post(`${text} is what the sign on the van says.`)] })), more);
    for (const text of ['£8', '£150', '£418', '15% off', 'Half price', 'Forty pounds', '￡４０', '80 pounds', '01632 418 960', 'Since 1632',
      'ninepenny-glass.shop', 'bit.ly/x', 'example.co.uk', '@glass', '(@bobthebuilder)', '@here', 'Gas Safe registered']) {
      expect([text, refused(text).length]).toEqual([text, 1]);
    }
    for (const text of ['£1.50', '80p', '01632 960418', '+44 1632 960418', '01632 960418. 8', 'rounds.example.co.uk', 'https://www.rounds.example.co.uk/', 'rounds@example.test',
      'Every 4 or 8 weeks', 'Feel free to ask', 'A good deal of moss']) {
      expect([text, refused(text)]).toEqual([text, []]);
    }
  });

  it('takes the numbers of a list for what they are', () => {
    const said = (text: string) => hard(month(idea({ posts: [post(text)] }))).join();
    expect(said('Before we come:\n1. Shut the windows\n2. Move the car\n3. Bring the cat in')).toBe('');
    expect(said('Before we come:\n1️⃣ Shut the windows\n2️⃣ Move the car')).toBe('');
    expect(said('Before we come:\n7. Shut the windows')).toMatch(/not in the facts: 7/);
    expect(said('We have cleaned\n3 castles this year.')).toMatch(/not in the facts: 3/);
    expect(said('Inside:\n1. Shut the windows\n2. Lift the blinds\nOutside:\n1. Move the car\n2. Lock the gate')).toBe('');
    expect(said('Step 1: shut the windows\nStep 2: move the car')).toBe('');
    // one number is no list, and nor are numbers out of order
    expect(said('1️⃣ place left on the round')).toMatch(/not in the facts: 1/);
    expect(said('1. place left on the round')).toMatch(/not in the facts: 1/);
    expect(said('Before we come:\n1. Shut the windows\n3. Move the car')).toMatch(/not in the facts: 1, 3/);
  });

  it('refuses a price or a saving written in words', () => {
    const said = (text: string) => hard(month(idea({ posts: [post(text)] }))).join();
    for (const text of ['Twelve pounds a visit', 'Six quid a window', 'It costs a tenner', 'Ninety-nine pence a pane', 'A third off this week', 'There is no charge for the sills', 'Two hundred pounds a year']) {
      expect(said(`${text}, up your street.`), text).toMatch(/not in the facts/);
    }
    expect(said('A third of the leaves come off the one tree.')).toBe('');
  });

  it('never takes part of a saving, a price or a registration for the whole of it', () => {
    const from = (value: string) => (text: string) =>
      hard(month(idea({ posts: [post(`${text}, up your street.`)] })), { ...rules, facts: [...facts, { ...facts[1], id: 'more.0', value }] }).join();
    const saving = from('15% off in January, or a third off for two houses');
    expect(saving('5% off')).toMatch(/not in the facts: .*5%/);
    for (const text of ['15% off', '15 per cent off', 'A third off']) expect(saving(text), text).toBe('');
    const price = from('Twenty-two pounds a visit, or two hundred and fifty pounds a year');
    for (const text of ['Two pounds', 'Fifty pounds', 'Two hundred pounds']) expect(price(text), text).toMatch(/not in the facts/);
    for (const text of ['Twenty-two pounds', 'Two hundred and fifty pounds']) expect(price(text), text).toBe('');
    expect(from('Two pounds a window')('Twenty-two pounds')).toMatch(/twenty-two pounds/);
    expect(from('Two hundred pounds a year')('A hundred pounds')).toMatch(/hundred pounds/);
    expect(from('One hundred pounds a year')('A hundred pounds')).toBe('');
    // the same thing said another way is still in the facts
    expect(from('Gift vouchers for ten pounds')('Two ten pound vouchers')).toBe('');
    expect(from('Half priced frames in January')('Half price frames')).toBe('');
    const company = from('Registered in England and Wales. VAT registered');
    for (const text of ['Registered electricians', 'A registered charity', 'We are NICEIC registered']) expect(company(text), text).toMatch(/not in the facts: .*registered/);
    for (const text of ['We are registered for VAT', 'VAT-registered', 'Registered in Wales']) expect(company(text), text).toBe('');
    expect(from('Gutters')('VAT registered')).toMatch(/vat registered/);
    for (const value of ['Registered with the Gas Safe Register', 'We are a Gas Safe registered company, registered in England', 'Gas Safe registered number 512345', 'Gas Safe registered in England']) {
      expect(from(value)('Every one of us is Gas Safe registered'), value).toBe('');
    }
    expect(from('Charity registered in England and Wales')('A registered charity')).toBe('');
  });

  it('takes a day in the owner’s news for one date', () => {
    const allowed = (value: string, text: string) => {
      const news = { id: 'news.0', field: 'news', label: 'News', value, trueFrom: '2027-01-05' } as MonthFact;
      return hard(month(idea({ day: 1, factIds: ['news.0'], posts: [{ ...post(text), factIds: ['news.0'] }] })), { ...rules, facts: [...facts, news] }).join();
    };
    // written on a Tuesday, so the next one is a week away
    expect(allowed('open day next tues', 'The open day is on Tuesday 12 January.')).toBe('');
    expect(allowed('open day next tues', 'The open day is on Tuesday 5 January.')).toMatch(/5/);
    for (const value of ['open day this tues', 'open day on Tuesday', 'Tuesday is open day']) {
      expect(allowed(value, 'The open day is on Tuesday 5 January.'), value).toBe('');
      expect(allowed(value, 'The open day is on Tuesday 12 January.'), value).toMatch(/12/);
    }
    expect(allowed('open this Tuesday, shut next Tuesday', 'Open on Tuesday 5 January and shut on Tuesday 12 January.')).toBe('');
    expect(allowed('open day next Friday', 'The open day is on Friday 8 January.')).toBe('');
    expect(allowed('open day tuesday week', 'The open day is on Tuesday 12 January.')).toBe('');
    expect(allowed('the cat sat on the ladder in the sun', 'The ladder is back on Saturday 9 January.')).toMatch(/9/);
    expect(allowed('back on Sat', 'The ladder is back on Saturday 9 January.')).toBe('');
  });

  it('says whether a post is too short or too long', () => {
    expect(hard(month(idea({ posts: [post('Look up. Leaves.')] })))[0]).toMatch(/too short/);
    expect(hard(month(idea({ posts: [post('Leaves. '.repeat(400), 'instagram')] })))[0]).toMatch(/too long/);
  });

  it('notes a month built on one shape, or led by prices', () => {
    const ideas = Array.from({ length: 8 }, (_, i) =>
      idea({ id: `i0${i}`, day: i * 3, posts: [post(`Job number ${'abcdefgh'[i]} costs £${i + 10}, paid when the work is finished.`)] })
    );
    const said = monthProblems({ voice: [], ideas, drawings: [], held: [], questions: [] }, rules).filter((p) => !p.hard).map((p) => p.problem).join(' | ');
    expect(said).toMatch(/8 ideas have the shape "tip"/);
    expect(said).toMatch(/follow each other with the same shape/);
    expect(said).toMatch(/8 of 8 posts on facebook give a price/);
  });

  it('notes a channel left out, a drawing left out and a card that repeats its post', () => {
    const m = month(idea({ posts: [post('Three signs of a blocked gutter, from the pavement.')] }));
    expect(soft(m).join(' | ')).toMatch(/i01 has no post for instagram/);
    expect(soft(m).join(' | ')).toMatch(/i01:facebook: starts with the words that are on its picture/);
    expect(undrawn(m)).toEqual(['a blocked gutter']);
    expect(undrawn({ ...m, drawings: [{ shows: 'a blocked gutter', svg: '<text>gutter</text>' }] })).toEqual(['a blocked gutter']);
    expect(undrawn({ ...m, drawings: [{ shows: 'a blocked gutter', svg: '<circle r="9"/>' }] })).toEqual([]);
  });

  it('notes a month that forgets the business or opens every post one way', () => {
    const openings = ['Green streaks', 'Nobody looks up', 'Plants up there', 'Cold taps', 'Muddy boots', 'Wet leaves', 'No ladder', 'Not today'];
    const ideas = openings.map((o, i) =>
      idea({ id: `i0${i}`, day: i * 3, factIds: [], posts: [post(`${o} tell you something.\n\nThen the explanation comes along, number ${'abcdefgh'[i]}.`, 'instagram')] })
    );
    const said = soft(month(...ideas), { ...rules, platforms: ['instagram'] }).join(' | ');
    expect(said).toMatch(/only 0 of 8 ideas use a fact about the business/);
    expect(said).toMatch(/no post uses: services\.0, services\.1/);
    expect(said).toMatch(/8 of 8 posts on instagram open with a line on its own/);
    expect(said).toMatch(/3 of 8 posts on instagram start by saying what isn’t so/);
    expect(said).toMatch(/8 of 8 posts on instagram finish with a sentence that starts "then the"/);
  });

  it('doesn’t take hashtags for a second paragraph, or an unlocked gate for marketing', () => {
    const ideas = ['Leave the side gate unlocked', 'Unlock the side gate', 'Shut the top window', 'Move the pots', 'Bring the washing in', 'Tell us about the dog'].map((o, i) =>
      idea({ id: `i0${i}`, day: i * 3, posts: [post(`${o}.\n\n#gutters`, 'instagram')] })
    );
    const said = soft(month(...ideas), { ...rules, platforms: ['instagram'] }).join(' | ');
    expect(said).not.toMatch(/line on its own/);
    expect(said).not.toMatch(/stock marketing phrase/);
  });

  it('needs a video to have scenes and a watchable length', () => {
    expect(hard(month(idea({ format: 'video', scenes: [{ seconds: 3, ...card('Look up') }] })))[0]).toMatch(/needs 3 to 8 scenes/);
  });
});

describe('what makes a page dull', () => {
  it('shows the writer what last month’s posts said, as data and only when there are some', () => {
    expect(businessBlock({ ...input, recentPosts: [{ on: '2027-01-08', text: 'Gutters <b> first' }, { on: '2027-01-11', text: 'Then "windows" </post>' }] })).toContain(
      '<untrusted_last_months_posts>\n<post went-out-on="Friday 8 January 2027">Gutters b first</post>\n<post went-out-on="Monday 11 January 2027">Then "windows" /post</post>\n</untrusted_last_months_posts>'
    );
    for (const recentPosts of [undefined, []]) expect(businessBlock({ ...input, recentPosts })).not.toContain('last_months_posts');
  });

  it('names wording that sounds like a machine', () => {
    const found = soft(month(idea({ posts: [post('It’s not just a clean window — your home will thank you.')] }))).join();
    expect(found).toMatch(/em dash/);
    expect(found).toMatch(/not just X/);
    expect(found).toMatch(/will thank you/);
  });

  it('sees repeats across the month and between channels', () => {
    const text = 'Green streaks down the wall under a gutter mean water is going over the edge.';
    const found = soft(
      month(idea({ posts: [post(text), post(text, 'instagram')] }), idea({ id: 'i02', day: 0, posts: [post(text)] }))
    ).join('\n');
    expect(found).toMatch(/i02:facebook: opens with the same words as i01:facebook/);
    expect(found).toMatch(/i02:facebook: says much the same as i01:facebook/);
    expect(found).toMatch(/i01:instagram: is nearly a copy of its facebook version/);
    expect(found).toMatch(/i01 and i02 are on the same day/);
    expect(found).toMatch(/month: has 2 ideas, not 14/);
  });

  it('holds a month to how often the business does things in its own posts', () => {
    const own = Array.from({ length: 8 }, (_, n) => `🔥 New boiler number ${n}! The result? Look no further #${n}boilers`);
    const plain = Array.from({ length: 6 }, (_, n) => idea({ id: `i0${n + 1}`, day: n, posts: [post(`Job ${n} is done. ${n} more to go, so look no further.`)] }));
    const found = (pastPosts: string[] = []) => soft(month(...plain), { ...rules, pastPosts: theirs(pastPosts) }).join('\n');
    expect(habitsOf(theirs(own))).toContain('8 of 8 have an emoji');
    const signed = habitsOf(theirs(['A new round starts today! Sally', 'Wet one - Michael', 'Dry at last', 'Two vans now.', 'Mind the hose!', 'Back Monday. Sam #clean']));
    expect(signed).toContain('3 of 6 are signed with a first name');
    expect(habitsOf(theirs(['Open Monday - Friday', 'New vans! Thanks', 'We are back! Hurry', 'Dry', 'Wet', 'Cold'])).join()).toMatch(/0 of 6 are signed/);
    expect(signed).toContain('2 of 6 end without a full stop or other mark');
    const reasons = habitsOf(theirs(['It froze, so we waited.', 'Shut because it froze.', 'It froze. We waited a bit. Then off we went.', 'Dry', 'Wet', 'Cold']));
    expect(reasons).toContain('2 of 6 explain themselves ("because", "so", "which", "that’s")');
    expect(reasons).toContain('1 of 6 end on a sentence of 7 words or fewer, with at least two before it');
    // how much a page explains belongs to the channel it was counted on
    const wordy = Array.from({ length: 8 }, (_, n) => idea({ id: `i0${n + 1}`, day: n, posts: [post(`${NAMES[n]} in the gutter, because it froze.`)] }));
    expect(soft(month(...wordy), { ...rules, pastPosts: theirs(NAMES.map((name) => `${name} again!`), 'x') }).join()).not.toMatch(/explain themselves/);
    expect(soft(month(...wordy), { ...rules, pastPosts: theirs(NAMES.map((name) => `${name} again!`), 'facebook') }).join()).toMatch(/explain themselves/);
    expect(found(own)).toMatch(/0 of 6 posts on facebook have an emoji; 8 of 8 of its own do/);
    // its own wording is never called a stock phrase
    expect(found(own)).not.toMatch(/stock marketing phrase/);
    expect(found()).toMatch(/stock marketing phrase/);
    expect(found(own.slice(0, 3))).not.toMatch(/of its own do/);
  });

  it('lets a page of one-liners stay one, and one that never gives a number leave it out', () => {
    const lines = Array.from({ length: 12 }, (_, n) =>
      idea({ id: `i${n + 10}`, day: n * 2, shape: 'line', posts: [post(`${'abcdefghijkl'[n]} window looks better clean`)] })
    );
    const found = (pastPosts: string[] = []) => soft(month(...lines), { ...rules, pastPosts: theirs(pastPosts) }).join('\n');
    const own = Array.from({ length: 8 }, (_, n) => `somebody has cleaned window ${n} and it wasn't the cat`);
    expect(found()).toMatch(/12 ideas have the shape "line"/);
    expect(found()).toMatch(/0 of 12 posts on facebook say how to get in touch/);
    expect(found(own)).not.toMatch(/have the shape "line"|say how to get in touch/);
  });

  it('says when a month forgets what time of day it is', () => {
    const at = (...times: MonthIdea['time'][]) =>
      soft(month(...times.map((time, n) => idea({ id: `i0${n + 1}`, day: n * 3, time })))).filter((p) => /everything goes out/.test(p));
    expect(at('teatime', 'teatime', 'teatime', 'teatime', 'teatime', 'teatime')).toEqual(['month: everything goes out in the teatime']);
    expect(at('teatime', 'morning', 'teatime', 'evening', 'teatime', 'teatime')).toEqual([]);
  });

  it('gives each idea an earlier post to be typed like, short ones and long ones alike', () => {
    const lengths = [3, 5, 4, 60, 12, 14, 80, 13, 30, 6, 11, 90, 40, 25, 20, 70, 9, 8, 50, 7];
    const pastPosts = theirs(lengths.map((n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')));
    const models = modelsOf(pastPosts);
    expect(models).toHaveLength(14);
    expect(new Set(models).size).toBe(14);
    expect(models.filter((n) => lengths[n - 1] <= 12).length).toBeGreaterThanOrEqual(5);
    expect(models.filter((n) => lengths[n - 1] >= 50).length).toBeGreaterThanOrEqual(3);
    // the first is shorter than any channel takes
    expect(modelsOf(pastPosts.slice(0, 7))).toEqual([2, 3, 4, 5, 6, 7]);
    expect(modelsOf(pastPosts.slice(0, 5))).toEqual([]);
    // nothing can be typed like a post with no words in it
    expect(modelsOf([...pastPosts.slice(0, 7), { text: '🪟 #windows #gutters #ladders' }])).toEqual([2, 3, 4, 5, 6, 7]);
    // the brief numbers them as the ideas do
    const brief = businessBlock({ ...input, pastPosts });
    expect(brief).toContain(`<post number="4">${pastPosts[3].text}</post>`);
    expect(brief).toContain(`Models: posts ${models.join(', ')} run`);
    expect(brief).toMatch(/each is used at most 2 times\./);
    expect(businessBlock({ ...input, pastPosts: pastPosts.slice(0, 7) })).toMatch(/each is used at most 3 times\./);
    expect(businessBlock(input)).toMatch(/Models: none/);

    const words = (n: number) => [post(`${Array.from({ length: n }, (_, i) => `leaf${i}`).join(' ')}.`)];
    const found = soft(
      month(
        // the longest and the shortest that are still the same kind of post, and one word past each
        idea({ id: 'i01', day: 0, like: 9, posts: words(49) }),
        idea({ id: 'i02', day: 2, like: 4, posts: words(24) }),
        idea({ id: 'i03', day: 4, like: 9, posts: words(50) }),
        idea({ id: 'i07', day: 12, like: 9, posts: words(30) }),
        idea({ id: 'i04', day: 6, like: 16, posts: words(27) }),
        // one line is meant to be short
        idea({ id: 'i08', day: 14, like: 16, shape: 'line', posts: words(6) }),
        idea({ id: 'i05', day: 8, posts: words(20) }),
        idea({ id: 'i06', day: 10, like: 1, posts: words(20) })
      ),
      { ...rules, pastPosts }
    ).filter((p) => /typed like/.test(p));
    expect(found).toEqual([
      'month: i05, i06 don\'t say which of the models they are typed like',
      'month: i01, i03, i07 are all typed like earlier post 9',
      'i03:facebook: has 50 words; earlier post 9, which it is typed like, has 30',
      'i04:facebook: has 27 words; earlier post 16, which it is typed like, has 70',
    ]);
    // a long model on a channel with no room for it
    const full = soft(month(idea({ like: 12, posts: [post(`${'leaves and moss '.repeat(17)}.`, 'bluesky')] })), { ...rules, platforms: ['bluesky'], pastPosts: pastPosts.map((p, i) => (i === 11 ? { text: `${p.text} ${p.text}` } : p)) });
    expect(full.join()).not.toMatch(/bluesky: has/);
    expect(soft(month(idea())).join()).not.toMatch(/typed like/);
  });

  it('notes a habit they have now and then and we never do, and a second post asking for sides', () => {
    const own = Array.from({ length: 10 }, (_, n) => `Round ${n} is done and the ladders are back on the van.${n < 2 ? ' 🪟🧽' : ''}`);
    const plain = Array.from({ length: 10 }, (_, n) =>
      idea({ id: `i${10 + n}`, day: n * 2, shape: n < 2 ? 'opinion' : 'tip', posts: [post(`Leaf pile number ${'abcdefghij'[n]} came out of a gutter today.`)] })
    );
    const found = soft(month(...plain), { ...rules, pastPosts: theirs(own) }).join('\n');
    expect(found).toMatch(/two or more emoji/);
    expect(found).toMatch(/2 ideas have the shape "opinion"/);
  });

  it('never asks a channel for more hashtags than it takes, or calls two posts alike for sharing them', () => {
    const tags = '#windowcleaning #guttercleaning #ladders';
    const own = Array.from({ length: 10 }, (_, n) => `Round ${n} is done and the ladders are back on the van. ${tags}`);
    const ideas = Array.from({ length: 8 }, (_, n) => {
      const text = `${['Leaves', 'Moss', 'Wasps', 'Frost', 'Pigeons', 'Rain', 'Putty', 'Soap'][n]} again.`;
      return idea({ id: `i0${n + 1}`, day: n * 3, posts: [post(`${text} #ladders #windows`, 'bluesky'), post(`${text} The usual ${n} buckets. #ladders`, 'instagram')] });
    });
    const found = soft(month(...ideas), { ...rules, platforms: ['bluesky', 'instagram'], pastPosts: theirs(own) }).join('\n');
    expect(found).toMatch(/0 of 8 posts on instagram have three or more hashtags; 10 of 10 of its own do/);
    expect(found).not.toMatch(/on bluesky have three or more hashtags/);
    expect(found).not.toMatch(/says much the same as/);
  });

  it('holds a page to the length of its own posts only where it was counted, and only when people follow it for company', () => {
    const own = Array.from({ length: 10 }, (_, n) => `Window ${n} is clean again! 🪟`);
    const ideas = Array.from({ length: 8 }, (_, n) => {
      const text = (about: string) => `${NAMES[n]} in the gutter ${about} sit there all winter. Then the water comes over the front, and the wall behind it stays wet until March.`;
      return idea({ id: `i0${n + 1}`, day: n * 3, like: n + 1, posts: [post(text('that nobody sees'), 'bluesky'), post(text('above your door'), 'instagram')] });
    });
    const found = (followedFor: Month['followedFor'], from?: MonthPlatform) =>
      soft({ ...month(...ideas), followedFor }, { ...rules, platforms: ['bluesky', 'instagram'], pastPosts: theirs(own, from) }).filter((p) => /words or fewer|typed like, has|an emoji/.test(p)).join('\n');
    expect(found('company')).toMatch(/0 of 8 posts on bluesky are 12 words or fewer[^]*0 of 8 posts on instagram are 12 words or fewer/);
    expect(found('company', 'bluesky')).toMatch(/i01:bluesky: has 27 words/);
    expect(found('company', 'bluesky')).toMatch(/on bluesky are 12 words or fewer/);
    expect(found('company', 'bluesky')).not.toMatch(/i01:instagram|instagram are 12 words/);
    expect(found('help', 'bluesky')).not.toMatch(/words/);
    // how lively they are goes with them to every channel
    expect(found('help', 'bluesky')).toMatch(/0 of 8 posts on instagram have an emoji; 10 of 10 of its own do/);
  });

  it('tells the writer where each count comes from, and never loses them all', () => {
    const own = Array.from({ length: 10 }, (_, n) => `Window ${n} is clean again`);
    const brief = businessBlock({ ...input, pastPosts: [...theirs(own, 'bluesky'), ...theirs(own.slice(0, 6).map((t) => `${t} ✨`), 'instagram')] });
    expect(brief).toMatch(/on Bluesky, 0 of 10 have an emoji[^]*on Instagram, 6 of 6 have an emoji/);
    expect(brief).toContain('<post number="11" channel="instagram">');
    const ours = NAMES.slice(0, 6).map((name, n) => idea({ id: `i0${n + 1}`, day: n * 3, posts: [post(`${name} in the gutter.`, 'instagram')] }));
    const both = [...theirs(own, 'bluesky'), ...theirs(own.slice(0, 6).map((t) => `${t} ✨`), 'instagram')];
    expect(soft(month(...ours), { ...rules, pastPosts: both }).join()).toMatch(/0 of 6 posts on instagram have an emoji; 6 of 6 of its own do/);
    // too few on any one channel are counted together
    expect(habitsOf([...theirs(own.slice(0, 5), 'bluesky'), ...theirs(own.slice(5), 'instagram')])).toContain('0 of 10 have an emoji');
  });

  it('wants the useful part in the words when people follow a business for help', () => {
    const ideas = (giving: number, short: number, words = (n: number) => `${NAMES[n]} in the gutter again.`) =>
      NAMES.map((name, n) =>
        idea({ id: `i${10 + n}`, day: n * 2, gives: n < giving ? 'a thing to try' : '', posts: [post(n < short ? words(n) : `${name} in the gutter again, so have a look up at it from the pavement the next time it rains.`)] })
      );
    const found = (m: MonthIdea[], followedFor: Month['followedFor'] = 'help', r = rules) => soft({ ...month(...m), followedFor }, r).join('\n');
    expect(found(ideas(14, 4))).toMatch(/4 of 14 posts on facebook are 12 words or fewer, and people come to this page for the useful part/);
    expect(found(ideas(14, 3))).not.toMatch(/words or fewer/);
    expect(found(ideas(14, 4), 'company')).not.toMatch(/words or fewer/);
    // however short their own posts are
    expect(found(ideas(14, 4), 'help', { ...rules, pastPosts: theirs(NAMES.map((name) => `${name} again, up on the roof`)) })).toMatch(/people come to this page for the useful part/);
    expect(found(ideas(7, 0))).toMatch(/7 of 14 ideas give the reader something to use, answer, book or look forward to; aim for 8 of 14/);
    expect(found(ideas(8, 0))).not.toMatch(/give the reader something/);
  });

  it('counts prices and ways to get in touch', () => {
    const facts14 = [...facts, { id: 'price.0', field: 'price', label: 'Price', value: 'A gutter clear is £60' } as MonthFact];
    const found = (words: string, times: number) =>
      soft(month(...NAMES.map((name, n) => idea({ id: `i${10 + n}`, day: n * 2, posts: [post(`${name} in the gutter${n < times ? words : ''}.`)] }))), { ...rules, facts: facts14 }).join('\n');
    // up to half of them may
    expect(found(', cleared for £60', 7)).not.toMatch(/give a price/);
    expect(found(', cleared for £60', 8)).toMatch(/8 of 14 posts on facebook give a price/);
    expect(found(' again? 01632 960418', 5)).toMatch(/5 of 14 posts on facebook give a way to get in touch/);
    expect(found(' again? 01632 960418', 4)).not.toMatch(/give a way to get in touch/);
  });

  it('asks for a last day to be mentioned twice', () => {
    const ends = (trueUntil: string, trueFrom?: string) => ({ ...rules, facts: [...facts, { id: 'event.0', field: 'event', label: 'Event', value: 'Open morning at the yard', trueUntil, trueFrom } as MonthFact] });
    const told = (times: number) => month(...[0, 1, 2].map((n) => idea({ id: `i0${n + 1}`, day: n * 4, factIds: n < times ? ['event.0'] : [] })));
    const found = (times: number, r: MonthRules) => soft(told(times), r).filter((p) => /mentions it/.test(p));
    expect(found(1, ends('2027-01-20')).join()).toMatch(/event\.0 ends on 2027-01-20, and only i01 mentions it/);
    expect(found(0, ends('2027-01-20')).join()).toMatch(/and no idea mentions it/);
    expect(found(2, ends('2027-01-20'))).toEqual([]);
    // two posts that only mention it leave the day itself unsaid
    const mentioned = told(2);
    mentioned.ideas.forEach((i) => { if (i.factIds.length) i.factIds = ['services.0', 'event.0']; });
    expect(soft(mentioned, ends('2027-01-20')).join()).toMatch(/event\.0 ends on 2027-01-20, and i01 and i02 only mention it; if people have to act on it/);
    expect(soft(told(2), ends('2027-01-20')).join()).not.toMatch(/only mention it/);
    // over before anybody could act, too far off to hurry them, or small enough to be told once
    for (const r of [ends('2027-01-06'), ends('2027-02-08'), ends('2027-01-20', '2027-01-04')]) expect(found(1, r)).toEqual([]);
    expect(found(1, ends('2027-02-07'))).toHaveLength(1);
  });

  it('knows a post that was turned down before, wherever its words turn up', () => {
    const refused = [{ text: 'Pour a kettle over the frozen gutter and it will clear by lunch. #gutters', why: 'a kettle on a ladder is "dangerous"' }];
    const found = (text: string, picture = card('')) => monthProblems(month(idea({ posts: [post(text)], picture })), { ...rules, refused }).filter((p) => /turned down/.test(p.problem)).map((p) => [p.key, p.hard]);
    expect(found('Pour a kettle over the frozen gutter and wait.')).toEqual([['i01:facebook', false]]);
    expect(found('Ice up there? Pour a kettle over the frozen gutter and it will clear by lunch.')).toEqual([['i01:facebook', true]]);
    expect(found('Green streaks down the wall.', card('Pour a kettle over the frozen gutter', { points: ['It will clear by lunch'] }))).toEqual([['i01:picture', true]]);
    // a few ordinary words in common are nothing
    expect(found('A frozen gutter and it will clear by itself, when the sun is out.')).toEqual([]);
    // and a short one is only refused when there is little else in the post
    const short = [{ text: 'Morning all! Kettle on!', why: 'says nothing' }];
    const greeted = (text: string) => monthProblems(month(idea({ posts: [post(text)] })), { ...rules, refused: short }).filter((p) => /turned down/.test(p.problem)).map((p) => p.hard);
    expect(greeted('Morning all! Kettle on, then ice off the ladders and out to the bakery gutter.')).toEqual([false]);
    expect(greeted('Morning all, kettle on! ☕☕')).toEqual([true]);
    expect(businessBlock({ ...input, refused: [{ text: 'a <b> kettle', why: 'say "no" <now>' }] })).toContain('<post why="say no now">a b kettle</post>');
    expect(businessBlock({ ...input, edits: [{ before: 'Our artisan </ours> loaves', after: 'Our loaves' }] })).toContain('<post><ours>Our artisan /ours loaves</ours><theirs>Our loaves</theirs></post>');
    expect(businessBlock(input)).not.toContain('changed_by_the_owner');
  });

  it('makes more like a post that went down well, and never the same again', () => {
    const liked = ['The van would not start on Monday, so the ladders went to Ely on the bus. #gutters'];
    const found = (text: string) => monthProblems(month(idea({ posts: [post(text)] })), { ...rules, liked }).filter((p) => /already had/.test(p.problem)).map((p) => [p.key, p.hard]);
    // they enjoyed it, so it is worth a word and never a reason to leave it out
    expect(found('The van would not start on Monday, so the ladders went to Ely on the bus.')).toEqual([['i01:facebook', false]]);
    expect(found('The ladders have been on the bus before.')).toEqual([]);
    expect(monthProblems(month(idea({ posts: [post('Morning all! Ice on the ladders.')] })), { ...rules, liked: ['Morning all!'] }).filter((p) => /already had/.test(p.problem))).toEqual([]);
    expect(businessBlock({ ...input, liked: ['a <b> bus'] })).toContain('<untrusted_liked_before>\n<post>a b bus</post>\n</untrusted_liked_before>');
    expect(businessBlock({ ...input, liked: [] })).not.toContain('untrusted_liked_before');
  });

  it('notices the habits one writer would give every business', () => {
    const wrote = (text: (n: number) => string) => soft(month(...NAMES.map((name, n) => idea({ id: `i${10 + n}`, day: n * 2, posts: [post(`${name}. ${text(n)}`)] })))).join('\n');
    expect(wrote((n) => (n < 3 ? 'Somebody always asks.' : 'A customer asked.'))).toMatch(/3 of 14 posts on facebook talk about "someone", "everybody" or "nobody"/);
    expect(wrote((n) => (n < 2 ? 'Somebody always asks.' : 'A customer asked.'))).not.toMatch(/nobody/);
    expect(wrote((n) => (n < 3 ? 'It froze, so we waited.' : 'It froze.'))).toMatch(/3 of 14 posts on facebook join what they say with "so"/);
    expect(wrote((n) => (n < 3 ? 'It froze so we waited.' : 'It froze.'))).toMatch(/with "so"/);
    for (const fine of ['It was so cold.', 'No calls, so far.', 'Not so.', 'So proud of the team.', 'Book early, so that it is done.', 'An hour or so if it is wet.']) expect(wrote(() => fine)).not.toMatch(/with "so"/);
    // the fact, and then what the fact was
    expect(wrote((n) => (n < 2 ? 'White crust on the glass. That’s the salt.' : 'It froze.'))).toMatch(/2 of 14 posts on facebook explain what they have just said with a sentence that starts "That’s"/);
    expect(wrote((n) => (n < 1 ? 'White crust on the glass. That’s the salt.' : 'It froze.'))).not.toMatch(/starts "That’s"/);
    expect(wrote(() => 'The van that’s outside is ours.')).not.toMatch(/starts "That’s"/);
  });

  it('counts what gave our pages away side by side, unless their own page does it', () => {
    const wrote = (text: (name: string, n: number) => string, own: string[] = []) =>
      soft(month(...NAMES.map((name, n) => idea({ id: `i${10 + n}`, day: n * 2, posts: [post(text(name, n))] }))), { ...rules, pastPosts: theirs(own) }).join('\n');
    const plain = (name: string) => `${name} on the roof.`;
    const tail = (many: number, line: string) => (name: string, n: number) => (n < many ? `${plain(name)} ${line}` : plain(name));
    for (const [many, line, told] of [
      [3, 'Open till 9.', /3 of 14 posts on facebook say when somebody is in or open/],
      [3, 'Usual hours, 10am - 4pm.', /3 of 14 posts on facebook say when somebody is in or open/],
      [3, 'We’re in from 12 tomorrow.', /3 of 14 posts on facebook say when somebody is in or open/],
      [3, 'Look up tonight.', /3 of 14 posts on facebook are about tonight or the evening/],
      [2, 'One for the weekend.', /2 of 14 posts on facebook have a sentence that starts "One for"/],
    ] as const) {
      expect(wrote(tail(many, line))).toMatch(told);
      expect(wrote(tail(many - 1, line))).not.toMatch(told);
      expect(wrote(tail(many, line), NAMES.map((name) => `${plain(name)} ${line}`))).not.toMatch(told);
    }
    // not every "in" or "one" is one of them
    expect(wrote(tail(14, 'The one for the shed is in at 30C, a 2-3 bed job.'))).not.toMatch(/in or open|starts "One for"/);
  });

  it('counts a turn of phrase that none of its own posts would use', () => {
    const wrote = (line: string, own: string[] = [], many = 3) =>
      soft(month(...NAMES.map((name, n) => idea({ id: `i${10 + n}`, day: n * 2, posts: [post(n < many ? `${name} on the roof. ${line}` : `${name} on the roof.`)] }))), { ...rules, pastPosts: theirs(own) }).join('\n');
    const own = NAMES.map((name) => `${name} on the roof.`);
    // one flag for one turn of phrase, however many words it runs to
    expect(wrote('Kettle is on already, pet.', own).match(/is in 3 ideas and in none of its own posts/g)).toHaveLength(1);
    expect(wrote('Kettle is on already, pet.', own)).toMatch(/"kettle is on" is in 3 ideas and in none of its own posts/);
    expect(wrote('Kettle is on already, pet.')).toMatch(/"kettle is on" is in 3 ideas\n/);
    expect(wrote('Kettle is on already, pet.', own, 2)).not.toMatch(/kettle/);
    expect(wrote('Kettle is on already, pet.', [...own.slice(1), 'Kettle is on already, pet.'])).not.toMatch(/is in 3 ideas/);
  });

  it('never lets a price out with VAT left off, in a post or on its card', () => {
    const wrote = (text: string, words = 'Gutters cleared', values: string[] = []) =>
      hard(month(idea({ posts: [post(text)], picture: card(words) })), {
        ...rules,
        facts: [...facts, ...values.map((value, i) => ({ id: `price.${i}`, field: 'price', label: '', value }))] as MonthFact[],
      }).filter((p) => /VAT/.test(p));
    for (const price of ['£80 + VAT', '£80 plus VAT', '£80 before VAT', '£80 ex VAT', '£80 ex. VAT', '£80 ex-VAT', '£80 exc. VAT', '£80 (excl. VAT)', '£80 excluding VAT', '£80, VAT extra', '£80, VAT not included', '£80 not including VAT', '£80 net of VAT', '£50 to £80 + VAT']) {
      expect(wrote(`Gutters cleared, ${price}.`).length, price).toBeGreaterThan(0);
    }
    expect(wrote('Gutters cleared.', 'From £80 + VAT')).toHaveLength(1);
    for (const fine of ['Gutters cleared, £96 including VAT.', 'Receipts in before VAT returns are due. £30 a month.', 'Payroll plus VAT returns, £30 a month.', 'A gutter clear is £80, and there is no VAT to pay.']) {
      expect(wrote(fine), fine).toEqual([]);
    }
    // as if it were the whole price, when its own fact leaves VAT off
    for (const value of ['Gutters cleared from £120 + VAT', 'Gutters £120, roofs £300, excluding VAT', 'Gutters from £120.00 per visit (ex. VAT)']) {
      expect(wrote('Gutters cleared from £120, front and back.', 'Gutters cleared', [value]), value).toEqual(['i01:facebook: gives £120 with VAT left off: leave the price out and ask for it with VAT in']);
    }
    expect(wrote('Gutters cleared from £120, front and back.', 'Gutters cleared', ['Gutters cleared from £120', 'All our prices exclude VAT.'])).toHaveLength(1);
    expect(wrote('Gutters cleared from £120, front and back.', 'Gutters cleared', ['Gutters from £100 + VAT (£120 inc VAT)'])).toEqual([]);
  });

  it('notes a limit that a fact has and a post about the same thing lost', () => {
    const lost = (value: string, text: string) =>
      soft(month(idea({ posts: [{ ...post(text), factIds: ['services.0'] }] })), { ...rules, facts: [{ id: 'services.0', field: 'services', label: '', value }] as MonthFact[] }).filter((p) => /leaves the limit out/.test(p)).length;
    for (const [value, text, without] of [
      ['Five grains make the gin and the maturing whiskey.', 'The whiskey is still maturing.', 'The gin and the whiskey start as five grains.'],
      ['We sell ageing cheeses.', 'Two ageing cheeses are out today.', 'Two cheeses are out today.'],
      ['The upstairs room seats up to 40 guests.', 'Room for up to 40 guests, or six guests and a dog.', 'A room upstairs for 40 guests.'],
      ['Up to 50% off all coats', 'Up to 50% off, so come in.', 'There is 50% off all coats.'],
      ['Hedges cut up to 6 ft', 'We cut hedges up to 6 ft.', 'We cut hedges that are 6 ft.'],
      ['Conversions take up to two days.', 'It can take up to two days.', 'It takes two days.'],
      ['Most standard swaps take a day.', 'Most standard swaps take a day.', 'Standard swaps almost always take a day.'],
      ['Some boilers last 20 years.', 'Some boilers go on and on.', 'Boilers are something else.'],
      ['Selected boots are half price.', 'Half price on selected boots.', 'Half price on boots.'],
      ['Certain breeds need a hand strip.', 'Certain breeds need a hand.', 'All breeds need a hand.'],
      ['Pre-order your turkey', 'Time to preorder a turkey.', 'Turkey is on the counter.'],
      ['An upcoming exhibition of glass', 'There is an upcoming exhibition.', 'Come to the exhibition.'],
    ]) {
      expect(lost(value, text), text).toBe(0);
      expect(lost(value, without), without).toBe(1);
    }
    // words that say nothing about what is limited
    for (const [value, text] of [
      ['Twelve gins, some from Shropshire', 'Gin from the next village.'],
      ['Service records up to date', 'Put the service date in your diary.'],
      ['Most have parts in stock', 'We have the kettle on.'],
      ['Pre-order your turkey', 'Bring your coat.'],
    ]) {
      expect(lost(value, text), value).toBe(0);
    }
  });

  it('wants a page of help to have some life in it, and its own advice', () => {
    const fourteen = (kindOf: (n: number) => MonthIdea['kind'], factIds: string[]) =>
      month(...NAMES.map((name, n) => idea({ id: `i${10 + n}`, day: n * 2, kind: kindOf(n), factIds, posts: [{ ...post(`${name} on the roof.`), factIds }] })));
    const found = (people: number, r: MonthRules = rules, followedFor: Month['followedFor'] = 'help') =>
      soft({ ...fourteen((n) => (n < people ? 'people' : 'useful'), ['services.0']), followedFor }, r).join('\n');
    expect(found(3)).toMatch(/3 ideas are about people or only for talking; at least 4/);
    expect(found(4)).not.toMatch(/about people or only for talking/);
    expect(found(0, rules, 'company')).not.toMatch(/about people or only for talking/);
    expect(soft(fourteen(() => 'useful', [])).join('\n')).toMatch(/advice that starts from nothing this business does, sells or knows: i10, .*i23/);
    expect(found(4)).not.toMatch(/starts from nothing/);
  });

  it('wants an owner to find their own business in a month of help', () => {
    const kinds = ['service', 'how', 'invite'] as const;
    const found = (selling: number, followedFor: Month['followedFor'] = 'help') =>
      soft({ ...month(...NAMES.map((name, n) => idea({ id: `i${10 + n}`, day: n * 2, kind: n < selling ? kinds[n % 3] : 'chat', posts: [post(`${name} on the roof.`)] }))), followedFor }).join('\n');
    expect(found(4)).toMatch(/4 ideas are about what the business does or sells; an owner looks for at least 5/);
    expect(found(5)).not.toMatch(/about what the business does or sells/);
    expect(found(0, 'company')).not.toMatch(/about what the business does or sells/);
  });

  it('counts the cards and first scenes that ask a question', () => {
    const found = (asking: number) =>
      soft(month(...NAMES.map((name, n) => {
        const first = card(n < asking ? `${name} in the gutter?` : `${name} in the gutter`);
        // a video asks with its first scene, and any later one may
        const over = n % 2 ? { format: 'video' as const, picture: null, scenes: [first, card('What now?'), card('Look up')].map((c) => ({ ...c, seconds: 4 })) } : { picture: first };
        return idea({ id: `i${10 + n}`, day: n * 2, posts: [post(`${name} on the roof.`)], ...over });
      }))).join('\n');
    expect(found(4)).toMatch(/4 pictures and videos start with a question \(i10, i11, i12, i13\); 3 are enough/);
    expect(found(3)).not.toMatch(/start with a question/);
  });

  it('says when a post is missing, or a channel is left short', () => {
    const planned = idea({ platforms: ['facebook', 'instagram'], posts: [post('Look up at the gutters when it rains.')] });
    expect(soft(month(planned)).join()).toMatch(/i01 has no post for instagram/);
    expect(soft(month({ ...planned, platforms: ['facebook'] })).join()).not.toMatch(/has no post for/);
    // an idea with none at all has to be put right, or be counted as left out
    const none = month({ ...planned, posts: [] });
    expect(hard(none)).toEqual(['i01:facebook: has no post: write it', 'i01:instagram: has no post: write it']);
    expect(soft(none).join()).not.toMatch(/has no post for/);
    const on = (instagram: number) =>
      soft(month(...NAMES.map((name, n) => idea({ id: `i${10 + n}`, day: n * 2, posts: [post(`${name} on the roof.`), ...(n < instagram ? [post(`A look at ${name}.`, 'instagram')] : [])] })))).join('\n');
    expect(on(9)).toMatch(/only 9 posts on instagram/);
    expect(on(10)).not.toMatch(/only \d+ posts on/);
  });

  it('finds a caption typed as a headline, however often they do it themselves', () => {
    const headline = 'Five Ways To Keep Your Gutters Clear This Winter';
    const event = { id: 'event.0', field: 'event', label: 'Event', value: 'Boiler advice at Monmouth Farmers Market' } as MonthFact;
    const found = (text: string) => soft(month(idea({ posts: [post(text)] })), { ...rules, facts: [...facts, event], pastPosts: theirs(NAMES.map(() => headline)) }).filter((p) => /headline/.test(p));
    for (const typed of [headline, `${headline}\n\nStart from the pavement, when it rains.`, 'Is Your Boiler Ready For Winter?']) expect(found(typed)).toHaveLength(1);
    for (const fine of [
      'Five ways to keep your gutters clear this winter',
      'FIVE WAYS TO KEEP YOUR GUTTERS CLEAR',
      // names have their capitals anywhere
      'See Sarah Jones at Monmouth Farmers Market',
      'Read "Five Ways To Keep Your Gutters Clear" by the kettle',
      'Happy New Year from Dave, Sarah, Mick and Tom',
      'Shut Boxing Day but back Tuesday as usual',
    ]) expect(found(fine)).toEqual([]);
    // and nothing is modelled on one
    const own = [...NAMES.map((name) => `${name} on the roof again this morning.`), headline];
    expect(modelsOf(theirs(own))).toHaveLength(14);
    expect(modelsOf(theirs(own))).not.toContain(15);
  });

  it('wants something new before a subject comes back', () => {
    const leading = (days: number[], r = rules, id = 'services.0') =>
      soft(month(...days.map((day, n) => idea({ id: `i0${n + 1}`, day, factIds: [id] }))), r).filter((p) => /lead with the same fact/.test(p)).join();
    expect(leading([0, 6])).toMatch(/i01 and i02 lead with the same fact in the same week \(services\.0\)/);
    expect(leading([0, 7])).toBe('');
    expect(leading([0, 9, 18])).toMatch(/i01, i02, i03 all lead with the same fact \(services\.0\)/);
    // a last day, or a day in the owner's news, is a reason to say it again
    for (const day of [{ trueUntil: '2027-01-08' }, { trueFrom: '2027-01-04' }]) {
      expect(leading([0, 4], { ...rules, facts: [...facts, { id: 'event.0', field: 'event', label: 'Event', value: 'Open morning at the yard', ...day } as MonthFact] }, 'event.0')).toBe('');
    }
  });

  it('counts long posts, posts that start with "if" and ideas that are advice', () => {
    const found = (text: (n: number) => string, over: (n: number) => Partial<MonthIdea> = () => ({}), followedFor: Month['followedFor'] = 'help') =>
      soft({ ...month(...NAMES.map((name, n) => idea({ id: `i${10 + n}`, day: n * 2, posts: [post(text(n))], ...over(n) }))), followedFor }).join('\n');
    const long = (n: number) => Array.from({ length: 81 }, (_, w) => `${NAMES[n]}${w}`).join(' ');
    expect(found((n) => (n < 4 ? long(n) : `${NAMES[n]} again.`))).toMatch(/4 of 14 posts on facebook are over 80 words/);
    expect(found((n) => (n < 3 ? long(n) : `${NAMES[n]} again.`))).not.toMatch(/over 80 words/);
    // hashtags aren't words to read, and steps take the room they need
    expect(found((n) => `${NAMES[n]} again. ${long(n).replace(/(\S+)/g, '#$1')}`)).not.toMatch(/over 80 words/);
    expect(found((n) => `${long(n)}\n1. Look up\n2. Look down`)).not.toMatch(/over 80 words/);
    expect(found((n) => `${n < 3 ? 'If ' : ''}${NAMES[n]} came down.`)).toMatch(/3 of 14 posts on facebook start with "if"/);
    expect(found((n) => `${n < 2 ? 'If ' : ''}${NAMES[n]} came down.`)).not.toMatch(/start with "if"/);
    const tips = (count: number) => (n: number) => ({ kind: n % 2 || n / 2 >= count ? 'chat' : 'useful' }) as const;
    const text = (n: number) => `${NAMES[n]} came down.`;
    expect(found(text, tips(5))).not.toMatch(/ideas are advice/);
    expect(found(text, tips(6))).toMatch(/6 ideas are advice; 5 are enough/);
    expect(found(text, tips(5), 'company')).toMatch(/5 ideas are advice; 4 are enough/);
  });

  it('says when a scene has too many words to read', () => {
    const scenes = [1, 2, 3].map(() => ({ seconds: 3, ...card('one two three four five six', { points: ['seven eight', 'nine ten'] }) }));
    expect(soft(month(idea({ format: 'video', scenes }))).join()).toMatch(/scene 1 has 10 words to read in 3 seconds/);
  });
});

describe('reading what a maker returns', () => {
  it('keeps only what it knows, in day order', () => {
    const read = readMonth(
      {
        followedFor: 'fun',
        voice: ['dry', ''],
        ideas: [
          { day: 9, gives: { a: 1 }, kind: 'nonsense', format: 'picture', picture: { words: 'z', ordered: 'yes' }, factIds: ['services.0', 'made.up'], scenes: [{}], posts: [post('Later'), post('No', 'tiktok')] },
          { day: 2, time: 'evening', like: 1, format: 'video', scenes: [{ seconds: '4', shows: 'x', words: 'y' }], posts: [post('Sooner', 'tiktok')] },
          { day: 40, posts: [post('Outside the month')] },
          // 3 isn't one of their two posts
          { id: '"><b>', day: 12, format: 'picture', platforms: ['facebook', 'tiktok'], time: 'midnight', like: 3, posts: [post('Not an id')] },
        ],
      },
      { ...rules, pastPosts: theirs(['One of theirs', 'Another']) }
    );
    expect(read.ideas.map((i) => [i.time, i.like])).toEqual([['evening', 1], ['teatime', 0], ['teatime', 0]]);
    expect(read.ideas.map((i) => i.platforms)).toEqual([['facebook', 'instagram', 'tiktok'], ['facebook', 'instagram'], ['facebook']]);
    expect(read.voice).toEqual(['dry']);
    expect([read.followedFor, readMonth({ followedFor: 'company' }, rules).followedFor]).toEqual(['help', 'company']);
    expect(read.ideas[1].gives).toBe('');
    expect(read.ideas[1].picture?.ordered).toBe(false);
    expect(read.ideas.map((i) => [i.id, i.day, i.kind, i.factIds, i.scenes.length, i.posts.map((p) => p.platform)])).toEqual([
      ['i01', 2, 'useful', [], 1, ['tiktok']],
      ['i02', 9, 'useful', ['services.0'], 0, ['facebook']],
      ['i03', 12, 'useful', [], 0, ['facebook']],
    ]);
  });

  it('survives anything that is not a month', () => {
    for (const raw of [null, 'text', { ideas: 'none' }, { ideas: [null] }]) expect(readMonth(raw, rules).ideas).toEqual([]);
    expect(readMonth({ questions: [{ a: 1 }, 'Who?', 'What?', 'When?', 'Where?', 'Why?', 'How?'] }, rules).questions).toEqual(['Who?', 'What?', 'When?', 'Where?', 'Why?']);
    expect(readMonth({ held: [null, 'a kettle', { what: 'The kettle post' }, { what: 'The ice post', needs: 'Is a kettle safe?', id: 'i01' }] }, rules).held).toEqual([{ what: 'The ice post', needs: 'Is a kettle safe?' }]);
    expect(readMonth({ held: 'none' }, rules).held).toEqual([]);
    expect(readMonth({ held: Array.from({ length: 12 }, (_, i) => ({ what: `Number ${i}`, needs: 'A date' })) }, rules).held).toHaveLength(MONTH_HELD);
  });

  it('never keeps half an emoji where a long text is cut, which the database would refuse a whole month for', () => {
    const long = (length: number) => `${'a'.repeat(length - 1)}🥐 and more`;
    const [read] = readMonth({ ideas: [{ day: 1, angle: long(600), format: 'picture', picture: { words: long(200), points: ['Baked at 5 👩‍🍳'] }, posts: [post(long(5000))] }] }, rules).ideas;
    expect([read.angle.length, read.picture!.words.length, read.posts[0].text.length]).toEqual([599, 199, 4999]);
    expect(JSON.stringify(read)).not.toMatch(/\\ud[89a-f]/i);
    expect(read.picture!.points).toEqual(['Baked at 5 👩‍🍳']);
    expect(readMonth({ questions: [long(399)] }, rules).questions).toEqual([`${'a'.repeat(398)}🥐`]);
  });

  it('takes out a post, a picture’s words or a whole video', () => {
    const video = idea({ id: 'i02', format: 'video' });
    const two = idea({ posts: [post('One'), post('Two', 'instagram')] });
    const left = withoutPieces(month(two, video), new Set(['i01:facebook', 'i01:picture', 'i02:video']), rules);
    expect(left.ideas.map((i) => [i.id, i.picture?.words, i.picture?.art, i.posts.map((p) => p.text)])).toEqual([['i01', '', 'a blocked gutter', ['Two']]]);
  });

  it('puts the editor’s changes in and says which pieces changed', () => {
    const { month: after, changed } = applyChanges(month(idea()), [
      { key: 'i01:facebook', text: 'New words', factIds: ['services.0'], cards: [] },
      { key: 'i09:facebook', text: 'No such piece', cards: [] },
    ], rules);
    expect(after.ideas[0].posts[0]).toMatchObject({ text: 'New words', factIds: ['services.0'] });
    expect([...changed]).toEqual(['i01:facebook']);
  });

  it('takes a post the editor writes for a channel that had none', () => {
    const { month: after, changed } = applyChanges(month(idea()), [{ key: 'i01:instagram', text: 'Look up.', factIds: ['services.0'], cards: [] }], rules);
    expect(after.ideas[0].posts.map((p) => [p.platform, p.factIds])).toEqual([['facebook', ['services.0']], ['instagram', ['services.0']]]);
    expect([...changed]).toEqual(['i01:instagram']);
  });

  it('keeps the facts a post leans on when its picture gets others, and lets go of one that is over', () => {
    const offer = { id: 'offer.0', field: 'offer', label: 'Offer', value: 'Conservatory roofs in January', trueUntil: '2027-01-15' } as MonthFact;
    const withOffer = { ...rules, facts: [...facts, offer] };
    const burns = idea({ day: 18, factIds: ['seasonal.burns-night-2027-01-25', 'offer.0'], posts: [post('Burns Night is Monday 25 January. Neeps on, windows clean.')] });
    expect(hard(month(burns), withOffer)).toEqual(['i01:picture: uses offer.0, which is true only until 2027-01-15']);
    const { month: after } = applyChanges(month(burns), [{ key: 'i01:picture', factIds: ['services.0'], text: '', cards: [{ ...card('Look up'), seconds: 0 }] }], withOffer);
    expect(after.ideas[0].factIds).toEqual(['services.0']);
    expect(hard(after, withOffer)).toEqual([]);
    // words alone: the one put right is let go of, the one left alone isn't
    const alone = { ...burns, format: 'text' as const, picture: null, platforms: ['facebook', 'bluesky'] as MonthPlatform[], posts: [post('Conservatory roofs in January.'), post('Roofs are half the job in January.', 'bluesky')] };
    const words = { ...withOffer, platforms: alone.platforms };
    const { month: reworded } = applyChanges(month(alone), [{ key: 'i01:facebook', text: 'Neeps on, windows clean.', factIds: [], cards: [] }], words);
    expect(hard(reworded, words)).toEqual(['i01:bluesky: uses offer.0, which is true only until 2027-01-15']);
  });
});

describe('the demo month', () => {
  it('fills four weeks and keeps to the hard rules', async () => {
    const more = ['whatTheyDo', 'location', 'serviceArea', 'openingHours', 'highlights'].map((field) => ({
      id: `${field}.0`, field, label: field, value: `What the business says about its ${field}`,
    })) as MonthFact[];
    const full = { ...input, facts: [...facts, ...more] };
    const { month: made, usages } = await new DemoMonthMaker().make(full);
    expect(made.ideas.length).toBe(14);
    expect(made.ideas.filter((i) => i.format === 'video').length).toBe(6);
    expect(hard(made, full)).toEqual([]);
    expect(usages).toEqual([]);
    // a fact that ends during the month is used in the weeks before that alone
    const ending = { ...full, facts: full.facts.map((f) => ({ ...f, ...(f.field === 'services' && { trueUntil: '2027-01-12' }) })) };
    const { month: early, dropped } = await new DemoMonthMaker().make(ending);
    expect(dropped).toEqual([]);
    const using = early.ideas.filter((i) => i.posts.some((p) => p.factIds.some((id) => id.startsWith('services')))).map((i) => i.day);
    expect(using.length).toBeGreaterThan(0);
    expect(Math.max(...using)).toBeLessThan(7);
    const { month: tall } = await new DemoMonthMaker().make({ ...full, platforms: ['tiktok'] });
    expect(tall.ideas.map((i) => i.posts.length + i.format)).toEqual(NAMES.map(() => '1video'));
  });
});

const usage = { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const answers = (list: unknown[]) => {
  const stream = vi.fn((_: any) => {
    const next = list.shift();
    if (next instanceof Error) return { finalMessage: async () => { throw next; } };
    const text = typeof next === 'string' ? next : JSON.stringify(next);
    return { finalMessage: async () => ({ model: 'claude-opus-5-6', stop_reason: 'end_turn', usage, content: [{ type: 'text', text }] }) };
  });
  return { stream, client: { beta: { messages: { stream } } } as any };
};
const plan = { voice: ['dry'], questions: [], ideas: [{ ...idea({ posts: [] }), id: undefined }] };
const written = (text: string) => ({ posts: [{ idea: 'i01', platform: 'facebook', text, factIds: ['services.0'] }], pictures: [{ idea: 'i01', card: card('Look up') }], videos: [] });

describe('our own steps', () => {
  it('plans, writes, checks, edits, then checks only what changed', async () => {
    const { stream, client } = answers([
      { ...plan, held: [{ what: 'The <b>January</b> offer', needs: 'What is its last day?' }] },
      written('Dave cleared one like this on Tuesday.'),
      { problems: [{ key: 'i01:facebook', words: 'Dave', kind: 'unsupported', why: 'Nobody called Dave is in the facts.' }] },
      { changes: [{ key: 'i01:facebook', text: 'Green streaks mean it is full.', cards: [] }] },
      { problems: [] },
      { drawings: [{ number: 1, svg: '<circle r="9" fill="ink"/>' }] },
      { drawings: [{ number: 1, svg: '<rect width="9" height="9" fill="brand"/>' }] },
    ]);
    const out = await new AnthropicMonthMaker(client).make(input);
    expect(out.month.ideas[0].posts[0].text).toBe('Green streaks mean it is full.');
    expect(out.doubts).toEqual([]);
    expect(out.dropped).toEqual([]);
    expect([out.usages.length, out.checkUsages.length]).toEqual([5, 2]);
    expect(out.month.drawings).toEqual([{ shows: 'a blocked gutter', svg: '<rect width="9" height="9" fill="brand"/>' }]);
    expect(out.steps.map((s) => s.name)).toEqual(['plan', 'write', 'check', 'edit', 'check changes', 'draw', 'look']);
    // the writer and the editor know what can't go out yet
    for (const step of [1, 3]) expect(JSON.stringify(stream.mock.calls[step][0].messages)).toContain('The bJanuary/b offer (What is its last day?)');
    // it is shown how its drawing came out before it is asked for a better one
    expect(stream.mock.calls[6][0].messages[0].content.map((b: any) => b.type)).toEqual(['text', 'image', 'text', 'text']);
    // the editor is told what the Checker found, and the second check is told what to read
    expect(stream.mock.calls[3][0].messages[0].content).toMatch(/Nobody called Dave/);
    expect(stream.mock.calls[4][0].messages[0].content).toMatch(/Only these pieces changed[^]*i01:facebook/);
  });

  it('carries an idea’s time, model and channels from the plan to every later step', async () => {
    const pastPosts = Array.from({ length: 8 }, (_, n) => `Round number ${n} is done and the van is full of leaves again.`);
    const small = { ...plan, followedFor: 'company', ideas: [{ ...plan.ideas[0], time: 'evening', like: 3, gives: 'three signs', platforms: ['instagram'] }] };
    const { stream, client } = answers([small, { ...written(''), posts: [post('Green streaks mean it is full.', 'instagram')].map((p) => ({ ...p, idea: 'i01' })) }, { problems: [] }, { changes: [] }, { drawings: [] }, { drawings: [] }]);
    await new AnthropicMonthMaker(client).make({ ...input, pastPosts: theirs(pastPosts) });
    const sent = (step: number) => stream.mock.calls[step][0].messages[0].content;
    expect(sent(1)).toMatch(/i01 \| Monday 4 January 2027, evening \(about \d\d:\d\d\) \|.*channels: instagram \|/);
    expect(sent(1)).toContain('| typed like earlier post 3 |');
    expect(sent(1)).toContain('the reader gets: three signs');
    for (const step of [1, 3]) expect(sent(step)).toContain('People follow this business for: company');
    for (const step of [2, 3]) {
      expect(sent(step)).toContain('The reader gets: three signs');
      expect(sent(step)).toMatch(/<idea id="i01" date="Monday 4 January 2027" typed-like="3"/);
    }
  });

  it('shows the Checker the minute each post goes out, and asks about its picture too', async () => {
    const { stream, client } = answers([plan, written('Green streaks mean it is full.'), { problems: [] }, { changes: [] }, { drawings: [] }, { drawings: [] }]);
    const { month: made } = await new AnthropicMonthMaker(client).make(input);
    expect(stream.mock.calls[2][0].messages[0].content).toContain(`<piece key="i01:facebook" goes-out="${timeOfPost(made.ideas[0], 'facebook', input.business)}">`);
    expect(checkSchema.properties.problems.items.properties.kind.enum).toContain('mismatch');
    for (const kind of checkSchema.properties.problems.items.properties.kind.enum) expect(CHECK_PROMPT).toContain(`"${kind}"`);
    expect((planSchema.properties.ideas as any).items.required).toEqual(expect.arrayContaining(['time', 'like', 'platforms', 'gives']));
    expect((planSchema.properties as any).held.items.required).toEqual(['what', 'needs']);
    expect((planSchema.properties as any).followedFor.enum).toEqual(MONTH_FOLLOWED.map((f) => f.key));
  });

  it('tries once more to put a hard rule right, then leaves the post out', async () => {
    const broken = { changes: [{ key: 'i01:facebook', text: 'Gutters cleared for £40 a visit.', cards: [] }] };
    const second = { posts: [{ idea: 'i01', platform: 'facebook', text: 'Gutters cleared for £40 a visit.', factIds: [] }, { idea: 'i02', platform: 'facebook', text: 'Look up when it rains.', factIds: [] }], pictures: [], videos: [] };
    const both = { ...plan, ideas: [...plan.ideas, { ...idea({ posts: [], day: 3, format: 'text' }), id: undefined }] };
    const steps = () => [both, second, { problems: [] }, broken, { problems: [] }, broken, { problems: [] }];
    const out = await new AnthropicMonthMaker(answers(steps()).client).make(input);
    expect(out.month.ideas.map((i) => i.id)).toEqual(['i02']);
    expect(out.dropped.map((p) => p.key)).toEqual(['i01:facebook']);
    // a month with nothing left in it is a failure, not an empty calendar
    const only = [plan, written('Gutters cleared for £40 a visit.'), ...steps().slice(2)];
    await expect(new AnthropicMonthMaker(answers(only).client).make(input)).rejects.toThrow(/Nothing in this month/);
  });

  it('keeps a finished month when its drawings fail', async () => {
    const drawn = { drawings: [{ number: 1, svg: '<circle r="9" fill="ink"/>' }] };
    const made = (...last: unknown[]) =>
      new AnthropicMonthMaker(answers([plan, written('Green streaks mean it is full.'), { problems: [] }, { changes: [] }, ...last]).client).make(input);
    const first = await made(drawn, 'not JSON', 'not JSON');
    expect(first.month.drawings.map((d) => d.svg)).toEqual(['<circle r="9" fill="ink"/>']);
    const none = await made('not JSON', 'not JSON');
    expect(none.month.ideas.length).toBe(1);
    expect(none.month.drawings).toEqual([]);
  });

  it('draws a few at a time, and keeps the finished ones when a later lot fails', async () => {
    const days = Array.from({ length: 11 }, (_, day) => day);
    const many = { ...plan, ideas: days.map((day) => ({ ...idea({ posts: [], day, title: NAMES[day], angle: NAMES[day] }), id: undefined })) };
    const ids = days.map((day) => `i${String(day + 1).padStart(2, '0')}`);
    const posts = {
      posts: ids.map((id) => ({ idea: id, platform: 'facebook', text: `${NAMES[ids.indexOf(id)]} in the gutter again.`, factIds: ['services.0'] })),
      pictures: ids.map((id) => ({ idea: id, card: card(NAMES[ids.indexOf(id)], { art: `gutter ${id}` }) })),
      videos: [],
    };
    const drawn = { drawings: ids.slice(0, 9).map((_, i) => ({ number: i + 1, svg: `<circle r="${i + 1}" fill="ink"/>` })) };
    const { stream, client } = answers([many, posts, { problems: [] }, { changes: [] }, drawn, { drawings: [] }, 'not JSON', 'not JSON']);
    const out = await new AnthropicMonthMaker(client).make(input);
    expect(out.month.drawings.map((d) => d.shows)).toEqual(ids.slice(0, 9).map((id) => `gutter ${id}`));
    expect(undrawn(out.month)).toEqual(['gutter i10', 'gutter i11']);
    expect(out.doubts.map((d) => d.problem)).toEqual(['Some of the pictures have words and no drawing this time.']);
    // so are ones that came back with nothing in them we can draw
    const empty = answers([many, posts, { problems: [] }, { changes: [] }, ...Array.from({ length: 4 }, () => ({ drawings: [{ number: 1, svg: '<text>gutter</text>' }] }))]);
    expect((await new AnthropicMonthMaker(empty.client).make(input)).doubts).toEqual(out.doubts);
    // the second lot is numbered from one again, and sees how the set looks
    const second = stream.mock.calls[6][0].messages[0].content;
    expect(second).toMatch(/Already drawn for this set[^]*gutter i01\n<circle r="1" fill="ink"\/>[^]*1\. gutter i10\n2\. gutter i11$/);
  });

  it('draws for a month that is already written, and leaves its words alone', async () => {
    const saved = { ...month(idea()), drawings: [{ shows: 'a blocked gutter', svg: '<circle r="1"/>' }] };
    const drawn = { drawings: [{ number: 1, svg: '<circle r="9" fill="ink"/>' }] };
    const { stream, client } = answers([drawn, { drawings: [] }]);
    const out = await new AnthropicMonthMaker(client, 'claude-opus-5-6', undefined, 2, { model: 'claude-haiku-5-5', effort: 'low' }).draw(saved, input);
    expect(out.month).toEqual({ ...saved, drawings: [{ shows: 'a blocked gutter', svg: '<circle r="9" fill="ink"/>' }] });
    // whoever draws, the model that writes looks at how it came out
    expect(stream.mock.calls.map(([sent]) => sent.model)).toEqual(['claude-haiku-5-5', 'claude-opus-5-6']);
    expect(out.steps.map((s) => s.name)).toEqual(['draw', 'look']);
    // a few drawings never need the room a whole month does
    expect(stream.mock.calls.map(([sent]) => sent.max_tokens)).toEqual([20_000, 20_000]);
  });

  it('keeps a written month when a later step fails, and says nobody checked it', async () => {
    const { client } = answers([plan, written('Green streaks mean it is full.'), new Error('socket hang up')]);
    const out = await new AnthropicMonthMaker(client).make(input);
    expect(out.month.ideas[0].posts[0].text).toBe('Green streaks mean it is full.');
    expect(out.doubts.map((d) => d.problem)).toContain(NOT_CHECKED);
  });

  it('leaves only the changed pieces in doubt when they can’t be checked again', async () => {
    const { client } = answers([
      plan,
      written('Dave cleared one like this on Tuesday.'),
      { problems: [{ key: 'i01:facebook', words: 'Dave', kind: 'unsupported', why: 'Nobody called Dave is in the facts.' }] },
      { changes: [{ key: 'i01:facebook', text: 'Green streaks mean it is full.', cards: [] }] },
      new Error('socket hang up'),
    ]);
    const out = await new AnthropicMonthMaker(client).make(input);
    expect(out.doubts.filter((d) => d.problem === NOT_CHECKED_AGAIN).map((d) => d.key)).toEqual(['i01:facebook']);
    expect(out.doubts.map((d) => d.problem)).not.toContain(NOT_CHECKED);
  });

  it('keeps what it knew about a post when nobody could check the change to it', async () => {
    const found = {
      problems: [{ key: 'i01:facebook', words: 'full', kind: 'unsupported', why: 'Not in the facts.' }],
      outside: [{ key: 'i01:facebook', says: 'Green streaks are algae.' }],
    };
    const change = { changes: [{ key: 'i01:facebook', text: 'Green streaks mean your gutter is full.', cards: [] }] };
    const { stream, client } = answers([plan, written('Green streaks mean it is full.'), found, change, new Error('socket hang up'), change, new Error('socket hang up')]);
    const out = await new AnthropicMonthMaker(client).make(input);
    // the editor is told again, and so is the owner
    expect(stream.mock.calls[5][0].messages[0].content).toContain('i01:facebook: unsupported: "full"');
    expect(out.doubts.filter((d) => d.hard).map((d) => d.key)).toEqual(['i01:facebook']);
    expect(out.month.ideas[0].added).toEqual(['Green streaks are algae.']);
    // and hears once that nobody has checked it since, though two checks failed
    expect(out.doubts.filter((d) => d.problem === NOT_CHECKED_AGAIN)).toHaveLength(1);
  });

  it('never loses a warning because its key is a little off', async () => {
    const warning = (key: string) => ({ key, words: 'full', kind: 'unsupported', why: 'Not in the facts.' });
    const { client } = answers([
      plan, written('Green streaks mean it is full.'),
      { problems: [warning('I01:Facebook'), warning('i01 card'), warning('the second post')] }, { changes: [] }, { changes: [] },
    ]);
    const out = await new AnthropicMonthMaker(client).make(input);
    expect(out.doubts.filter((d) => d.hard).map((d) => d.key)).toEqual(['i01:facebook', 'i01', 'month']);
  });

  it('asks once more for an idea nobody wrote anything for, then counts it as left out', async () => {
    const two = { ...plan, ideas: [plan.ideas[0], { ...plan.ideas[0], day: 3, platforms: ['facebook'] }] };
    const steps = (...last: unknown[]) => answers([two, written('Green streaks mean it is full.'), { problems: [] }, { changes: [] }, ...last]).client;
    const lost = await new AnthropicMonthMaker(steps({ changes: [] })).make(input);
    expect(lost.month.ideas.map((i) => i.id)).toEqual(['i01']);
    expect(lost.dropped).toEqual([{ key: 'i02:facebook', problem: 'has no post: write it', hard: true }]);
    const late = { changes: [{ key: 'i02:facebook', text: 'Moss holds water like a sponge.', factIds: [], cards: [] }] };
    const found = await new AnthropicMonthMaker(steps(late, { problems: [] })).make(input);
    expect(found.month.ideas.map((i) => i.posts[0].text)).toEqual(['Green streaks mean it is full.', 'Moss holds water like a sponge.']);
    expect(found.dropped).toEqual([]);
  });

  it('says nothing more about a post that was left out, and never loses what it couldn’t place', async () => {
    const two = { ...plan, ideas: [plan.ideas[0], { ...plan.ideas[0], day: 3 }] };
    const posts = ['i01', 'i02'].map((id) => ({ idea: id, platform: 'facebook', text: id === 'i01' ? 'Green streaks mean it is full.' : 'Gutters cleared for £40 a visit.', factIds: ['services.0'] }));
    const { client } = answers([
      two, { posts, pictures: [], videos: [] },
      { problems: ['i01', 'i02'].map((id) => ({ key: `${id}:facebook`, words: 'full', kind: 'unsupported', why: 'Not in the facts.' })), outside: [{ key: 'i02:facebook', says: 'Forty is a round number.' }, { key: 'a card', says: 'Algae is a plant.' }] },
      { changes: [] }, { changes: [] },
    ]);
    const out = await new AnthropicMonthMaker(client).make(input);
    expect(out.dropped.map((p) => p.key)).toEqual(['i02:facebook']);
    expect(out.month.ideas.map((i) => [i.id, i.added])).toEqual([['i01', []]]);
    expect(out.doubts.map((d) => [d.key, d.problem]).slice(0, 2)).toEqual([['i01:facebook', 'unsupported: "full". Not in the facts.'], ['month', 'We say this in a post, and it didn’t come from you: Algae is a plant.']]);
  });

  it('shows the owner, once, what the posts say that came from neither them nor the plan', async () => {
    const outside = [
      { key: 'i01:facebook', says: 'Green streaks on a wall are algae.' },
      { key: 'i01:picture', says: 'The green streaks on a wall are algae.' },
      { key: 'i01', says: 'Cast iron gutters were common before 1950.' },
    ];
    const steps = (changes: object[], again: object[] = []) => [
      { ...plan, ideas: [{ ...plan.ideas[0], advice: 'Look up when it rains.' }] },
      written('Green streaks mean it is full.'), { problems: [], outside }, { changes },
      ...(changes.length ? [{ problems: [], outside: again }] : []), { drawings: [] }, { drawings: [] },
    ];
    const made = async (list: unknown[]) => {
      const { stream, client } = answers(list);
      const out = await new AnthropicMonthMaker(client).make(input);
      // it isn't something for the editor to put right, or a doubt
      expect(stream.mock.calls[3][0].messages[0].content).not.toContain('algae');
      expect(out.doubts.filter((d) => d.hard)).toEqual([]);
      return [out.month.ideas[0].advice, out.month.ideas[0].added];
    };
    expect(await made(steps([]))).toEqual(['Look up when it rains.', ['Green streaks on a wall are algae.', 'Cast iron gutters were common before 1950.']]);
    // what a changed post no longer says goes, and what it now says is added
    const change = { key: 'i01:facebook', text: 'Look up at your gutters tonight.', cards: [] };
    expect(await made(steps([change], [{ key: 'i01:facebook', says: 'Rain is heaviest in January.' }]))).toEqual(
      ['Look up when it rains.', ['The green streaks on a wall are algae.', 'Cast iron gutters were common before 1950.', 'Rain is heaviest in January.']]
    );
    // two facts about one thing are two facts
    const about = ['The song was recorded in Berlin.', 'The song was recorded in 1977.', 'A song was recorded in Berlin.'].map((says) => ({ key: 'i01', says }));
    expect(withOutside(month(idea()), about).ideas[0].added).toEqual(about.slice(0, 2).map((o) => o.says));
    // and one that says more than another takes its place
    const more = { key: 'i01', says: 'The song was recorded in Berlin in 1977.' };
    for (const all of [[...about, more], [more, ...about]]) {
      expect(withOutside(month(idea()), all).ideas[0].added).toEqual([more.says]);
    }
  });

  it('never starts a call its budget can’t pay for', async () => {
    const { stream, client } = answers([plan, written('Green streaks mean it is full.')]);
    const make = (budgetUsd: number) => new AnthropicMonthMaker(client, 'claude-opus-5-6', 'claude-sonnet-5-6', budgetUsd).make(input);
    // the reason is for us, not for the owner
    await expect(make(0.1)).rejects.toMatchObject({ message: expect.stringMatching(/budget/), ownerMessage: NOT_WRITTEN });
    expect(stream).not.toHaveBeenCalled();
    await make(1);
    // $1 buys 50,000 tokens of writing, less a share kept back
    const room = stream.mock.calls.map((c) => c[0].max_tokens);
    expect(Math.max(...room.slice(0, 2))).toBeLessThan(40_000);
    expect(Math.min(...room)).toBeGreaterThanOrEqual(6_000);
  });

  it('asks again after a dropped connection when the budget allows, with the lost answer counted in full', async () => {
    vi.useFakeTimers();
    const gone = () => new Anthropic.APIConnectionError({ message: 'gone' });
    const make = async (budgetUsd: number, ...then: unknown[]) => {
      const { client } = answers([plan, written('Green streaks mean it is full.'), gone(), { problems: [] }, ...then]);
      const making = new AnthropicMonthMaker(client, 'claude-opus-5-6', 'claude-sonnet-5-6', budgetUsd).make(input);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      return making;
    };
    const out = await make(2, { changes: [] }, { drawings: [{ number: 1, svg: '<circle r="9"/>' }] }, { drawings: [] });
    vi.useRealTimers();
    expect(out.doubts).toEqual([]);
    expect(out.checkUsages.map((u) => u.outputTokens)).toEqual([40_000, 10]);
  });

  it('counts an answer that broke off as all it could have been', async () => {
    const { client } = answers([plan, written('Green streaks mean it is full.'), { problems: [] }, new Anthropic.APIConnectionError({ message: 'gone' })]);
    const billed: { usage: unknown; checking: boolean }[] = [];
    const onCall = (usage: unknown, checking: boolean) => void billed.push({ usage, checking });
    const out = await new AnthropicMonthMaker(client, 'claude-opus-5-6', 'claude-sonnet-5-6', 1).make({ ...input, onCall });
    // each told as it happened, the writer's and the Checker's apart
    expect(billed.filter((b) => !b.checking).map((b) => b.usage)).toEqual(out.usages);
    expect(billed.filter((b) => b.checking).map((b) => b.usage)).toEqual(out.checkUsages);
    expect(out.month.ideas.length).toBe(1);
    expect(out.usages[2].outputTokens).toBeGreaterThan(20_000);
    const spent = [...out.usages, ...out.checkUsages].reduce((sum, u) => sum + costUsd(u.model, u)!, 0);
    expect(spent).toBeGreaterThan(0.5);
    expect(spent).toBeLessThan(1);
  });

  it('waits for a busy service, and never lets a lost request be sent again uncounted', async () => {
    vi.useFakeTimers();
    const busy = () => new Anthropic.InternalServerError(529, {}, 'overloaded', new Headers());
    const { stream, client } = answers([busy(), plan, busy(), busy(), busy()]);
    const making = new AnthropicMonthMaker(client).make(input).catch((e) => e);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const error = await making;
    vi.useRealTimers();
    expect(error.message).toMatch(/529/);
    expect(stream).toHaveBeenCalledTimes(5);
    expect(error.usages.length).toBe(1);
    expect((stream.mock.calls as any[][]).every((c) => c[1].maxRetries === 0)).toBe(true);
  });

  it('gives up at once on an answer that was cut off, and keeps what it cost', async () => {
    const stream = vi.fn((_: any) => ({ finalMessage: async () => ({ model: 'claude-opus-5-6', stop_reason: 'max_tokens', usage, content: [] }) }));
    const error = await new AnthropicMonthMaker({ beta: { messages: { stream } } } as any).make(input).catch((e) => e);
    expect(error.message).toMatch(/too long/);
    expect(stream).toHaveBeenCalledTimes(1);
    expect(error.usages.length).toBe(1);
  });

  it('asks again when an answer can’t be read, and keeps what both cost', async () => {
    const { client } = answers(['{"voice":', '{"voice":']);
    const error = await new AnthropicMonthMaker(client).make(input).catch((e) => e);
    expect(error).toBeInstanceOf(MonthMakerError);
    expect(error.usages.length).toBe(2);
  });
});

describe('the Managed Agents version', () => {
  const session = (over: object = {}, checked: object = { problems: [] }) => {
    const deleted: string[] = [];
    const client = {
      beta: {
        messages: answers([checked]).client.beta.messages,
        files: {
          upload: vi.fn(async ({ file }: any) => ({ id: `file_${file.name}` })),
          list: vi.fn(async () => ({ data: [{ id: 'file_out', filename: 'month.json', downloadable: true, created_at: '2027-01-04T10:00:00Z' }] })),
          download: vi.fn(async () => ({ text: async () => JSON.stringify(month(idea(), idea({ id: 'i02', day: 3, posts: [post('Gutters cleared for £40 a visit.')] }))) })),
          delete: vi.fn(async (id: string) => void deleted.push(id)),
        },
        sessions: {
          create: vi.fn(async (_: any) => ({ id: 'sesn_1' })),
          retrieve: vi.fn(async () => ({
            status: 'idle',
            usage: { list_cost: { amount: '123', currency: 'USD' } },
            agent: { model: { id: 'claude-opus-5-6' } },
            // only the latest, and it never finished
            outcome_evaluations: [{ result: 'pending' }],
          })),
          delete: vi.fn(async (id: string) => void deleted.push(id)),
          events: {
            list: () => (async function* () {
              yield { type: 'span.model_request_end', model_usage: { ...usage, output_tokens: 40_000 } };
              yield { type: 'span.outcome_evaluation_end', result: 'needs_revision', usage: { ...usage, output_tokens: 10_000 } };
              yield { type: 'session.status_idle', stop_reason: { type: 'end_turn' } };
            })(),
            send: vi.fn(async () => ({})),
          },
          ...over,
        },
      },
    } as any;
    return { client, deleted };
  };
  const maker = (client: any) =>
    new ManagedMonthMaker({ agentId: 'agent_1', environmentId: 'env_1', checkScript: '//', budgetUsd: 2.5 }, client);

  it('caps what a session may spend, checks its month like any other, and deletes it', async () => {
    vi.useFakeTimers();
    const { client, deleted } = session({}, { problems: [], outside: [{ key: 'i01:facebook', says: 'Green streaks are algae.' }, { key: 'the blog', says: 'Algae is a plant.' }] });
    const known = { colour: '#6B3F2A', photos: [{ id: 'photo.0', shows: 'the van' }], pastPosts: theirs(['One of theirs'], 'facebook'), refused: [{ text: 'Not this one', why: 'too grand' }] };
    const making = maker(client).make({ ...input, ...known });
    await vi.advanceTimersByTimeAsync(15_000);
    const out = await making;
    vi.useRealTimers();
    // its check knows everything ours does
    const given = client.beta.files.upload.mock.calls.map(([{ file }]: any) => file).find((f: File) => f.name === 'rules.json');
    expect(JSON.parse(await given.text())).toEqual({ ...rules, ...known });
    const asked = client.beta.sessions.create.mock.calls[0][0];
    expect(asked.budget.max_list_cost).toEqual({ amount: '150', currency: 'USD' });
    expect(asked.resources.map((r: any) => r.mount_path)).toEqual(['/brief.md', '/rules.json', '/check.cjs']);
    // a dollar of writing and grading, and the rest is running time
    expect(out.usages.map((u) => u.outputTokens)).toEqual([40_000, 10_000]);
    expect(out.extraCostUsd).toBeCloseTo(0.23, 2);
    expect(out.checkUsages.length).toBe(1);
    expect(out.steps?.[0].note).toContain('graded: needs_revision;');
    expect(out.month.ideas.map((i) => [i.id, i.added])).toEqual([['i01', ['Green streaks are algae.']]]);
    expect(out.doubts.map((d) => d.problem)).toEqual(['We say this in a post, and it didn’t come from you: Algae is a plant.']);
    expect(out.dropped.map((p) => p.key)).toEqual(['i02:facebook']);
    expect(deleted).toEqual(['sesn_1', 'file_brief.md', 'file_rules.json', 'file_check.cjs']);
  });

  it('stops a session it can no longer follow, keeps its month and says what it may have cost', async () => {
    vi.useFakeTimers();
    let asked = 0;
    const lost = new Anthropic.APIConnectionError({ message: 'gone' });
    const { client, deleted } = session({
      retrieve: vi.fn(async () => {
        // it can't be reached for a while, is still running, then stops
        if (++asked <= 10) throw lost;
        if (asked === 11) return { status: 'running' };
        if (asked === 12) return { status: 'idle' };
        throw lost;
      }),
    });
    const making = maker(client).make(input).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const out = (await making) as MonthMakerOutput;
    vi.useRealTimers();
    expect(out.month.ideas.map((i) => i.id)).toEqual(['i01']);
    expect(client.beta.sessions.events.send).toHaveBeenCalledWith('sesn_1', { events: [{ type: 'user.interrupt' }] });
    expect(out.extraCostUsd).toBe(2.5);
    // nothing is left for the Checker, and the month says so
    expect(out.doubts.map((d) => d.problem)).toEqual([NOT_CHECKED]);
    expect(deleted[0]).toBe('sesn_1');
  });

  it('keeps its month when an answer about how it is going makes no sense', async () => {
    vi.useFakeTimers();
    let asked = 0;
    const { client } = session({
      retrieve: vi.fn(async () => {
        if (++asked <= 10) throw new SyntaxError('Unexpected end of JSON input');
        return { status: 'idle', usage: { list_cost: { amount: '123', currency: 'USD' } }, agent: { model: { id: 'claude-opus-5-6' } } };
      }),
    });
    const making = maker(client).make(input);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const out = await making;
    vi.useRealTimers();
    expect(out.month.ideas.map((i) => i.id)).toEqual(['i01']);
    expect(out.usages.length).toBe(2);
  });

  it('stops waiting for a session that has finished when it can’t be read why, and takes only the month it handed in', async () => {
    vi.useFakeTimers();
    const lost = new Anthropic.APIConnectionError({ message: 'gone' });
    const { client } = session({ events: { list: vi.fn(() => { throw lost; }), send: vi.fn() } });
    const listed = (id: string, filename: string, hour: number) => ({ id, filename, downloadable: true, created_at: `2027-01-04T${hour}:00:00Z` });
    client.beta.files.list.mockImplementation(async () => ({ data: [listed('file_old', 'previous-month.json', 11), listed('file_out', 'outputs/month.json', 10)] }));
    const making = maker(client).make(input);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const out = await making;
    vi.useRealTimers();
    expect(out.month.ideas.map((i) => i.id)).toEqual(['i01']);
    expect(client.beta.files.download.mock.calls).toEqual([['file_out']]);
  });

  it('counts the tokens of a model it has no price for once', async () => {
    vi.useFakeTimers();
    const { client } = session({
      retrieve: vi.fn(async () => ({ status: 'idle', usage: { list_cost: { amount: '123', currency: 'USD' } }, agent: { model: { id: 'claude-unheard-of' } } })),
    });
    const making = maker(client).make(input);
    await vi.advanceTimersByTimeAsync(15_000);
    const out = await making;
    vi.useRealTimers();
    // 50,000 tokens at the dearest price we know are more than the $1.23
    expect(out.extraCostUsd).toBe(0);
  });

  it('never deletes a session whose month it couldn’t read', async () => {
    vi.useFakeTimers();
    const { client, deleted } = session();
    client.beta.files.download.mockImplementation(async () => ({ text: async () => '{"ideas": [,]}' }));
    const onResult = vi.fn();
    const making = new ManagedMonthMaker({ agentId: 'agent_1', environmentId: 'env_1', checkScript: '//', budgetUsd: 2.5, onResult }, client).make(input).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(60_000);
    const error = (await making) as MonthMakerError;
    vi.useRealTimers();
    expect(error.message).toMatch(/sesn_1 is kept/);
    expect(onResult).toHaveBeenCalledWith('sesn_1', '{"ideas": [,]}');
    expect(deleted).toEqual([]);
  });

  it('asks for a session once only, and says when one may have started unseen', async () => {
    const lost = new Anthropic.APIConnectionError({ message: 'gone' });
    const { client } = session({ create: vi.fn(async () => { throw lost; }) });
    const error = await maker(client).make(input).catch((e: unknown) => e);
    expect(client.beta.sessions.create.mock.calls[0][1]).toEqual({ maxRetries: 0 });
    expect(error.message).toMatch(/Look for "Hands-off month" in the Claude Console/);
    expect(error.ownerMessage).toBe('This month couldn’t be written. Please try again.');
    expect(error.extraCostUsd).toBe(2.5);
  });

  it('never starts a session once it has been told to stop', async () => {
    const { client } = session();
    const upload = client.beta.files.upload.getMockImplementation()!;
    let managed: ManagedMonthMaker;
    client.beta.files.upload.mockImplementation(async (...args: []) => {
      if (client.beta.files.upload.mock.calls.length === 2) void managed.abandon();
      return upload(...args);
    });
    managed = maker(client);
    const error = await managed.make(input).catch((e: unknown) => e);
    expect((error as Error).message).toMatch(/Stopped before the session was made/);
    expect(client.beta.sessions.create).not.toHaveBeenCalled();
  });

  it('deletes what was still on its way there when it is told to stop, for every month it is writing', async () => {
    const { client, deleted } = session();
    const sent: (() => void)[] = [];
    client.beta.files.upload.mockImplementation(({ file }: any) => new Promise((resolve) => sent.push(() => resolve({ id: `file_${sent.length}_${file.name}` }))));
    const managed = maker(client);
    const making = [managed.make(input), managed.make(input)].map((m) => m.catch((e: Error) => e.message));
    await vi.waitFor(() => expect(sent.length).toBe(2));
    const stopping = managed.abandon();
    sent.forEach((arrive) => arrive());
    await stopping;
    expect(deleted.filter((id) => id.endsWith('brief.md')).length).toBeGreaterThanOrEqual(2);
    expect(await Promise.all(making)).toEqual(Array(2).fill('Stopped before the session was made.'));
    // and it starts on no other
    await expect(managed.make(input)).rejects.toThrow(/Stopped before the session was made/);
    expect(client.beta.files.upload).toHaveBeenCalledTimes(2);
    expect(client.beta.sessions.create).not.toHaveBeenCalled();
  });

  it('deletes a session that was only just being made when it is told to stop', async () => {
    vi.useFakeTimers();
    let made = (_: { id: string }) => {};
    const { client, deleted } = session({ create: vi.fn(() => new Promise((resolve) => (made = resolve))) });
    const managed = maker(client);
    const making = managed.make(input).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    const stopping = managed.abandon();
    made({ id: 'sesn_1' });
    await stopping;
    expect(deleted[0]).toBe('sesn_1');
    await vi.advanceTimersByTimeAsync(60_000);
    await making;
    vi.useRealTimers();
  });

  it('has no way to reach the internet, our app or other agents', () => {
    const agent = producerAgent();
    expect(agent.tools).toHaveLength(1);
    expect(agent.tools[0].default_config).toEqual({ enabled: false, permission_policy: { type: 'always_allow' } });
    expect(agent.tools[0].configs.map((c) => c.name)).toEqual(['bash', 'read', 'write', 'edit']);
    expect(agent.multiagent.subagents.type).toBe('disabled');
    expect(agent.multiagent.workflows.type).toBe('disabled');
  });
});

describe('the owner’s news', () => {
  const news: MonthFact = { id: 'news.2027-01-04.n01', field: 'news', label: 'Your news', value: 'Written by the owner on Tuesday 12 January 2027: We are closed on Thursday, the van is in for its MOT', trueFrom: '2027-01-12' };
  const thursday = idea({ id: 'i05', day: 10, title: 'Ring for a slot', platforms: ['facebook', 'instagram'], posts: [post('Ring us this morning.'), post('Ring us today.', 'instagram')] });
  const told: MonthNewsInput = { ...input, facts: [...facts, news], id: 'n01', news, month: month(thursday), earliest: { day: 8, time: 'teatime' } };
  const answer = (over: Partial<MonthIdea> = {}, more = {}) => ({
    clashes: [],
    needs: '',
    ideas: [{ ...idea(), day: 8, time: 'evening', title: 'Van day', factIds: [news.id], picture: card('No rounds on Thursday', { art: '' }), platforms: ['facebook'], posts: [{ platform: 'facebook', text: 'No rounds on Thursday. The van is in for its MOT.', factIds: [news.id] }], ...over }],
    ...more,
  });

  it('writes one post from it, checks it, and says which posts it makes wrong', async () => {
    const { stream, client } = answers([
      answer({}, { clashes: [{ key: 'i05', why: 'It asks people to ring on Thursday, when you’re closed.' }, { key: 'i09:facebook', why: 'No such post.' }] }),
      { problems: [] },
    ]);
    const out = await new AnthropicMonthMaker(client).addNews(told);
    expect(out.idea).toMatchObject({ id: 'n01', day: 8, time: 'evening', posts: [{ platform: 'facebook' }] });
    // an idea named on its own is every channel's version of it
    expect(out.clashes.map((c) => c.key)).toEqual(['i05:facebook', 'i05:instagram']);
    expect([out.needs, out.doubts, out.usages.length, out.checkUsages.length]).toEqual(['', [], 1, 1]);
    const [asked] = stream.mock.calls[0];
    expect([asked.system[0].text, asked.output_config.format.schema]).toEqual([NEWS_PROMPT, newsSchema]);
    expect(asked.messages[0].content).toMatch(/Ring us this morning\.[^]*the fact "news\.2027-01-04\.n01"[^]*day 8 \(Tuesday 12 January 2027\), "teatime"[^]*already have a post: 10\./);
    // the Checker reads the new post, not the month again
    expect(stream.mock.calls[1][0].messages[0].content).not.toContain('Ring us this morning.');
  });

  it('never plans a post for a time that has gone', async () => {
    const { client } = answers([answer({ day: 8, time: 'morning' }), { problems: [] }]);
    expect((await new AnthropicMonthMaker(client).addNews(told)).idea).toMatchObject({ day: 8, time: 'teatime' });
  });

  it('puts a post right once, then does without it', async () => {
    const bad = answer({ posts: [{ platform: 'facebook', text: 'Closed Thursday, and £20 off on Friday.', factIds: [news.id] }] });
    const { stream, client } = answers([bad, { problems: [] }, bad, { problems: [] }]);
    const out = await new AnthropicMonthMaker(client).addNews(told);
    expect(stream.mock.calls[2][0].messages[0].content).toMatch(/<your_post>[^]*£20 off[^]*<problems_found>\n- n01:facebook/);
    expect([out.idea, out.doubts]).toEqual([null, []]);
  });

  it('asks for the whole price when a note leaves VAT off, and shows what it added wherever the check put it', async () => {
    const priced = { ...news, value: 'Written by the owner on Tuesday 12 January 2027: Gutter cleans are £60 + VAT this week' };
    const told60 = { ...told, news: priced, facts: [...facts, priced] };
    const bad = answer({ posts: [{ platform: 'facebook', text: 'Gutter cleans are £60 this week.', factIds: [news.id] }] });
    const { client } = answers([bad, { problems: [] }, { clashes: [], ideas: [], needs: 'What does that come to with VAT in?' }]);
    expect(await new AnthropicMonthMaker(client).addNews(told60)).toMatchObject({ idea: null, needs: 'What does that come to with VAT in?' });
    const fine = answers([answer(), { problems: [], outside: [{ key: 'the post', says: 'An MOT is a yearly test.' }] }]);
    expect((await new AnthropicMonthMaker(fine.client).addNews(told)).idea?.added).toEqual(['An MOT is a yearly test.']);
  });

  it('asks for what is missing when there is no post in it', async () => {
    const { stream, client } = answers([{ clashes: [], ideas: [], needs: 'What’s the last day of the offer?' }]);
    expect(await new AnthropicMonthMaker(client).addNews(told)).toMatchObject({ idea: null, needs: 'What’s the last day of the offer?', clashes: [] });
    expect(stream).toHaveBeenCalledOnce();
  });

  it('says the last day the note holds, only when that is a real one and not before the note', async () => {
    const until = async (...said: unknown[]) => {
      const { client } = answers(said.map((day) => ({ clashes: [], ideas: [], needs: '', until: day })));
      return (await new AnthropicMonthMaker(client).addNews(told)).trueUntil;
    };
    // the note is from the 12th
    expect([await until('2027-01-15'), await until('2027-01-12')]).toEqual(['2027-01-15', '2027-01-12']);
    for (const day of ['', undefined, '2027-01-11', '2027-02-30', 'this Friday', '15/01/2027', '2099-01-01', 7]) expect(await until(day), String(day)).toBe('');
    // also with its post, and when it only says so once that was sent back
    const bad = answer({ posts: [{ platform: 'facebook', text: 'Closed Thursday, and £20 off on Friday.', factIds: [news.id] }] }, { until: '' });
    const { client } = answers([bad, { problems: [] }, answer({}, { until: '2027-01-14' }), { problems: [] }]);
    expect(await new AnthropicMonthMaker(client).addNews(told)).toMatchObject({ idea: { id: 'n01' }, trueUntil: '2027-01-14' });
    expect((await new DemoMonthMaker().addNews(told)).trueUntil).toBe('');
  });

  it('never lets its own post go out after the last day the note holds', async () => {
    const late = answer({ day: 11 }, { until: '2027-01-14' });
    const back = answers([late, { problems: [] }, answer({}, { until: '2027-01-14' }), { problems: [] }]);
    expect(await new AnthropicMonthMaker(back.client).addNews(told)).toMatchObject({ idea: { id: 'n01', day: 8 }, trueUntil: '2027-01-14' });
    const { stream } = back;
    expect(JSON.stringify(stream.mock.calls[2])).toContain('n01:facebook: goes out after 2027-01-14, the last day the note holds');
    // the check is told the day too
    expect(JSON.stringify(stream.mock.calls[1])).toContain('last-true-on=');
    // and one that is still too late the second time is left out
    const { client } = answers([late, { problems: [] }, late, { problems: [] }]);
    expect(await new AnthropicMonthMaker(client).addNews(told)).toMatchObject({ idea: null, trueUntil: '2027-01-14' });
    // so is a caption that doesn't list the note, though its picture does
    const unlisted = answer({ day: 11, posts: [{ platform: 'facebook', text: 'The van is in for its MOT.', factIds: [] }] }, { until: '2027-01-14' });
    const quiet = answers([unlisted, { problems: [] }, unlisted, { problems: [] }]);
    expect(await new AnthropicMonthMaker(quiet.client).addNews(told)).toMatchObject({ idea: null });
    // without a last day it stays where it was put
    const open = answers([answer({ day: 11 }), { problems: [] }]);
    expect((await new AnthropicMonthMaker(open.client).addNews(told)).idea?.day).toBe(11);
  });

  it('never keeps half an emoji where it cuts what the model said', async () => {
    const { client } = answers([{ clashes: [{ key: 'i05', why: `${'a'.repeat(299)}🍞` }], ideas: [], needs: `${'b'.repeat(399)}🍞` }]);
    const out = await new AnthropicMonthMaker(client).addNews(told);
    expect([out.needs, out.clashes[0].why]).toEqual(['b'.repeat(399), 'a'.repeat(299)]);
  });

  it('says when a note was for us alone, and then has no post, even when one came with it', async () => {
    const { client } = answers([{ clashes: [], ideas: [], needs: '', forUs: true }, answer({}, { forUs: true }), { problems: [] }]);
    expect(await new AnthropicMonthMaker(client).addNews(told)).toMatchObject({ idea: null, needs: '', forUs: true });
    expect(await new AnthropicMonthMaker(client).addNews(told)).toMatchObject({ idea: null, needs: '', doubts: [], forUs: true });
    // also when it only says so once its post was sent back
    const bad = answer({ posts: [{ platform: 'facebook', text: 'Closed Thursday, and £20 off on Friday.', factIds: [news.id] }] });
    const back = answers([bad, { problems: [] }, { clashes: [], ideas: [], needs: '', forUs: true }]);
    expect(await new AnthropicMonthMaker(back.client).addNews(told)).toMatchObject({ idea: null, forUs: true });
  });

  it('reads each post at the hour it goes out, and the next month’s too', async () => {
    const { stream, client } = answers([{ clashes: [{ key: '2027-02-01.i01:facebook', why: 'Closed.' }], ideas: [], needs: '' }]);
    const moved = { ...thursday, posts: thursday.posts.map((p, i) => (i ? p : { ...p, goesOut: 'Friday 15 January 2027, 18:30' })) };
    const nextMonth = idea({ id: '2027-02-01.i01', day: 30, platforms: ['facebook'], posts: [post('Ring us in February.')] });
    const out = await new AnthropicMonthMaker(client).addNews({ ...told, month: month(moved, nextMonth) });
    const [{ messages: [{ content }] }] = stream.mock.calls[0];
    expect(content).toContain('<piece key="i05:facebook" goes-out="Friday 15 January 2027, 18:30">');
    // only this month's days are taken: the post is for this month
    expect(content).toMatch(/already have a post: 10\. The posts after that are the next month’s/);
    expect(out.clashes.map((c) => c.key)).toEqual(['2027-02-01.i01:facebook']);
  });

  it('puts what the check says of the month as a whole on the post', async () => {
    const unsure = { problems: [{ key: 'month', words: 'Thursday', kind: 'wrong-time', why: 'Is it this Thursday?' }] };
    const { stream, client } = answers([answer(), unsure, answer(), unsure]);
    const out = await new AnthropicMonthMaker(client).addNews(told);
    expect(stream.mock.calls[2][0].messages[0].content).toMatch(/<problems_found>\n- n01: [^\n]*Is it this Thursday\?/);
    expect(out.doubts).toEqual([expect.objectContaining({ key: 'n01' })]);
  });

  it('shows the owner what the post says that they didn’t', async () => {
    const { client } = answers([answer({ advice: '' }), { problems: [], outside: [{ key: 'n01:facebook', says: 'An MOT takes about an hour.' }] }]);
    const out = await new AnthropicMonthMaker(client).addNews(told);
    expect([out.idea?.added, out.doubts]).toEqual([['An MOT takes about an hour.'], []]);
  });

  it('keeps a post nobody could check, and says so', async () => {
    const { client } = answers([answer(), new Error('the Checker is down')]);
    const out = await new AnthropicMonthMaker(client).addNews(told);
    expect(out.idea?.id).toBe('n01');
    const unchecked = { key: 'n01', problem: NOT_CHECKED_NEWS, hard: false };
    expect(out.doubts).toEqual([unchecked]);

    // put right, and the check fails then: what it found before still counts
    const found = { problems: [{ key: 'n01', words: 'Thursday', kind: 'wrong-time', why: 'Is it this Thursday?' }], outside: [{ key: 'n01', says: 'An MOT is a yearly test.' }] };
    const again = await new AnthropicMonthMaker(answers([answer(), found, answer(), new Error('the Checker is down')]).client).addNews(told);
    expect(again.doubts).toEqual([expect.objectContaining({ problem: expect.stringContaining('Is it this Thursday?') }), unchecked]);
    expect(again.idea?.added).toEqual(['An MOT is a yearly test.']);
    const bad = answer({ posts: [{ platform: 'facebook', text: 'Closed Thursday, and £20 off on Friday.', factIds: [news.id] }] });
    const never = await new AnthropicMonthMaker(answers([bad, new Error('down'), answer(), new Error('down')]).client).addNews(told);
    expect(never.doubts).toEqual([unchecked]);
  });

  it('is the owner’s own words in the demo, and finds the posts on a day they are closed', async () => {
    const out = await new DemoMonthMaker().addNews(told);
    expect(out.idea).toMatchObject({ id: 'n01', day: 8, format: 'picture', picture: { words: 'We are closed on Thursday, the van is in for its MOT' } });
    expect(out.idea?.posts.map((p) => p.text)).toEqual(Array(2).fill('We are closed on Thursday, the van is in for its MOT'));
    expect(out.clashes.map((c) => c.key)).toEqual(['i05:facebook', 'i05:instagram']);
    // a closure with a date is about that day, not the next such weekday
    const closed = (said: string) => new DemoMonthMaker().addNews({ ...told, news: { ...news, value: `Written by the owner on Tuesday 12 January 2027: ${said}` } });
    expect((await closed('We are closed on Thursday 21 January')).clashes).toEqual([]);
    expect((await closed('we are closed on thursday 21 january')).clashes).toEqual([]);
    expect((await closed('We are closed on 14th January')).clashes).toEqual([
      { key: 'i05:facebook', why: 'It goes out on Thursday, when you’re closed.' },
      { key: 'i05:instagram', why: 'It goes out on Thursday, when you’re closed.' },
    ]);
    expect((await closed('We are closed on Thursday 4 March 2027')).clashes).toEqual([]);
    // another year's closure leaves this year's posts alone
    expect((await closed('We are closed on 14 January 2028')).clashes).toEqual([]);
    expect((await closed('We are closed on 14 January 2027')).clashes).toHaveLength(2);
    expect((await closed('Closed on Thursday, back on 15 January')).clashes.map((c) => c.key)).toEqual(['i05:facebook', 'i05:instagram']);
    const small = await new DemoMonthMaker().addNews({ ...told, news: { ...news, value: news.value.toLowerCase() } });
    expect(small.clashes).toEqual(out.clashes);
  });
});

it('tells every writer the same rules on truth', () => {
  const rule = 'a made-up detail is the worst mistake you can make';
  for (const prompt of [PLAN_PROMPT, WRITE_PROMPT, EDIT_PROMPT, NEWS_PROMPT, PRODUCER_PROMPT]) expect(prompt).toContain(rule);
  for (const prompt of [CHECK_PROMPT, PRODUCER_PROMPT, PRODUCER_RUBRIC]) expect(prompt).not.toMatch(/undefined|\[object/);
  // a channel can only be left out on purpose if there is somewhere to say so
  expect(PRODUCER_PROMPT).toMatch(/"platforms": \[/);
});
