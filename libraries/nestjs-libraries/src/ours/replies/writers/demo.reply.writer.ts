// OURS: a deterministic stand-in for the AI, used when no ANTHROPIC_API_KEY
// is set (local development, tests, demos). It puts the business name and
// phone number into fixed sentences and adds no facts, so its replies go
// through the same checks. The screen labels them as demos.
import { ReplyWriter, ReplyWriterInput, ReplyWriterOutput } from '@gitroom/nestjs-libraries/ours/replies/writers/reply.writer';

const UNHAPPY = /\b(?:rude|late|cold|dirty|broken|awful|terrible|worst|disappoint\w*|complain\w*|never again|waited|wrong|poor)\b/i;

export class DemoReplyWriter implements ReplyWriter {
  readonly name = 'demo' as const;

  async write({ ask, facts, rejected }: ReplyWriterInput): Promise<ReplyWriterOutput> {
    const value = (field: string) => facts.find((f) => f.field === field)?.value;
    const name = value('businessName');
    const phone = value('phone');
    const reach = phone ? `ring us on ${phone}` : 'get in touch';
    const note = rejected ? undefined : ask.note;
    const unhappy = ask.stars ? ask.stars < 3 : UNHAPPY.test(ask.comment);
    const asks = !unhappy && ask.comment.includes('?');
    const again = ask.before ? 'Hello, and thank you' : 'Thank you';
    const reply = unhappy
      ? `${again} for telling us. We’re sorry this wasn’t what you hoped for. ${note ? `${note} ` : ''}Please ${reach} so we can talk it through.`
      : asks
        ? `${again} for asking. ${note ? `${note} ` : ''}Please ${reach} and we’ll be happy to help.`
        : `${again} for taking the time to say so. It means a lot to everyone at ${name || 'the business'}.${note ? ` ${note}` : ''}`;
    return {
      raw: { reply, missing: asks && !note ? [ask.comment.split(/(?<=\?)/)[0].split(/[.!\n]/).pop()] : [], cares: [] },
      usages: [],
    };
  }
}
