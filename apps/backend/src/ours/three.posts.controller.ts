// OURS (2026-12-27): the free "three posts" page. The public routes are
// registered only while it is on; an owner's own posts are always theirs to read.
import {
  BadRequestException, Body, Controller, Get, Header, HttpCode, Post, Req, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { Request } from 'express';
import { RealIP } from 'nestjs-real-ip';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { ThreePostsPhotosDto, ThreePostsStartDto, ThreePostsTokenDto } from '@gitroom/nestjs-libraries/ours/three-posts/three.posts.dto';
import { ThreePostsService } from '@gitroom/nestjs-libraries/ours/three-posts/three.posts.service';
import { THREE_POSTS_PHOTO_BYTES, THREE_POSTS_PHOTOS } from '@gitroom/helpers/ours/three.posts';
import { checkRequest } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { trialSourceOf } from '@gitroom/backend/ours/trial-signup/trial.signup.controller';

@ApiTags('Three posts')
@Controller('/ours/three-posts')
export class ThreePostsController {
  constructor(private _service: ThreePostsService) {}

  @Post('/')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  start(@Req() req: Request, @Body() body: ThreePostsStartDto, @RealIP() ip: string) {
    checkRequest(req, ['website', 'mine', 'check']);
    return this._service.start(body, trialSourceOf(req, ip));
  }

  // Held in memory and never written down: only the page's own small copies
  // fit, and they are gone once the posts are written.
  @Post('/photos')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(
    FilesInterceptor('photos', THREE_POSTS_PHOTOS, {
      limits: { fileSize: THREE_POSTS_PHOTO_BYTES, files: THREE_POSTS_PHOTOS, fields: 3, fieldSize: 4096 },
    })
  )
  startPhotos(
    @Req() req: Request, @Body() body: ThreePostsPhotosDto, @UploadedFiles() photos: Express.Multer.File[] | undefined, @RealIP() ip: string
  ) {
    if (req.headers.origin !== process.env.FRONTEND_URL || Object.keys(req.query).length) throw new BadRequestException();
    return this._service.startPhotos(body, (photos || []).map(({ buffer }) => buffer), trialSourceOf(req, ip));
  }

  // The token stays out of the address, so it is never in a log.
  @Post('/status')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  status(@Req() req: Request, @Body() body: ThreePostsTokenDto) {
    checkRequest(req, ['token']);
    return this._service.status(body.token);
  }
}

@ApiTags('Three posts')
@Controller('/ours/my-three-posts')
export class MyThreePostsController {
  constructor(private _service: ThreePostsService) {}

  @Get('/')
  mine(@GetOrgFromRequest() org: Organization) {
    return this._service.ofBusiness(org.id);
  }
}
