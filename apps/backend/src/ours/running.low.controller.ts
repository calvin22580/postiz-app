// OURS (2026-12-28): a business's posts so far, for Plan and usage, under
// /ours/posts-so-far. The organisation always comes from the signed-in session.
import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { RunningLowService } from '@gitroom/nestjs-libraries/ours/running-low/running.low.service';

@ApiTags('Posts so far')
@Controller('/ours/posts-so-far')
export class RunningLowController {
  constructor(private _runningLowService: RunningLowService) {}

  @Get('/')
  getSoFar(@GetOrgFromRequest() org: Organization) {
    return this._runningLowService.soFar(org.id);
  }
}
