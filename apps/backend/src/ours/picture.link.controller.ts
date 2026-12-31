// OURS (2026-12-27): pictures from a web link, under /ours/picture-link. The
// organisation always comes from the signed-in session. Adding answers 404
// unless OURS_PICTURE_LINKS=true; the status says whether it is on.
import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { PictureLinkDto } from '@gitroom/nestjs-libraries/ours/media/dtos/picture.link.dto';
import { PictureLinkService } from '@gitroom/nestjs-libraries/ours/media/picture.link.service';

@ApiTags('Pictures from a link')
@Controller('/ours/picture-link')
export class PictureLinkController {
  constructor(private _pictureLinkService: PictureLinkService) {}

  @Get('/status')
  status() {
    return this._pictureLinkService.status();
  }

  @Post('/')
  add(@GetOrgFromRequest() org: Organization, @Body() body: PictureLinkDto) {
    return this._pictureLinkService.add(org.id, body);
  }
}
