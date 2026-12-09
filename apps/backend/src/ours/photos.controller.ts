// OURS: photo touch-up endpoints, under /ours/photos. The organisation
// always comes from the signed-in session. Everything answers 404 unless
// OURS_PHOTO_EDITS=true, except the overview, which says it is off.
import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { PhotoService } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import {
  PhotoEditDto,
  PhotoUploadDto,
  PhotoVersionDto,
} from '@gitroom/nestjs-libraries/ours/photos/dtos/photo.dto';

@ApiTags('Photos')
@Controller('/ours/photos')
export class PhotosController {
  constructor(private _photoService: PhotoService) {}

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization) {
    return this._photoService.overview(org.id);
  }

  @Post('/')
  upload(@GetOrgFromRequest() org: Organization, @Body() body: PhotoUploadDto) {
    return this._photoService.upload(org.id, body.dataUrl);
  }

  // starts a touch-up in the background; the screen polls the overview
  @Post('/:id/edit')
  edit(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: PhotoEditDto) {
    return this._photoService.startEdit(org.id, id, body);
  }

  // which version posts get: the touch-up or the original
  @Put('/:id/version')
  choose(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: PhotoVersionDto) {
    return this._photoService.choose(org.id, id, body.version);
  }

  @Delete('/:id')
  remove(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._photoService.remove(org.id, id);
  }
}
