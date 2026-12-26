// OURS: a deterministic stand-in for the AI, used when no ANTHROPIC_API_KEY
// is set (local development, tests, demos). It puts the owner's own answers
// and the business name into fixed sentences and adds no facts, so its
// campaigns go through the same checks. They are labelled as demos.
import { CaptionWriterError } from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { dayInWords, MomentRole, money, sentence } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';
import {
  EMAIL,
  GOOGLE,
  META,
  WEBSITE,
  WINDOW,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.checks';
import {
  CampaignWriter,
  CampaignWriterInput,
  CampaignWriterOutput,
} from '@gitroom/nestjs-libraries/ours/campaigns/writers/campaign.writer';

const short = (s: string, max: number) => (s.length <= max ? s : '');

export class DemoCampaignWriter implements CampaignWriter {
  readonly name = 'demo' as const;

  async write({ brief: b, facts, moments, platforms }: CampaignWriterInput): Promise<CampaignWriterOutput> {
    const name = facts.find((f) => f.field === 'businessName')?.value;
    if (!name) {
      throw new CaptionWriterError('Add your business name to your profile first.');
    }
    const place = facts.find((f) => f.field === 'location')?.value;
    const phone = facts.find((f) => f.field === 'phone')?.value;
    const what = sentence(b.headline);
    const about = b.details ? sentence(b.details.split('\n')[0]) : '';
    const price = b.price ? `The price is ${money(b.price)}${b.usualPrice ? `, and it’s usually ${money(b.usualPrice)}` : ''}.` : '';
    const when =
      b.kind === 'event'
        ? `It’s on ${dayInWords(b.startsOn)}.`
        : b.kind === 'quiet' && b.endsOn
          ? `From ${dayInWords(b.startsOn)} to ${dayInWords(b.endsOn)}.`
          : '';
    const how = phone ? `Call ${name} on ${phone}.` : `Ask ${name} for more.`;
    const words: Record<MomentRole, string[]> = {
      announce: [what, when, about, price],
      remind: [`A reminder from ${name}.`, what, when, price],
      last: [b.endsOn ? `The last day is ${dayInWords(b.endsOn)}.` : `It’s nearly here.`, what, when],
    };
    const join = (list: string[]) => list.filter(Boolean).join(' ');

    return {
      usages: [],
      raw: {
        posts: moments.map((m, moment) => ({
          moment,
          theme: { announce: 'The news', remind: 'A reminder', last: 'Last call' }[m.role],
          captions: platforms.map(({ key, room }) => {
            const parts = words[m.role];
            const all = join(parts);
            return { platform: key, text: all.length <= room ? all : join([parts[0], when]) };
          }),
        })),
        google: {
          headlines: [short(b.headline, GOOGLE.headline), place ? short(`${name}, ${place}`, GOOGLE.headline) : '', price && b.price ? `Price ${money(b.price)}` : '', 'See what’s on', 'Ask us about it', 'Get in touch', 'Find out more'].filter(Boolean),
          descriptions: [short(what, GOOGLE.description), short(`${name}${place ? ` in ${place}` : ''}. Get in touch to find out more.`, GOOGLE.description), 'See our website for the details, or ask us in person.'].filter(Boolean),
          paths: [],
        },
        meta: {
          texts: [join([what, when]), join([`From ${name}: ${what}`, price, when])],
          headline: short(b.headline, META.headline) || short(name, META.headline) || 'Find out more',
          description: short(name, META.description),
        },
        email: {
          subject: short(b.headline, EMAIL.subject) || short(`Something to tell you from ${name}`, EMAIL.subject) || 'Something to tell you',
          preview: short(join([when, price]), EMAIL.preview),
          paragraphs: [join([what, when]), join([about, price]), how].filter(Boolean),
          button: b.link ? 'Find out more' : '',
        },
        website: { headline: short(b.headline, WEBSITE.headline) || short(`News from ${name}`, WEBSITE.headline) || 'Our news', text: join([what, when, price]) },
        window: { headline: short(b.headline, WINDOW.headline) || 'Ask us inside', line: short(join([price, when]), WINDOW.line) },
      },
    };
  }
}
