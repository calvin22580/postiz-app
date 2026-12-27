// OURS: photo touch-up endpoints, under /ours/photos. The organisation
// always comes from the signed-in session. Everything answers 404 unless
// OURS_PHOTO_EDITS=true, except the overview, which says it is off.
import { Body, Controller, Delete, Get, Param, Post, Put, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { Response } from 'express';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { PhotoService } from '@gitroom/nestjs-libraries/ours/photos/photo.service';
import { AdvertService } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.service';
import {
  PhotoAdvertDto,
  PhotoCopyDto,
  PhotoEditDto,
  PhotoUploadDto,
  PhotoVersionDto,
  PhotoWordsDto,
} from '@gitroom/nestjs-libraries/ours/photos/dtos/photo.dto';

@ApiTags('Photos')
@Controller('/ours/photos')
export class PhotosController {
  constructor(private _photoService: PhotoService, private _advertService: AdvertService) {}

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization) {
    return this._photoService.overview(org.id);
  }

  @Post('/')
  upload(@GetOrgFromRequest() org: Organization, @Body() body: PhotoUploadDto) {
    return this._photoService.upload(org.id, body.dataUrl, body.organizationId);
  }

  // starts a touch-up in the background; the screen polls the overview
  @Post('/:id/edit')
  edit(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: PhotoEditDto) {
    return this._photoService.startEdit(org.id, id, body);
  }

  // starts an advert from a photo (or makes an advert again) in the background
  @Post('/:id/advert')
  advert(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: PhotoAdvertDto) {
    return this._advertService.start(org.id, id, body);
  }

  // which version posts get: the touch-up or the original
  @Put('/:id/version')
  choose(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: PhotoVersionDto) {
    return this._photoService.choose(org.id, id, body.version);
  }

  // the owner's words and logo over the photo, drawn by us (no AI)
  @Put('/:id/words')
  setWords(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: PhotoWordsDto) {
    return this._photoService.setWords(org.id, id, body);
  }

  // the photo as posts would show it, in the media library, for a post in the
  // calendar
  @Post('/:id/copy')
  copy(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: PhotoCopyDto) {
    return this._photoService.copyForPost(org.id, id, body.version);
  }

  // the photo as posts would show it: the chosen version, words and all
  @Get('/:id/image')
  async image(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Res() res: Response) {
    const jpeg = await this._photoService.postImage(org.id, id);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(jpeg);
  }

  @Delete('/:id')
  remove(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._photoService.remove(org.id, id);
  }
}
