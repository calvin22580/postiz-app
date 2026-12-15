// OURS (2026-12-15): fictional first-week profiles, through the real
// platform and grounding checks. No accounts, providers or stored drafts.
import { describe, expect, it } from 'vitest';
import { CheckedCaption, groundCaptions } from './caption.grounding';
import { CAPTION_PLATFORMS, CaptionFact, POSTING_DAYS } from './caption.plan';
import { DemoCaptionWriter } from './writers/demo.caption.writer';
import { momentsForWeek, momentToFact } from '../seasonal/seasonal.service';

const writer = new DemoCaptionWriter();
const fact = (field: CaptionFact['field'], value: string, index = 0): CaptionFact =>
  ({ id: `${field}.${index}`, field, value });
const roof = [fact('businessName', 'Example Roofing'), fact('services', 'Clay tile replacement')];
const dates = (week: string) => momentsForWeek('england', week).filter((m) => m.usedInPosts).map(momentToFact);
const ids = (post: CheckedCaption) => post.facts.map((f) => f.id);
const write = async (facts: CaptionFact[]) => {
  const { raw, usages } = await writer.write({ facts, tone: 'warm', days: [...POSTING_DAYS] });
  expect(usages).toEqual([]);
  return groundCaptions(raw, facts, POSTING_DAYS.length);
};
const week = async (facts: CaptionFact[]) => {
  const { captions, reasons } = await write(facts);
  expect(reasons).toEqual([]);
  return captions;
};
const rewrite = async (facts: CaptionFact[], post: CheckedCaption, attempt = 0) => {
  const { raw, usages } = await writer.rewrite({
    facts, tone: 'warm', day: POSTING_DAYS[post.day], platform: post.platform,
    theme: post.theme, current: post.text, attempt,
  });
  expect(usages).toEqual([]);
  const { captions, reasons } = groundCaptions(raw, facts, 1);
  expect(reasons).toEqual([]);
  expect(captions).toHaveLength(1);
  expect(captions[0]).toMatchObject({ theme: post.theme, platform: post.platform, facts: post.facts });
  expect(captions[0].text).not.toBe(post.text);
  return captions[0];
};

// The detail filter catches invented numbers and offers. These unsupported
// implications can still pass it, including the old "always happy" line.
const ungrounded = /\b(happy|glad|love|proud|thanks|always|any time|welcome|customers|clients|team|businesses|homeowners|open|closed|available|availability|discount|sale|book|today|hurry|guarantee|expert|trusted|reviews?|results?|advice for|eligible|diagnosis|symptoms|personal details|comments?)\b|[£%\d]/i;

describe('demo copy for a first week', () => {
  it('starts with the service and a practical question, without padding the week', async () => {
    const posts = await week(roof);
    expect(posts).toHaveLength(CAPTION_PLATFORMS.length);
    for (const post of posts) {
      expect(post.day).toBe(0);
      expect(post.theme).toBe('Spotlight: Clay tile replacement');
      expect(ids(post)).toEqual(['businessName.0', 'services.0']);
      expect(post.text).toMatch(/^Clay tile replacement[\s\S]*\?/);
      expect(post.text).toContain('Example Roofing');
      expect(post.text).not.toMatch(/christmas|quick hello|spotlight/i);
    }
    const [facebook, instagram, linkedin] = posts;
    expect(facebook.text).toBe('Clay tile replacement – what’s included? Tell Example Roofing what you need.');
    expect(instagram.text).toBe('Clay tile replacement\n\nWhat would you like to ask Example Roofing?\n\n#ExampleRoofing');
    expect(linkedin.text).toBe('Clay tile replacement\n\nWhat would you like to check with Example Roofing before you decide?');
    expect(linkedin.text.length).toBeGreaterThan(facebook.text.length);
    expect(new Set([facebook.text, instagram.text, linkedin.text]).size).toBe(3);
  });

  it.each(['2026-12-21', '2026-12-28', '2026-11-23'])(
    'keeps only the nearest supplied occasion conditional, including substitute days, week of %s',
    async (start) => {
      const calendar = dates(start);
      const facts = [...roof, ...calendar];
      const posts = await week(facts);
      expect(posts).toHaveLength(2 * CAPTION_PLATFORMS.length);
      for (const post of posts) {
        if (post.day === 1) {
          expect(ids(post)).toEqual(['businessName.0', 'services.0']);
          expect(post.text).not.toContain(calendar[0].label);
          continue;
        }
        expect(ids(post)).toEqual(['businessName.0', 'services.0', calendar[0].id]);
        for (const { text } of [post, await rewrite(facts, post)]) {
          expect(text).toMatch(/^Clay tile replacement/);
          expect(text).toContain(calendar[0].label);
          expect(text).toMatch(/if |planning around/i);
          expect(text).toMatch(/notice|how long|how much time|when to get started/i);
          expect(text).not.toMatch(ungrounded);
        }
      }
    }
  );

  it('keeps the richer introduction once and rewrites the older LinkedIn draft', async () => {
    const intro = fact('whatTheyDo', 'Example Roofing replaces clay tiles.');
    const facts = [...roof, intro, ...dates('2026-12-21')];
    const posts = await week(facts);
    expect(posts).toHaveLength(3 * CAPTION_PLATFORMS.length);
    const older = 'A quick introduction to Example Roofing. Example Roofing replaces clay tiles. We are always happy to talk to new customers.';
    const saved = posts.find((p) => p.theme === 'Introducing the business' && p.platform === 'linkedin')!;
    expect(saved.text).toBe(intro.value);
    for (const post of [...posts, await rewrite(facts, { ...saved, text: older })]) {
      expect(post.text).not.toMatch(ungrounded);
      expect(post.text.match(/Example Roofing/g)).toHaveLength(1);
      if (post.day !== 2) expect(post.text).toContain(intro.value);
    }
  });

  it('keeps phone-only instructions and never invents another way to get in touch', async () => {
    const restriction = 'Phone only. We don’t read messages.';
    for (const extra of [
      [fact('services', `Zip repairs. ${restriction}`), fact('serviceArea', 'Norwich')],
      [fact('services', 'Zip repairs'), fact('whatTheyDo', restriction), fact('location', 'Norwich')],
    ]) {
      const facts = [fact('businessName', 'Example Stitch'), ...extra,
        fact('highlights', 'We match the original colour.'), ...dates('2026-12-21')];
      const posts = await week(facts);
      expect(posts).toHaveLength((extra.length + 2) * CAPTION_PLATFORMS.length);
      for (const post of posts) {
        const second = await rewrite(facts, post);
        const versions = [post, second];
        if (post.theme.startsWith('Spotlight:') || post.theme === 'Introducing the business') {
          versions.push(await rewrite(facts, second, 1));
          expect(new Set(versions.map((v) => v.text)).size).toBe(3);
        }
        for (const { text } of versions) {
          if (post.facts.some((f) => f.value.includes(restriction))) expect(text).toContain(restriction);
          expect(text.replace(restriction, '')).not.toMatch(/\b(messages?|dm|send|reply|comments?|call|phone|e-?mail|text|visit|link)\b|@|https?:/i);
        }
      }
    }
  });

  it('keeps a supplied answer ahead of repeated service questions, including holiday weeks', async () => {
    const answer = fact('highlights', 'Can I bring just the wheel? Yes, for a puncture we only need the wheel.');
    const services = ['Puncture repairs', 'Brake adjustments', 'Wheel truing', 'Gear servicing']
      .map((value, index) => fact('services', value, index));
    for (const count of [3, 4]) {
      for (const calendar of [[], dates('2026-12-21')]) {
        const facts = [fact('businessName', 'Example Cycles'), ...services.slice(0, count),
          answer, fact('location', 'Norwich'), ...calendar];
        const posts = await week(facts);
        const day = calendar.length ? 1 : 0;
        if (calendar.length) expect(ids(posts[0])).toContain(calendar[0].id);
        const detail = posts.filter((p) => p.day === day);
        expect(detail).toHaveLength(CAPTION_PLATFORMS.length);
        for (const post of detail) {
          expect(ids(post)).toEqual(['businessName.0', 'highlights.0']);
          expect(post.text).toContain(answer.value);
          expect(post.text.match(/\?/g)).toHaveLength(1);
          expect((await rewrite(facts, post)).text).toContain(answer.value);
        }
        expect(posts.find((p) => p.day === day + 1)?.facts[1]).toEqual(services[0]);
        expect(posts.at(-1)?.theme).toBe('Where to find us');
      }
    }
  });

  it('uses the next service when a highlight repeats the introduction and keeps the old rewrite', async () => {
    const detail = 'We send a floor plan before each viewing.';
    const name = fact('businessName', 'Example Homes');
    const highlight = fact('highlights', detail);
    const facts = [name, fact('whatTheyDo', detail), highlight,
      fact('services', 'Property viewings'), fact('services', 'Lettings', 1)];
    const posts = await week(facts);
    for (const { key } of CAPTION_PLATFORMS) {
      const rows = posts.filter((post) => post.platform === key);
      expect(rows.map((post) => post.theme)).toEqual([
        'Introducing the business', 'Spotlight: Property viewings', 'Spotlight: Lettings',
      ]);
      expect(new Set(rows.map((post) => post.text)).size).toBe(3);
    }
    const old = (await week([name, highlight]))[0];
    expect((await rewrite(facts, old)).text).toContain(detail);
  });

  it('respects preferences and the last contact slot even with a short highlight', async () => {
    const facts = [
      fact('businessName', 'ABC'), fact('highlights', 'By hand'),
      ...['One', 'Two', 'Three', 'Four'].map((s, i) => fact('services', s, i)),
      fact('openingHours', 'Tuesday to Saturday'),
    ];
    const posts = await week(facts);
    expect(posts[0].text).toContain('By hand');
    const { raw } = await writer.write({
      facts, days: [...POSTING_DAYS], tone: 'warm',
      preferences: {
        favour: [{ key: 'service', label: 'Service', hint: 'Services' }],
        avoid: [{ key: 'stand-out', label: 'Highlight', hint: 'Highlights' }],
      },
    });
    const { captions, reasons } = groundCaptions(raw, facts, POSTING_DAYS.length);
    expect(reasons).toEqual([]);
    expect(captions.filter((p) => p.theme.startsWith('Spotlight:'))).toHaveLength(4 * CAPTION_PLATFORMS.length);
    expect(captions.at(-1)?.theme).toBe('How to get in touch');
  });

  it('tidies a heading on screen only and labels hours without inviting contact', async () => {
    const service = fact('services', 'Cut & finish:');
    const facts = [fact('businessName', 'Example Hair'), service, fact('openingHours', 'Tuesday to Saturday'),
      ...dates('2026-12-21')];
    const posts = await week(facts);
    expect(posts).toHaveLength(3 * CAPTION_PLATFORMS.length);
    for (const post of posts) {
      for (const { text, theme, facts: refs } of [post, await rewrite(facts, post)]) {
        if (post.day === 2) {
          expect(text).toContain('Opening hours: Tuesday to Saturday');
          expect(text).not.toMatch(/touch|reach|contact|phone|email|message/i);
        } else {
          expect(refs[1].value).toBe('Cut & finish:');
          if (post.day === 1) expect(theme).toBe('Spotlight: Cut & finish:');
          expect(text).toMatch(/^Cut & finish( – |\n\n)/);
        }
      }
    }
  });

  it('keeps a question about a service conditional, even with a UK date or a rewrite', async () => {
    const question = 'Free delivery to Norwich?';
    const facts = [fact('businessName', 'Example Cycles'), fact('services', question), ...dates('2026-12-21')];
    const posts = await week(facts);
    expect(posts.some((post) => post.theme.startsWith('Coming up: '))).toBe(true);
    expect(posts.some((post) => post.theme.startsWith('Spotlight: '))).toBe(true);
    for (const post of posts) {
      for (const { text } of [post, await rewrite(facts, post)]) {
        expect(text.startsWith(question + '\n\n')).toBe(true);
      }
    }
  });

  it.each(['location', 'serviceArea'] as const)('keeps an uncertain %s as a question on every platform', async (field) => {
    const facts = [...roof, fact(field, 'Norwich?')];
    const posts = (await week(facts)).filter((post) => post.day === 1);
    expect(posts).toHaveLength(CAPTION_PLATFORMS.length);
    for (const post of posts) {
      for (const { text } of [post, await rewrite(facts, post)]) {
        expect(text).toContain('Norwich?');
        expect(text).not.toMatch(/based in|serves/i);
      }
    }
  });

  it('varies the question for each service and retains punctuation in the saved key', async () => {
    const facts = [
      fact('businessName', 'Example Cycles'),
      fact('services', 'Puncture repairs.'),
      fact('services', 'Brake adjustments', 1),
      fact('services', 'Wheel truing', 2),
    ];
    const posts = (await week(facts)).filter((p) => p.platform === 'facebook');
    expect(posts).toHaveLength(3);
    expect(posts[0].text).toContain('Puncture repairs – what’s included?');
    expect(posts[1].text).toContain('Brake adjustments – where do you start?');
    expect(posts[2].text).toContain('Wheel truing – how long should you allow?');
    for (const post of posts) {
      expect(post.theme).toBe(`Spotlight: ${facts[post.day + 1].value}`);
      expect(ids(post)).toEqual(['businessName.0', `services.${post.day}`]);
      expect((await rewrite(facts, post)).text).not.toMatch(/\.\.|\. –/);
    }
  });

  it.each([
    ['Example Dental', 'Dental check-ups'],
    ['Example Law', 'Will writing'],
    ['Example Finance', 'Mortgage advice'],
  ])('keeps %s enquiries general, including every rewrite voice', async (name, service) => {
    const facts = [fact('businessName', name), fact('services', service)];
    for (const original of await week(facts)) {
      const second = await rewrite(facts, original);
      const third = await rewrite(facts, second, 1);
      expect(new Set([original.text, second.text, third.text]).size).toBe(3);
      for (const { text } of [original, second, third]) {
        expect(text).toContain(service);
        expect(text).toContain(name);
        expect(text.match(/\?/g)).toHaveLength(1);
        expect(text).not.toMatch(ungrounded);
      }
    }
  });

  it('recognises the original service in an older caption with a complete 120-character theme', async () => {
    const service = 'Repairing and repainting timber sash windows with matching timber and traditional hand glazing in older homes';
    const theme = 'Spotlight: ' + service;
    expect(theme).toHaveLength(120);
    const facts = [roof[0], fact('services', service)];
    const input = {
      facts, theme, savedService: service, platform: 'facebook' as const,
      tone: 'warm', day: 'Monday', attempt: 0,
      current: `In the spotlight this week at Example Roofing: ${service}. Get in touch to find out more.`,
    };
    const { raw } = await writer.rewrite(input);
    expect(groundCaptions(raw, facts, 1).captions[0].facts).toEqual(facts);
    await expect(writer.rewrite({ ...input, current: 'An unrelated edit.' })).rejects.toThrow('no other version');
    await expect(writer.rewrite({ ...input, facts: [roof[0], fact('services', service + '.')] }))
      .rejects.toThrow('no other version');
  });

  it('keeps long qualifications intact, respects shorter platforms and rewrites saved themes safely', async () => {
    const prefix = 'We replace clay tiles on pitched roofs. '.repeat(9);
    const facts = [
      roof[0], fact('services', prefix + 'Excludes garages.'),
      fact('services', prefix + 'Excludes extensions.', 1),
    ];
    const { captions, reasons } = await write(facts);
    expect(reasons).toEqual([
      'day 0 x: length', 'day 0 bluesky: length', 'day 1 x: length', 'day 1 bluesky: length',
    ]);
    const posts = captions.filter((p) => p.platform === 'linkedin');
    expect(posts).toHaveLength(2);
    expect(posts[0].theme).toHaveLength(120);
    expect(posts[0].theme).toBe(posts[1].theme);
    for (const post of posts) {
      expect(post.text).toContain(facts[post.day + 1].value);
      expect((await rewrite(facts, post)).text).toContain(facts[post.day + 1].value);
    }
    await expect(rewrite(facts, { ...posts[1], text: 'An edit without the original service.' }))
      .rejects.toThrow('Demo mode has no other version');
    // Removing the original leaves only a different service with the same prefix.
    await expect(rewrite([roof[0], fact('services', facts[2].value)], posts[0]))
      .rejects.toThrow('Demo mode has no other version');
  });
});
