// OURS (2026-12-27): ideas to post about one day, and the captions and
// hashtags an owner uses again and again. Nothing here posts anything: an idea
// becomes a post only in the editor, when the owner saves it there.
import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IdeaRepository } from '@gitroom/nestjs-libraries/ours/ideas/idea.repository';
import { IdeaDto, SavedWordsDto } from '@gitroom/nestjs-libraries/ours/ideas/dtos/idea.dto';
import {
  ideasOn,
  MAX_IDEAS,
  MAX_SAVED_WORDS,
  readHashtags,
  WORDS_MAX,
} from '@gitroom/nestjs-libraries/ours/ideas/idea.config';

const BUSINESS_SWITCHED =
  'You switched to another business in another tab or window. Copy your words, then reload this page.';

// PostgreSQL can't store a NUL, and a phone or a paste may send either kind of
// line ending
const clean = (text: string) => text.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trim();

@Injectable()
export class IdeaService {
  constructor(private _ideaRepository: IdeaRepository) {}

  async ideas(orgId: string) {
    if (!ideasOn()) return { on: false as const };
    const ideas = await this._ideaRepository.ideas(orgId);
    const ids = [...new Set(ideas.flatMap((idea) => idea.mediaIds))];
    const media = new Map(
      (ids.length ? await this._ideaRepository.media(orgId, ids) : []).map((item) => [item.id, item])
    );
    return {
      on: true as const,
      organizationId: orgId,
      ideas: ideas.map(({ mediaIds, ...idea }) => ({
        ...idea,
        // one deleted from the media library since is left out
        media: mediaIds.flatMap((id) => media.get(id) ?? []),
      })),
    };
  }

  async saveIdea(orgId: string, id: string, body: IdeaDto) {
    this.assertOn();
    this.assertShown(orgId, body.organizationId);
    const text = clean(body.text);
    const mediaIds = [...new Set(body.mediaIds)];
    if (!text && !mediaIds.length) {
      throw new HttpException('Write a few words or add a photo first.', 400);
    }
    if (mediaIds.length && (await this._ideaRepository.media(orgId, mediaIds)).length !== mediaIds.length) {
      throw new HttpException('One of those photos is no longer in your media library. Take it off and save again.', 400);
    }
    const data = { text, mediaIds };
    return this.save(id, {
      change: () => this._ideaRepository.changeIdea(orgId, id, data),
      add: () => this._ideaRepository.addIdea(orgId, id, data),
      count: () => this._ideaRepository.countIdeas(orgId),
      max: MAX_IDEAS,
      full: `You have ${MAX_IDEAS} ideas saved, which is the most we can keep. Delete some you no longer need first.`,
    });
  }

  // A post was made from it and saved in the calendar.
  async usedIdea(orgId: string, id: string) {
    this.assertOn();
    if (!(await this._ideaRepository.changeIdea(orgId, id, { usedAt: new Date() }))) {
      throw new HttpException('That idea has been deleted.', 404);
    }
    return { id };
  }

  async deleteIdea(orgId: string, id: string) {
    this.assertOn();
    await this._ideaRepository.deleteIdea(orgId, id);
    return { id };
  }

  async words(orgId: string) {
    if (!ideasOn()) return { on: false as const };
    return { on: true as const, organizationId: orgId, words: await this._ideaRepository.words(orgId) };
  }

  async saveWords(orgId: string, id: string, body: SavedWordsDto) {
    this.assertOn();
    this.assertShown(orgId, body.organizationId);
    const hashtags = body.kind === 'HASHTAGS';
    const text = hashtags ? readHashtags(clean(body.text)).join(' ') : clean(body.text);
    if (!text) {
      throw new HttpException(hashtags ? 'Write at least one hashtag.' : 'Write the caption first.', 400);
    }
    // the # signs we add count too
    if (text.length > WORDS_MAX) throw new HttpException(`Keep it to ${WORDS_MAX} characters.`, 400);
    const data = { kind: body.kind, name: clean(body.name), text };
    return this.save(id, {
      change: () => this._ideaRepository.changeWords(orgId, id, data),
      add: () => this._ideaRepository.addWords(orgId, id, data),
      count: () => this._ideaRepository.countWords(orgId),
      max: MAX_SAVED_WORDS,
      full: `You have ${MAX_SAVED_WORDS} captions and hashtag groups saved, which is the most we can keep. Delete some you no longer need first.`,
    });
  }

  async deleteWords(orgId: string, id: string) {
    this.assertOn();
    await this._ideaRepository.deleteWords(orgId, id);
    return { id };
  }

  // Adding and changing are one request with an id the caller made, so a save
  // whose answer was lost can be sent again without saving it twice.
  private async save(
    id: string,
    { change, add, count, max, full }: {
      change: () => Promise<boolean>;
      add: () => Promise<unknown>;
      count: () => Promise<number>;
      max: number;
      full: string;
    }
  ) {
    if (await change()) return { id };
    if ((await count()) >= max) throw new HttpException(full, 400);
    try {
      await add();
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') throw err;
      // the same save, twice at once; or an id that isn't this business's
      if (!(await change())) throw new HttpException('We couldn’t save that. Please try again.', 409);
    }
    return { id };
  }

  private assertShown(orgId: string, shownOrgId: string) {
    if (shownOrgId !== orgId) throw new HttpException(BUSINESS_SWITCHED, 409);
  }

  private assertOn() {
    if (!ideasOn()) throw new HttpException('Not found', 404);
  }
}
