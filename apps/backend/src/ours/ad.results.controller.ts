// OURS (2026-12-28): someone we could tell an advert's results about changed
// their mind (ours/docs/visitors.md), in the app or on kanosena.com. The person
// comes from the signed-in session, and only the businesses they own are
// forgotten: the yes was the owner's, from when they signed up.
import { Controller, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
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
  async forget(@GetUserFromRequest() user: User) {
    const owned = (await this._organizationService.getOrgsByUserId(user.id))
      .filter(({ users }) => users[0].role === 'SUPERADMIN' && !users[0].disabled);
    await this._adResultsService.forget(owned.map(({ id }) => id));
    return { forgotten: true };
  }
}
