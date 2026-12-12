// OURS: where a business is based and the area it serves are different facts,
// and neither one says customers can call in. The demo writer's posts keep to
// what the profile says in every voice, on every platform and in every
// rewrite. Found in a first-week rehearsal: a business with only an area
// served got "Pop in", and its rewrites suggested premises close by.
import { describe, expect, it } from 'vitest';
import {
  CAPTION_PLATFORMS,
  CaptionFact,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { groundCaptions } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
import { DemoCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/demo.caption.writer';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const fact = (field: CaptionFact['field'], value: string): CaptionFact => ({ id: `${field}.0`, field, value });

const NAME = fact('businessName', 'Example Tile Repairs');
const SERVICE = fact('services', 'Cracked tile replacement');
// the rehearsal: a name, one service and the area served, nothing else
const SERVES_ONLY = [NAME, SERVICE, fact('serviceArea', 'Norwich')];
const BASED_ONLY = [NAME, SERVICE, fact('location', 'Norwich')];
const BOTH = [NAME, SERVICE, fact('location', 'Wymondham'), fact('serviceArea', 'Norwich')];

// Wording that invites people in, puts the business near them, gives it
// premises or hours, or stretches the area beyond what the profile says.
const IMPLIED =
  /\b(pop(ping)? (in|by|round|over)|drop (in|by)|call in|come (and|in|to|by|round|over|along|see)|visit\w*|see you|love to see|say hello to|find us|you will find|looking for us|nearby|near (you|by)|close (by|to)|round the corner|on your doorstep|local\w*|neighbourhood|showroom|shop|premises|store|workshop|office|studio|open|doors|walk[- ]?ins?|every day|daily|surrounding|wider|across|throughout|beyond|all over|in the area)\b/i;
// a base is not an area served
const SERVES_WORDING = /\b(serv(e|es|ing)|cover(s|ing)?|customers in|work(s|ing)? (in|with customers))\b/i;
// an area served is not a base
const BASED_WORDING = /\b(based|located|headquartered|home)\b/i;

const writer = new DemoCaptionWriter();
const week = async (facts: CaptionFact[]) => {
  const { raw } = await writer.write({ facts, tone: 'warm', days: DAYS });
  return groundCaptions(raw, facts, DAYS.length);
};
const factIds = (c: { facts: CaptionFact[] }) => c.facts.map((f) => f.id);
const about = (field: string) => (c: { facts: CaptionFact[] }) => c.facts.some((f) => f.field === field);

// nothing the profile doesn't say: no invitations or premises, and no
// numbers, emails or links, since these profiles have none
const expectNoClaims = (text: string) => {
  expect(text).not.toMatch(IMPLIED);
  expect(text).not.toMatch(/\d|@|www\.|https?:/);
};

describe('demo posts about the area served', () => {
  it('writes the first week from the area served alone, on every platform, inviting no one in', async () => {
    const { captions, reasons } = await week(SERVES_ONLY);
    expect(reasons).toEqual([]);
    for (const p of CAPTION_PLATFORMS) {
      expect(captions.filter((c) => c.platform === p.key)).toHaveLength(2);
    }
    captions.forEach((c) => expectNoClaims(c.text));

    const area = captions.filter(about('serviceArea'));
    expect(area).toHaveLength(CAPTION_PLATFORMS.length);
    for (const c of area) {
      expect(c.theme).toBe('The area we serve');
      expect(factIds(c)).toEqual(['businessName.0', 'serviceArea.0']);
      expect(c.text).toContain('Norwich');
      expect(c.text).not.toMatch(BASED_WORDING);
    }
    expect(area.find((c) => c.platform === 'facebook')!.text).toBe(
      'Example Tile Repairs serves customers in Norwich. Send us a message to find out more.'
    );
  });

  it('says where the business is based without saying it serves that area or that people can call in', async () => {
    const { captions, reasons } = await week(BASED_ONLY);
    expect(reasons).toEqual([]);
    captions.forEach((c) => expectNoClaims(c.text));

    const base = captions.filter(about('location'));
    expect(base).toHaveLength(CAPTION_PLATFORMS.length);
    for (const c of base) {
      expect(c.theme).toBe('Where to find us');
      expect(factIds(c)).toEqual(['businessName.0', 'location.0']);
      expect(c.text).toMatch(/based in Norwich/);
      expect(c.text).not.toMatch(SERVES_WORDING);
    }
  });

  it('keeps the two apart when the profile has both, writing about the base as before', async () => {
    const { captions, reasons } = await week(BOTH);
    expect(reasons).toEqual([]);
    captions.forEach((c) => expectNoClaims(c.text));
    expect(captions.filter(about('serviceArea'))).toEqual([]);

    const base = captions.filter(about('location'));
    expect(base).toHaveLength(CAPTION_PLATFORMS.length);
    for (const c of base) {
      expect(factIds(c)).toEqual(['businessName.0', 'location.0']);
      expect(c.text).toContain('Wymondham');
      expect(c.text).not.toContain('Norwich');
      expect(c.text).not.toMatch(SERVES_WORDING);
    }
  });

  it('rewrites every post, on every platform, with the same facts and no new claims', async () => {
    for (const facts of [SERVES_ONLY, BASED_ONLY, BOTH]) {
      for (const original of (await week(facts)).captions) {
        let current = original.text;
        const seen = new Set([current]);
        for (let attempt = 0; attempt < 3; attempt++) {
          const out = await writer.rewrite({
            facts,
            tone: 'warm',
            day: 'Monday',
            platform: original.platform,
            theme: original.theme,
            current,
            attempt,
          });
          const { captions, reasons } = groundCaptions(out.raw, facts, 1);
          expect(reasons).toEqual([]);
          const [fresh] = captions;
          expect(fresh.platform).toBe(original.platform);
          expect(fresh.theme).toBe(original.theme);
          expect(factIds(fresh)).toEqual(factIds(original));
          expect(fresh.text).not.toBe(current);
          expectNoClaims(fresh.text);
          if (about('serviceArea')(fresh)) expect(fresh.text).not.toMatch(BASED_WORDING);
          if (about('location')(fresh)) expect(fresh.text).not.toMatch(SERVES_WORDING);
          seen.add(fresh.text);
          current = fresh.text;
        }
        expect(seen.size).toBeGreaterThan(1);
      }
    }
  });

  it('keeps a saved service area after a base is added, and refuses to guess an area after it is removed', async () => {
    const { captions } = await week(SERVES_ONLY);
    const saved = captions.filter(about('serviceArea'));
    expect(saved).toHaveLength(CAPTION_PLATFORMS.length);
    for (const post of saved) {
      const input = {
        tone: 'warm',
        day: 'Monday',
        platform: post.platform,
        theme: post.theme,
        current: post.text,
        attempt: 0,
      };
      const out = await writer.rewrite({ ...input, facts: BOTH });
      const { captions: [fresh], reasons } = groundCaptions(out.raw, BOTH, 1);
      expect(reasons).toEqual([]);
      expect(factIds(fresh)).toEqual(factIds(post));
      expect(fresh.theme).toBe(post.theme);
      expect(fresh.text).not.toBe(post.text);
      expect(fresh.text).toContain('Norwich');
      expect(fresh.text).not.toContain('Wymondham');
      expect(fresh.text).not.toMatch(BASED_WORDING);
      expectNoClaims(fresh.text);
      await expect(writer.rewrite({ ...input, facts: BASED_ONLY })).rejects.toThrow(
        'Demo mode has no other version'
      );
    }
  });

  it('uses a single full stop after a place supplied with punctuation', async () => {
    const { captions } = await week([NAME, SERVICE, fact('location', 'Norwich .')]);
    const base = captions.filter(about('location'));
    expect(base).toHaveLength(CAPTION_PLATFORMS.length);
    for (const post of base) {
      expect(post.text).toMatch(/Norwich\.(?!\.)/);
    }
  });

  it('still rewrites a post saved under the old name, in the new wording', async () => {
    for (const p of CAPTION_PLATFORMS) {
      const out = await writer.rewrite({
        facts: SERVES_ONLY,
        tone: 'warm',
        day: 'Monday',
        platform: p.key,
        theme: 'Where to find us',
        current: 'Example Tile Repairs is here for you in Norwich. Pop in or get in touch.',
        attempt: 0,
      });
      const { captions, reasons } = groundCaptions(out.raw, SERVES_ONLY, 1);
      expect(reasons).toEqual([]);
      const [fresh] = captions;
      // the post keeps the name it was saved under
      expect(fresh.theme).toBe('Where to find us');
      expect(factIds(fresh)).toEqual(['businessName.0', 'serviceArea.0']);
      expect(fresh.text).toContain('Norwich');
      expect(fresh.text).not.toMatch(BASED_WORDING);
      expectNoClaims(fresh.text);
    }
  });

  it('writes and rewrites the same way every time', async () => {
    for (const facts of [SERVES_ONLY, BASED_ONLY, BOTH]) {
      expect(await writer.write({ facts, tone: 'warm', days: DAYS })).toEqual(
        await new DemoCaptionWriter().write({ facts, tone: 'warm', days: DAYS })
      );
    }
    const input = {
      facts: SERVES_ONLY,
      tone: 'warm',
      day: 'Monday',
      platform: 'linkedin' as const,
      theme: 'The area we serve',
      current: 'x',
      attempt: 1,
    };
    expect(await writer.rewrite(input)).toEqual(await new DemoCaptionWriter().rewrite(input));
  });
});
