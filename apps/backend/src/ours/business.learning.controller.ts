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
    private _businessFactService: BusinessFactService
  ) {}

  @Get('/')
  getOverview(@GetOrgFromRequest() org: Organization) {
    return this._businessLearningService.overview(org.id);
  }

  @Post('/start')
  start(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Body() body: StartLearningDto) {
    return this._businessLearningService.start(org.id, user.id, body.url);
  }

  @Post('/facts/confirm')
  confirm(@GetOrgFromRequest() org: Organization, @Body() body: ConfirmFactsDto) {
    return this._businessFactService.confirm(org.id, body.ids);
  }

  @Post('/facts')
  addFact(@GetOrgFromRequest() org: Organization, @Body() body: AddFactDto) {
    return this._businessFactService.add(org.id, body.category, body.value, body.trueUntil, body.trueFrom, body.everyWeek);
  }

  @Put('/facts/:id')
  changeFact(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: ChangeFactDto) {
    return this._businessFactService.change(org.id, id, body.value, body.trueUntil, body.wholePrice, body.trueFrom, body.everyWeek);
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
