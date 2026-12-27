// OURS (2026-12-27): ideas, saved captions and hashtags, under /ours/ideas and
// /ours/saved-words. The organisation always comes from the signed-in session.
// Everything answers 404 unless OURS_IDEAS=true, except the two lists, which
// say it is off.
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { IdeaService } from '@gitroom/nestjs-libraries/ours/ideas/idea.service';
import { IdeaDto, SavedWordsDto } from '@gitroom/nestjs-libraries/ours/ideas/dtos/idea.dto';

@ApiTags('Ideas')
@Controller('/ours/ideas')
export class IdeasController {
  constructor(private _ideaService: IdeaService) {}

  @Get('/')
  getIdeas(@GetOrgFromRequest() org: Organization) {
    return this._ideaService.ideas(org.id);
  }

  // adds it, or changes it when it is there
  @Put('/:id')
  saveIdea(
    @GetOrgFromRequest() org: Organization,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: IdeaDto
  ) {
    return this._ideaService.saveIdea(org.id, id, body);
  }

  @Post('/:id/used')
  usedIdea(@GetOrgFromRequest() org: Organization, @Param('id', ParseUUIDPipe) id: string) {
    return this._ideaService.usedIdea(org.id, id);
  }

  @Delete('/:id')
  deleteIdea(@GetOrgFromRequest() org: Organization, @Param('id', ParseUUIDPipe) id: string) {
    return this._ideaService.deleteIdea(org.id, id);
  }
}

@ApiTags('Saved words')
@Controller('/ours/saved-words')
export class SavedWordsController {
  constructor(private _ideaService: IdeaService) {}

  @Get('/')
  getWords(@GetOrgFromRequest() org: Organization) {
    return this._ideaService.words(org.id);
  }

  // adds them, or changes them when they are there
  @Put('/:id')
  saveWords(
    @GetOrgFromRequest() org: Organization,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SavedWordsDto
  ) {
    return this._ideaService.saveWords(org.id, id, body);
  }

  @Delete('/:id')
  deleteWords(@GetOrgFromRequest() org: Organization, @Param('id', ParseUUIDPipe) id: string) {
    return this._ideaService.deleteWords(org.id, id);
  }
}
