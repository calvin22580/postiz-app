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

// OURS (2026-12-15): tidy a short heading only for display. A question,
// qualification or long service stays intact, including for saved rewrites.
const endsWithPunctuation = /[.!?:;,…–—-]$/;
const sentence = (s: string) => (endsWithPunctuation.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const topic = (s: string) => s.trim().replace(/\s*[.!?]+$/, '');
const serviceHeading = (value: string) => {
  const title = value.trim();
  if (title.includes('?') || /[.!\n]|^we\b/i.test(topic(title)) || title.length > 70) {
    return sentence(title);
  }
  return title.replace(/[\s.,:;!…–—]+$/, '') || title;
};
const serviceQuestion = (heading: string, question: string) =>
  endsWithPunctuation.test(heading)
    ? `${heading}\n\n${question}`
    : `${heading} – ${question[0].toLowerCase()}${question.slice(1)}`;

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
  // A complete detail or answer can stand alone. Very short labels still
  // need enough context to pass the minimum caption length.
  const detail = (value: string): Captions => {
    const lead = introduction(value);
    const signed = mentionsName.test(value) ? lead : `${sentence(value)}\n\n${business}`;
    if (lead.length < 20) {
      return {
        facebook: `${lead}\n\nWhat would you like to know?`,
        instagram: `${lead}\n\nWhat would you ask us first?\n\n${tag}`,
        linkedin: `${signed}\n\nWhat would you like to check with us?`,
      };
    }
    return {
      facebook: lead,
      instagram: `${lead}\n\n${tag}`,
      linkedin: signed,
    };
  };

  // The calendar supplies the occasion, never a reason to buy, a deadline
  // or opening hours. Even a substitute day keeps its full label in the copy.
  const date = facts.find(isSeasonalFact);
  const about = intro || one('services');
  if (date?.label && about) {
    const label = date.label.replace(/\s*\(.*?\)/g, '');
    const lead = intro ? introduction(intro.value) : serviceHeading(about.value);
    const who = intro || mentionsName.test(lead) ? 'us' : business;
    const ask = (question: string) =>
      intro ? `${lead}\n\n${question}` : serviceQuestion(lead, question);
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
        detail(intro.value),
        {
          facebook: `${lead}\n\nWhat would you ask us first?`,
          instagram: `${lead}\n\nWhich detail caught your eye?\n\n${tag}`,
          linkedin: `${lead}\n\nWhat would you like to know before you decide?`,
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
    const title = serviceHeading(service.value);
    const who = mentionsName.test(title) ? 'us' : business;
    const ask = (question: string) => serviceQuestion(title, question);
    const versions = [
      {
        facebook: `${ask('What’s included?')} Tell ${who} what you need.`,
        instagram: `${title}\n\nWhat would you like to ask ${who}?\n\n${tag}`,
        linkedin: `${title}\n\nWhat would you like to check with ${who} before you decide?`,
      },
      {
        facebook: `${ask('Where do you start?')} Ask ${who} what you’ll need.`,
        instagram: `${title}\n\nWhat should you have ready? Ask ${who} before you start.\n\n${tag}`,
        linkedin: `${ask('What’s the first step?')} Ask ${who} what you need to arrange in advance.`,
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
        detail(highlight.value),
        {
          facebook: `${lead}\n\nWhich part would you like us to explain?`,
          instagram: `${lead}\n\nWhat would you ask us next?\n\n${tag}`,
          linkedin: `${lead}\n\nWhat else would you like to know before you decide?`,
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
    const base = based.value.includes('?')
      ? introduction(based.value)
      : `${business} is based in ${topic(based.value)}.`;
    ideas.push({
      theme: 'Where to find us',
      facts: [name, based],
      versions: [
        {
          facebook: `${base} Ask us whether we can help where you are.`,
          instagram: `${base}\n\nFurther afield? Ask us if we can help where you are.\n\n${tag}`,
          linkedin: `${base} If you’re further afield, ask us whether we can help where you are.`,
        },
        {
          facebook: `${base} Tell us which town you’re in and ask if we can help.`,
          instagram: `${base}\n\nAsk us whether we can help where you are.\n\n${tag}`,
          linkedin: `${base} Does distance matter for what you need? Ask us to check.`,
        },
      ],
    });
  } else if (serves) {
    const area = serves.value.includes('?')
      ? introduction(serves.value)
      : `${business} serves ${topic(serves.value)}.`;
    ideas.push({
      theme: AREA_THEME,
      // a week written before this idea had its own name
      formerThemes: ['Where to find us'],
      facts: [name, serves],
      versions: [
        {
          facebook: `${area} Ask us whether we cover your postcode.`,
          instagram: `${area}\n\nAsk us if that includes your postcode.\n\n${tag}`,
          linkedin: `${area} Check with us whether that includes your postcode.`,
        },
        {
          facebook: `${area} Not sure about your town? Ask us to check.`,
          instagram: `${area}\n\nAsk us whether we cover your town.\n\n${tag}`,
          linkedin: `${area} Ask us whether we cover your town.`,
        },
      ],
    });
  }

  const contact = [one('phone'), one('email'), one('openingHours')].filter(
    (f): f is CaptionFact => !!f
  );
  if (contact.length) {
    const hoursOnly = contact.every((f) => f.field === 'openingHours');
    const lines = contact
      .map((f) =>
        f.field === 'phone'
          ? `Call us on ${f.value}`
          : f.field === 'email'
          ? `Email ${f.value}`
          : `Opening hours: ${f.value}`
      )
      .join('\n');
    ideas.push({
      theme: 'How to get in touch',
      facts: [name, ...contact],
      versions: [
        {
          facebook: hoursOnly ? `${business}\n${lines}` : `Want to get in touch with ${business}?\n${lines}`,
          instagram: hoursOnly ? `${business}\n\n${lines}\n\n${tag}` : `Here is how to reach ${business}:\n${lines}\n\n${tag}`,
          linkedin: hoursOnly ? `When is ${business} open?\n${lines}` : `How can you reach ${business}?\n${lines}`,
        },
        {
          facebook: `Planning ahead? Keep these details for ${business}.\n${lines}`,
          instagram: `${business}\n\nSave this for later.\n${lines}\n\n${tag}`,
          linkedin: `${business}\n\n${lines}\n\nSave these details for later.`,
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
    const options = ideasFrom(input.facts);
    // Bring one highlight forward before ranking, unless it's already
    // reserved for the last day. Keep the date and introduction in place.
    const service = options.findIndex((idea) => postKind(idea.facts) === 'service');
    const highlight = options.findIndex((idea) => postKind(idea.facts) === 'stand-out');
    if (service >= 0 && highlight > service && highlight < options.length - 1) {
      options.splice(service, 0, ...options.splice(highlight, 1));
    }
    // OURS (2026-12-15): the introduction and a highlight can produce
    // the same post. Keep the preferred one without hiding saved rewrites.
    const seen = new Set<string>();
    const ideas = byPreference(options, input.preferences).filter((idea) => {
      const key = JSON.stringify(idea.versions[0]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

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
          (!/[.!?]$/.test(service) && input.current.startsWith(service + '.\n\n'));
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
