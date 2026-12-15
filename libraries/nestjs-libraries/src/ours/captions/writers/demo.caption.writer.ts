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
// OURS (2026-12-15): keep the original fact and theme, even when the
// wording needs different end punctuation.
const topic = (s: string) => s.trim().replace(/\s*[.!?]+$/, '');
// Give a short label its own question. Keep longer descriptions, caveats
// and complete sentences separate from the question.
const serviceQuestion = (value: string, question: string) => {
  const title = topic(value);
  if (value.includes('?') || /[.!\n]|^we\b/i.test(title) || title.length > 70) {
    return `${sentence(value)}\n\n${question}`;
  }
  return `${title} – ${question[0].toLowerCase()}${question.slice(1)}`;
};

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

  // An owner can give us a whole sentence including the business name.
  // Keep it intact. A service label on its own works as a heading instead.
  const business = name.value.trim();
  const escaped = business.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mentionsName = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
  const introduction = (value: string) => {
    if (mentionsName.test(value)) return sentence(value);
    return `${business}\n\n${sentence(value)}`;
  };

  // The calendar supplies the occasion, never a reason to buy, a deadline
  // or opening hours. Even a substitute day keeps its full label in the copy.
  const date = facts.find(isSeasonalFact);
  const about = intro || one('services');
  if (date?.label && about) {
    const label = date.label.replace(/\s*\(.*?\)/g, '');
    const lead = intro ? introduction(intro.value) : about.value.trim();
    const who = intro || mentionsName.test(lead) ? 'us' : business;
    const ask = (question: string) =>
      intro ? `${lead}\n\n${question}` : serviceQuestion(about.value, question);
    const when = date.label;
    ideas.push({
      theme: `Coming up: ${label}`,
      facts: [name, about, date],
      versions: [
        {
          facebook: `${ask('How long should you allow?')} If ${when} affects your plans, check with ${who}.`,
          instagram: `${lead}\n\nPlanning around ${when}? Ask ${who} how much time to allow.\n\n${tag} ${hashtag(label.replace(/['’]/g, ''))}`,
          linkedin: `${ask('How much notice should you give?')} If ${when} affects your plans, mention it when you contact ${who}.`,
        },
        {
          facebook: `${lead}\n\nPlanning around ${when}? Ask ${who} how much notice to give.`,
          instagram: `${lead}\n\nIf ${when} affects your plans, ask ${who} when to get started.\n\n${tag}`,
          linkedin: `${lead}\n\nIf you’re planning around ${when}, ask ${who} how much time to allow before you set a date.`,
        },
      ],
    });
  }

  if (intro) {
    const lead = introduction(intro.value);
    ideas.push({
      theme: 'Introducing the business',
      facts: [name, intro],
      versions: [
        {
          facebook: `${lead} Ask us how to get started.`,
          instagram: `${lead}\n\nWhat’s the first step? Message us to ask.\n\n${tag}`,
          linkedin: `${lead} Ask us what you’d need to arrange before getting started.`,
        },
        {
          facebook: `${lead} Message us to ask what’s involved.`,
          instagram: `${lead}\n\nAsk us what’s involved before you decide.\n\n${tag}`,
          linkedin: `${lead} What would you like to know about the process? Send us your question.`,
        },
        {
          facebook: `${lead} Ask us how much time to allow.`,
          instagram: `${lead}\n\nDoes timing matter? Ask us how long to allow.\n\n${tag}`,
          linkedin: `${lead} If you have a date in mind, ask us how much notice to give.`,
        },
      ],
    });
  }

  for (const [index, service] of all('services').entries()) {
    const title = service.value.trim();
    const who = mentionsName.test(title) ? 'us' : business;
    const ask = (question: string) => serviceQuestion(service.value, question);
    const versions = [
      {
        facebook: `${ask('What’s included?')} Message ${who} for the details.`,
        instagram: `${title}\n\nWhat’s included? Message ${who} to check.\n\n${tag}`,
        linkedin: `${ask('What’s included?')} Ask ${who} for a breakdown before you decide.`,
      },
      {
        facebook: `${ask('Where do you start?')} Message ${who} to check what you’ll need.`,
        instagram: `${title}\n\nWhat do you need to do first? Message ${who} to check.\n\n${tag}`,
        linkedin: `${ask('What’s the first step?')} Contact ${who} to check what you need to arrange in advance.`,
      },
      {
        facebook: `${ask('How long should you allow?')} Check with ${who} before making plans.`,
        instagram: `${title}\n\nHave a date in mind? Ask ${who} how much notice to give.\n\n${tag}`,
        linkedin: `${ask('How much time should you allow?')} If you have a date in mind, mention it when you contact ${who}.`,
      },
    ];
    // Vary the first question across services without changing their keys.
    const offset = index % versions.length;
    ideas.push({
      theme: `Spotlight: ${service.value}`,
      facts: [name, service],
      versions: [...versions.slice(offset), ...versions.slice(0, offset)],
    });
  }

  for (const highlight of all('highlights')) {
    const lead = introduction(highlight.value);
    ideas.push({
      theme: 'What sets us apart',
      facts: [name, highlight],
      versions: [
        {
          facebook: `${lead} Ask us what this means in practice.`,
          instagram: `${lead}\n\nWhat would you like to know?\n\n${tag}`,
          linkedin: `${lead} Contact us to ask what this means in practice.`,
        },
        {
          facebook: `${lead} What would you like to know?`,
          instagram: `${lead}\n\nMessage us with your question.\n\n${tag}`,
          linkedin: `${lead} What would you like to know about this?`,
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
    const town = topic(based.value);
    ideas.push({
      theme: 'Where to find us',
      facts: [name, based],
      versions: [
        {
          facebook: `${name.value} is based in ${town}. Ask us whether we can help where you are.`,
          instagram: `${name.value} is based in ${town}.\n\nDoes your location matter? Message us to check.\n\n${tag}`,
          linkedin: `${name.value} is based in ${town}. If you’re further afield, ask us whether we can help where you are.`,
        },
        {
          facebook: `${name.value} is based in ${town}. Message us to check whether distance matters.`,
          instagram: `${name.value} is based in ${town}.\n\nAsk us whether we can help where you are.\n\n${tag}`,
          linkedin: `${name.value} is based in ${town}. Does distance matter for what you need? Get in touch to check.`,
        },
      ],
    });
  } else if (serves) {
    const area = topic(serves.value);
    ideas.push({
      theme: AREA_THEME,
      // a week written before this idea had its own name
      formerThemes: ['Where to find us'],
      facts: [name, serves],
      versions: [
        {
          facebook: `${name.value} serves customers in ${area}. Send us a message to find out more.`,
          instagram: `${name.value} serves ${area}.\n\nAsk us if that includes your postcode.\n\n${tag}`,
          linkedin: `${name.value} serves ${area}. Check with us whether that includes your postcode.`,
        },
        {
          facebook: `${name.value} serves ${area}. Does that include your postcode? Message us to check.`,
          instagram: `${name.value} serves ${area}.\n\nMessage us to check whether we cover your town.\n\n${tag}`,
          linkedin: `${name.value} serves customers in ${area}. Ask us whether we cover your town.`,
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
          facebook: `How can you contact ${name.value}?\n${lines}`,
          instagram: `Save this for later.\n${lines}\n\n${tag}`,
          linkedin: `How do you reach ${name.value}?\n${lines}`,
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
    // groundCaptions saves at most 120 characters of a theme. If two
    // services share that prefix, never switch to the first one by accident.
    const matches = ideasFrom(input.facts, input.theme).filter(
      (i) =>
        i.theme === input.theme ||
        i.formerThemes?.includes(input.theme) ||
        i.theme.slice(0, 120) === input.theme
    );
    // Another service can be the only match after a profile edit. A long
    // service always has its own opening paragraph in these templates.
    const candidates = matches.filter((idea) => {
      if (input.theme.length === 120 && idea.theme.startsWith('Spotlight: ')) {
        // The displayed sentence can look identical with or without a
        // terminal full stop. Only use a saved fact still in the profile.
        if (input.savedService !== undefined && idea.facts[1].value !== input.savedService) return false;
        const service = idea.facts[1].value.trim();
        // A complete 120-character theme may belong to an older template
        // that introduced the business before the service.
        if (input.savedService && idea.theme === input.theme && input.current.includes(service)) return true;
        return input.current.startsWith(service + '\n\n') ||
          input.current.startsWith(sentence(service) + '\n\n');
      }
      return matches.length === 1 || input.current.includes(topic(idea.facts[1].value));
    });
    const idea = candidates.length === 1 ? candidates[0] : undefined;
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
