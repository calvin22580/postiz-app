// OURS: business learning, under /ours/learning: reading the owner's website,
// what we learned from it, and the owner's answers. The organisation and the
// user always come from the signed-in session.
import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { BusinessFactService } from '@gitroom/nestjs-libraries/ours/learning/business.fact.service';
import { BusinessLearningService } from '@gitroom/nestjs-libraries/ours/learning/business.learning.service';
import { MonthService } from '@gitroom/nestjs-libraries/ours/month/month.service';
import {
  AddFactDto,
  AddSampleDto,
  ChangeFactDto,
  ConfirmFactsDto,
  StartLearningDto,
  TurnDownFactDto,
} from '@gitroom/nestjs-libraries/ours/learning/dtos/business.learning.dto';

@ApiTags('Business learning')
@Controller('/ours/learning')
export class BusinessLearningController {
  constructor(
    private _businessLearningService: BusinessLearningService,
    private _businessFactService: BusinessFactService,
    private _monthService: MonthService
  ) {}

  @Get('/')
  async getOverview(@GetOrgFromRequest() org: Organization) {
    const overview = await this._businessLearningService.overview(org.id);
    return overview.on ? { ...overview, month: await this._monthService.closureCheck(org.id) } : overview;
  }

  @Post('/start')
  start(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Body() body: StartLearningDto) {
    return this._businessLearningService.start(org.id, user.id, body.url);
  }

  @Post('/facts/confirm')
  async confirm(@GetOrgFromRequest() org: Organization, @Body() body: ConfirmFactsDto) {
    const confirmed = await this._businessFactService.confirm(org.id, body.ids);
    await this._monthService.checkClosures(org.id);
    return confirmed;
  }

  @Post('/facts')
  async addFact(@GetOrgFromRequest() org: Organization, @Body() body: AddFactDto) {
    const added = await this._businessFactService.add(org.id, body.category, body.value, body.trueUntil, body.trueFrom, body.everyWeek);
    await this._monthService.checkClosures(org.id);
    return added;
  }

  @Put('/facts/:id')
  async changeFact(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: ChangeFactDto) {
    const changed = await this._businessFactService.change(org.id, id, body.value, body.trueUntil, body.wholePrice, body.trueFrom, body.everyWeek);
    await this._monthService.checkClosures(org.id);
    return changed;
  }

  @Post('/facts/:id/turn-down')
  turnDownFact(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: TurnDownFactDto) {
    return this._businessFactService.turnDown(org.id, id, body.profileIsRight);
  }

  @Post('/samples')
  addSample(@GetOrgFromRequest() org: Organization, @Body() body: AddSampleDto) {
    return this._businessLearningService.addSample(org.id, body.text);
  }

  @Delete('/samples/:id')
  deleteSample(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._businessLearningService.deleteSample(org.id, id);
  }
}
