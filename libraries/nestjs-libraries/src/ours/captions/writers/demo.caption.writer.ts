// OURS: a deterministic stand-in for the AI, used when no ANTHROPIC_API_KEY is
// set (local development, tests, demos). It fills fixed templates with values
// from the business profile and adds no facts of its own, so its captions pass
// the same checks. Weeks written with it are labelled as demos in the app.
// Each idea has a few versions, so "rewrite" can offer a different one.
import {
  CAPTION_PLATFORMS,
  CaptionFact,
  CaptionPlatform,
  isSeasonalFact,
} from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import {
  CaptionRewriteInput,
  CaptionWriter,
  CaptionWriterError,
  CaptionWriterInput,
  CaptionWriterOutput,
  RawCaptionPlan,
} from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { postKind } from '@gitroom/nestjs-libraries/ours/performance/performance.insights';

type Captions = { facebook: string; instagram: string; linkedin: string };

// The templates are written in three voices. Every other platform uses the
// voice closest to its style, without hashtags where it takes none.
const DEMO_VOICE: Record<CaptionPlatform, keyof Captions> = {
  facebook: 'facebook',
  instagram: 'instagram',
  linkedin: 'linkedin',
  x: 'facebook',
  threads: 'facebook',
  bluesky: 'facebook',
  gmb: 'linkedin',
  pinterest: 'instagram',
  tumblr: 'instagram',
  mastodon: 'instagram',
  telegram: 'facebook',
  discord: 'facebook',
};

interface Idea {
  theme: string;
  // names this idea had before, so a saved post under one can still be
  // rewritten
  formerThemes?: string[];
  facts: CaptionFact[];
  // the first version is used for the week; the others for rewrites
  versions: Captions[];
}

const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
// a place as it reads mid-sentence, without a full stop of its own
const place = (s: string) => s.trim().replace(/\s*[.!?]+$/, '');
const AREA_THEME = 'The area we serve';
const hashtag = (s: string) =>
  `#${s.replace(/&/g, 'and').replace(/[^A-Za-z]+(.)?/g, (_, c) => (c ? c.toUpperCase() : '')).replace(/^./, (c) => c.toUpperCase())}`;

const ideasFrom = (facts: CaptionFact[], rewriteTheme?: string): Idea[] => {
  const all = (field: string) => facts.filter((f) => f.field === field);
  const one = (field: string) => all(field)[0];
  const name = one('businessName');
  const tag = name ? hashtag(name.value) : '';
  if (!name) {
    return [];
  }

  const ideas: Idea[] = [];
  const intro = one('whatTheyDo');

  // Milestone 6: the nearest UK date, tied to what the business does. It
  // never says the business is open or has anything on for the date.
  const date = facts.find(isSeasonalFact);
  const about = intro || one('services');
  if (date?.label && about) {
    const label = date.label.replace(/\s*\(.*?\)/g, '');
    ideas.push({
      theme: `Coming up: ${label}`,
      facts: [name, about, date],
      versions: [
        {
          facebook: `With ${label} coming up, a quick hello from ${name.value}. ${sentence(about.value)}`,
          instagram: `${label} is on its way.\n\n${sentence(about.value)}\n\n${tag} ${hashtag(label.replace(/['’]/g, ''))}`,
          linkedin: `${label} is coming up. A reminder of what ${name.value} does: ${sentence(about.value)}`,
        },
        {
          facebook: `${label} is nearly here. From all of us at ${name.value}: ${sentence(about.value)}`,
          instagram: `Thinking ahead to ${label}.\n\n${sentence(about.value)}\n\n${tag}`,
          linkedin: `As ${label} approaches, a note from ${name.value}. ${sentence(about.value)}`,
        },
      ],
    });
  }

  if (intro) {
    ideas.push({
      theme: 'Introducing the business',
      facts: [name, intro],
      versions: [
        {
          facebook: `Hello from ${name.value}! ${sentence(intro.value)} If you have any questions, just send us a message.`,
          instagram: `${sentence(intro.value)}\n\nSay hello in the comments, we would love to hear from you.\n\n${tag}`,
          linkedin: `A quick introduction to ${name.value}. ${sentence(intro.value)} We are always happy to talk to new customers.`,
        },
        {
          facebook: `New here? Welcome! This is ${name.value}. ${sentence(intro.value)}`,
          instagram: `Nice to meet you, we are ${name.value}.\n\n${sentence(intro.value)}\n\n${tag}`,
          linkedin: `For anyone who has not come across ${name.value} yet: ${sentence(intro.value)} Do get in touch if you would like to know more.`,
        },
        {
          facebook: `In case you were wondering what ${name.value} is all about: ${sentence(intro.value)} Send us a message any time.`,
          instagram: `A little about us.\n\n${sentence(intro.value)}\n\nFollow along to see more from ${name.value}.\n\n${tag}`,
          linkedin: `What we do at ${name.value}: ${sentence(intro.value)} We would be glad to hear from you.`,
        },
      ],
    });
  }

  for (const service of all('services')) {
    ideas.push({
      theme: `Spotlight: ${service.value}`,
      facts: [name, service],
      versions: [
        {
          facebook: `In the spotlight this week at ${name.value}: ${service.value}. Get in touch to find out more.`,
          instagram: `Spotlight on ${service.value}.\n\nAsk us anything about it in the comments or by message.\n\n${tag}`,
          linkedin: `Something you can turn to ${name.value} for: ${service.value}. If this could help you or your business, we would be glad to hear from you.`,
        },
        {
          facebook: `From ${name.value}: ${service.value}. Send us a message and we will tell you all about it.`,
          instagram: `${sentence(service.value)}\n\nOne of the things we love doing at ${name.value}. Questions? Drop us a message.\n\n${tag}`,
          linkedin: `A reminder of something ${name.value} can help with: ${service.value}. Get in touch to talk it through.`,
        },
        {
          facebook: `Asking about ${service.value}? ${name.value} can help. Just get in touch.`,
          instagram: `Today we are talking about ${service.value}.\n\nMessage ${name.value} to find out more.\n\n${tag}`,
          linkedin: `${sentence(service.value)} It is part of what ${name.value} does. We would be happy to tell you more.`,
        },
      ],
    });
  }

  for (const highlight of all('highlights')) {
    ideas.push({
      theme: 'What sets us apart',
      facts: [name, highlight],
      versions: [
        {
          facebook: `Something we are proud of at ${name.value}: ${sentence(highlight.value)}`,
          instagram: `${sentence(highlight.value)}\n\nThanks for supporting ${name.value}.\n\n${tag}`,
          linkedin: `A little about ${name.value}: ${sentence(highlight.value)}`,
        },
        {
          facebook: `Why ${name.value}? ${sentence(highlight.value)}`,
          instagram: `What makes ${name.value} a bit different.\n\n${sentence(highlight.value)}\n\n${tag}`,
          linkedin: `One thing that matters to us at ${name.value}: ${sentence(highlight.value)}`,
        },
      ],
    });
  }

  // Where the business is based and the area it serves are different facts:
  // a base says nothing about the area served, and the area served says
  // nothing about where the business is. Neither one says customers can
  // visit, so the posts never invite them in or say the business is nearby.
  const based = one('location');
  const serves = one('serviceArea');
  // A new week favours the base. A saved area post still needs its own
  // fact if the owner has since added a base in a different town.
  if (based && rewriteTheme !== AREA_THEME) {
    const town = place(based.value);
    ideas.push({
      theme: 'Where to find us',
      facts: [name, based],
      versions: [
        {
          facebook: `${name.value} is based in ${town}. If you have any questions, just send us a message.`,
          instagram: `${name.value} is based in ${town}.\n\nThanks for following along.\n\n${tag}`,
          linkedin: `${name.value} is based in ${town}. If you would like to know more about what we do, we would be glad to hear from you.`,
        },
        {
          facebook: `A quick note from ${name.value}: we are based in ${town}.`,
          instagram: `Where we are based: ${town}.\n\nThanks for following ${name.value}.\n\n${tag}`,
          linkedin: `A little background on ${name.value}: we are based in ${town}. Do get in touch if you would like to know more.`,
        },
      ],
    });
  } else if (serves) {
    const area = place(serves.value);
    ideas.push({
      theme: AREA_THEME,
      // a week written before this idea had its own name
      formerThemes: ['Where to find us'],
      facts: [name, serves],
      versions: [
        {
          facebook: `${name.value} serves customers in ${area}. Send us a message to find out more.`,
          instagram: `Serving customers in ${area}.\n\nQuestions for ${name.value}? Drop us a message.\n\n${tag}`,
          linkedin: `${name.value} works with customers in ${area}. Do get in touch if you would like to know more.`,
        },
        {
          facebook: `The area ${name.value} serves: ${area}. Get in touch to find out more.`,
          instagram: `The area we serve: ${area}.\n\nThanks for following ${name.value}.\n\n${tag}`,
          linkedin: `A note on the area ${name.value} serves: ${area}. We would be happy to hear from you.`,
        },
      ],
    });
  }

  const contact = [one('phone'), one('email'), one('openingHours')].filter(
    (f): f is CaptionFact => !!f
  );
  if (contact.length) {
    const lines = contact
      .map((f) =>
        f.field === 'phone'
          ? `Call us on ${f.value}`
          : f.field === 'email'
          ? `Email ${f.value}`
          : sentence(f.value)
      )
      .join('\n');
    ideas.push({
      theme: 'How to get in touch',
      facts: [name, ...contact],
      versions: [
        {
          facebook: `Want to get in touch with ${name.value}?\n${lines}`,
          instagram: `Here is how to reach ${name.value}:\n${lines}\n\n${tag}`,
          linkedin: `Planning ahead? Here is how to reach ${name.value}:\n${lines}`,
        },
        {
          facebook: `We are always happy to hear from you. Here is how to reach ${name.value}:\n${lines}`,
          instagram: `Save this for later.\n${lines}\n\n${tag}`,
          linkedin: `Getting in touch with ${name.value} is easy:\n${lines}`,
        },
      ],
    });
  }
  return ideas;
};

const withoutHashtags = (text: string) =>
  text
    .replace(/(^|\s)#[A-Za-z0-9]+/g, '$1')
    .replace(/[ \t]+$/gm, '')
    .trim();

const captionFor = (captions: Captions, platform: CaptionPlatform) => {
  const text = captions[DEMO_VOICE[platform]];
  return CAPTION_PLATFORMS.find((p) => p.key === platform)?.maxHashtags === 0
    ? withoutHashtags(text)
    : text;
};

// only the platforms the plan includes this week (all when not given)
const onPlatforms = (captions: Captions, platforms?: CaptionPlatform[]): Partial<Record<CaptionPlatform, string>> =>
  Object.fromEntries(
    CAPTION_PLATFORMS.filter((p) => !platforms || platforms.includes(p.key)).map((p) => [
      p.key,
      captionFor(captions, p.key),
    ])
  );

const planFor = (day: number, idea: Idea, captions: Partial<Record<CaptionPlatform, string>>): RawCaptionPlan => ({
  posts: [
    {
      day,
      theme: idea.theme,
      captions: (Object.keys(captions) as CaptionPlatform[]).map((platform) => ({
        platform,
        text: captions[platform],
        factIds: idea.facts.map((f) => f.id),
      })),
    },
  ],
});

// Milestone 8: ideas of the kinds that did better come first and those that
// did worse go last, so with more ideas than days the week leans towards what
// worked. The idea that ends the week stays last unless it is one to avoid.
const isAvoided = (idea: Idea | undefined, prefs?: CaptionWriterInput['preferences']) =>
  !!idea && !!prefs?.avoid.some((k) => k.key === postKind(idea.facts));

const byPreference = (ideas: Idea[], prefs?: CaptionWriterInput['preferences']): Idea[] => {
  if (!prefs || (!prefs.favour.length && !prefs.avoid.length)) {
    return ideas;
  }
  const rank = (idea: Idea) => {
    const kind = postKind(idea.facts);
    if (prefs.favour.some((k) => k.key === kind)) return 0;
    if (prefs.avoid.some((k) => k.key === kind)) return 2;
    return 1;
  };
  const end = ideas[ideas.length - 1];
  const keepEnd = !!end && !isAvoided(end, prefs);
  const ranked = (keepEnd ? ideas.slice(0, -1) : ideas)
    .map((idea, i) => ({ idea, i }))
    .sort((a, b) => rank(a.idea) - rank(b.idea) || a.i - b.i)
    .map(({ idea }) => idea);
  return keepEnd ? [...ranked, end] : ranked;
};

export class DemoCaptionWriter implements CaptionWriter {
  readonly name = 'demo' as const;

  async write(input: CaptionWriterInput): Promise<CaptionWriterOutput> {
    const ideas = byPreference(ideasFrom(input.facts), input.preferences);

    // Contact details make a good end to the week; fill the days in order.
    // An idea of a kind to use less isn't kept for the end (Milestone 8).
    const end = ideas[ideas.length - 1];
    const last =
      ideas.length > input.days.length && !isAvoided(end, input.preferences) ? ideas.pop() : undefined;
    const picked = ideas.slice(0, input.days.length - (last ? 1 : 0));
    if (last) picked.push(last);

    const raw: RawCaptionPlan = {
      posts: picked.flatMap((idea, day) => planFor(day, idea, onPlatforms(idea.versions[0], input.platforms)).posts || []),
    };
    return { raw, usages: [] };
  }

  // Another version of the same idea. The demo writer can't follow the
  // owner's note; the screen says so in demo mode.
  async rewrite(input: CaptionRewriteInput): Promise<CaptionWriterOutput> {
    const idea = ideasFrom(input.facts, input.theme).find(
      (i) => i.theme === input.theme || !!i.formerThemes?.includes(input.theme)
    );
    const others = (idea?.versions || [])
      .map((v) => captionFor(v, input.platform))
      .filter((text) => text.trim() !== input.current.trim());
    if (!idea || !others.length) {
      throw new CaptionWriterError(
        'Demo mode has no other version of this post. Edit it yourself, or connect the AI service.'
      );
    }
    const text = others[input.attempt % others.length];
    // the post keeps the name it was saved under
    return { raw: planFor(0, { ...idea, theme: input.theme }, { [input.platform]: text }), usages: [] };
  }
}
