// OURS (2026-12-27): ideas and saved words in our own tables. Every query is
// scoped by organizationId.
import { Injectable } from '@nestjs/common';
import { OursSavedWordsKind } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

type IdeaData = { text: string; mediaIds: string[] };
type WordsData = { kind: OursSavedWordsKind; name: string; text: string };

@Injectable()
export class IdeaRepository {
  constructor(
    private _ideas: PrismaRepository<'oursIdea'>,
    private _words: PrismaRepository<'oursSavedWords'>,
    private _media: PrismaRepository<'media'>
  ) {}

  ideas(orgId: string) {
    return this._ideas.model.oursIdea.findMany({
      where: { organizationId: orgId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, text: true, mediaIds: true, usedAt: true, createdAt: true },
    });
  }

  countIdeas(orgId: string) {
    return this._ideas.model.oursIdea.count({ where: { organizationId: orgId } });
  }

  async changeIdea(orgId: string, id: string, data: Partial<IdeaData> & { usedAt?: Date }) {
    const { count } = await this._ideas.model.oursIdea.updateMany({ where: { id, organizationId: orgId }, data });
    return count > 0;
  }

  addIdea(orgId: string, id: string, data: IdeaData) {
    return this._ideas.model.oursIdea.create({ data: { ...data, id, organizationId: orgId }, select: { id: true } });
  }

  deleteIdea(orgId: string, id: string) {
    return this._ideas.model.oursIdea.deleteMany({ where: { id, organizationId: orgId } });
  }

  words(orgId: string) {
    return this._words.model.oursSavedWords.findMany({
      where: { organizationId: orgId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, kind: true, name: true, text: true },
    });
  }

  countWords(orgId: string) {
    return this._words.model.oursSavedWords.count({ where: { organizationId: orgId } });
  }

  async changeWords(orgId: string, id: string, data: WordsData) {
    const { count } = await this._words.model.oursSavedWords.updateMany({ where: { id, organizationId: orgId }, data });
    return count > 0;
  }

  addWords(orgId: string, id: string, data: WordsData) {
    return this._words.model.oursSavedWords.create({ data: { ...data, id, organizationId: orgId }, select: { id: true } });
  }

  deleteWords(orgId: string, id: string) {
    return this._words.model.oursSavedWords.deleteMany({ where: { id, organizationId: orgId } });
  }

  // What is still in the media library, as the editor takes it.
  media(orgId: string, ids: string[]) {
    return this._media.model.media.findMany({
      where: { organizationId: orgId, id: { in: ids }, deletedAt: null },
      select: { id: true, path: true, thumbnail: true, alt: true },
    });
  }
}
