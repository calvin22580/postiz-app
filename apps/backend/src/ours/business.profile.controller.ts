// OURS: business profile endpoints, under /ours/business-profile.
// The organisation always comes from the signed-in session. Writes from the
// screen send back the context GET gave them (see the DTOs).
import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import {
  BuildBusinessProfileDto,
  KeepSavedProfileDto,
  StartProfileFromOwnerDto,
  UpdateProfileFieldDto,
} from '@gitroom/nestjs-libraries/ours/profile/dtos/business.profile.dto';
import { isProfileFieldKey } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';

@ApiTags('Business profile')
@Controller('/ours/business-profile')
export class BusinessProfileController {
  constructor(private _businessProfileService: BusinessProfileService) {}

  @Get('/')
  getProfile(@GetOrgFromRequest() org: Organization) {
    return this._businessProfileService.getProfileForScreen(org.id);
  }

  @Post('/build')
  build(
    @GetOrgFromRequest() org: Organization,
    @Body() body: BuildBusinessProfileDto
  ) {
    return this._businessProfileService.startBuild(
      org.id,
      body.url,
      body.context
    );
  }

  // no website, or it couldn't be read: start from the owner's own details
  @Post('/manual')
  startFromOwner(
    @GetOrgFromRequest() org: Organization,
    @Body() body: StartProfileFromOwnerDto
  ) {
    return this._businessProfileService.startFromOwner(
      org.id,
      body.businessName,
      body.whatTheyDo ?? body.service!,
      body.context,
      body.whatTheyDo === undefined ? 'services' : 'whatTheyDo'
    );
  }

  // reading the website again failed: back to the details saved before
  @Post('/keep')
  keepSaved(
    @GetOrgFromRequest() org: Organization,
    @Body() body: KeepSavedProfileDto
  ) {
    return this._businessProfileService.keepSaved(org.id, body.context);
  }

  @Put('/fields/:key')
  async updateField(
    @GetOrgFromRequest() org: Organization,
    @Param('key') key: string,
    @Body() body: UpdateProfileFieldDto
  ) {
    if (!isProfileFieldKey(key)) {
      throw new HttpException('Unknown field', 400);
    }
    return this._businessProfileService.updateField(
      org.id,
      key,
      body.values,
      body.context
    );
  }
}
