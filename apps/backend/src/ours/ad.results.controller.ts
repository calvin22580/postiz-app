// OURS (2026-12-28): someone we could tell an advert's results about changed
// their mind (ours/docs/visitors.md). The organisation comes from the
// signed-in session.
import { Controller, ForbiddenException, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { AdResultsService } from '@gitroom/nestjs-libraries/ours/ad-results/ad.results.service';

// The signed-in user's role in this organisation is users[0], as in
// first.week.controller.ts. The yes was the owner's, from when they signed up.
const isOwner = (org: Organization) =>
  // @ts-ignore
  org?.users?.[0]?.role === 'SUPERADMIN';

@ApiTags('Ad results')
@Controller('/ours/ad-results')
export class AdResultsController {
  constructor(private _adResultsService: AdResultsService) {}

  @Post('/forget')
  @HttpCode(200)
  async forget(@GetOrgFromRequest() org: Organization) {
    if (!isOwner(org)) throw new ForbiddenException();
    await this._adResultsService.forget(org.id);
    return { forgotten: true };
  }
}
