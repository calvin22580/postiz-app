// OURS (2026-12-28): someone we could tell an advert's results about changed
// their mind (ours/docs/visitors.md), in the app or on kanosena.com. The person
// comes from the signed-in session, and only the businesses they own are
// forgotten: the yes was the owner's, from when they signed up.
import { Controller, ForbiddenException, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import type { Request } from 'express';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { AdResultsService } from '@gitroom/nestjs-libraries/ours/ad-results/ad.results.service';

@ApiTags('Ad results')
@Controller('/ours/ad-results')
export class AdResultsController {
  constructor(
    private _adResultsService: AdResultsService,
    private _organizationService: OrganizationService
  ) {}

  @Post('/forget')
  @HttpCode(200)
  async forget(@GetUserFromRequest() user: User, @Req() req: Request) {
    // Our staff looking at a customer's account are signed in as them, on
    // kanosena.com too: their own no isn't the customer's.
    if (user.isSuperAdmin && (req.cookies.impersonate || req.headers.impersonate)) throw new ForbiddenException();
    const owned = (await this._organizationService.getOrgsByUserId(user.id))
      .filter(({ users }) => users[0].role === 'SUPERADMIN' && !users[0].disabled);
    await this._adResultsService.forget(owned.map(({ id }) => id));
    // false for someone who owns nothing: the no may be somebody else's in this
    // browser, so it isn't marked as heard
    return { forgotten: owned.length > 0 };
  }
}
