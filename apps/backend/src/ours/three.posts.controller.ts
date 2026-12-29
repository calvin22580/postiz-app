// OURS (2026-12-27): the free "three posts" page. The public routes are
// registered only while it is on; an owner's own posts are always theirs to read.
import {
  BadRequestException, Body, CanActivate, Controller, ExecutionContext, Get, Header, HttpCode, Injectable, PayloadTooLargeException, Post, Req, Res, UploadedFiles,
  UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { Request, Response } from 'express';
import { RealIP } from 'nestjs-real-ip';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import {
  ThreePostsPhotosDto, ThreePostsSavedDto, ThreePostsStartDto, ThreePostsTokenDto,
} from '@gitroom/nestjs-libraries/ours/three-posts/three.posts.dto';
import { ThreePostsService } from '@gitroom/nestjs-libraries/ours/three-posts/three.posts.service';
import { THREE_POSTS_PHOTO_BYTES, THREE_POSTS_PHOTOS } from '@gitroom/helpers/ours/three.posts';
import { checkRequest } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { trialSourceOf } from '@gitroom/backend/ours/trial-signup/trial.signup.controller';

// Room for the photos and the few words beside them.
const MOST_BYTES = THREE_POSTS_PHOTOS * THREE_POSTS_PHOTO_BYTES + 64 * 1024;
// An upload holds one of a few places, so a slow one is cut off.
export const UPLOAD_MS = 60_000;

// Before any of the upload is read: a guard comes before the interceptor that
// takes the photos in. However the request ends, its place is given back.
@Injectable()
export class ThreePostsUploadGuard implements CanActivate {
  constructor(private _service: ThreePostsService) {}

  async canActivate(context: ExecutionContext) {
    const req: Request = context.switchToHttp().getRequest();
    const res: Response = context.switchToHttp().getResponse();
    const bytes = Number(req.headers['content-length']);
    if (req.headers.origin !== process.env.FRONTEND_URL || Object.keys(req.query).length || !bytes) throw new BadRequestException();
    if (bytes > MOST_BYTES) throw new PayloadTooLargeException();
    let gone = false;
    res.once('close', () => (gone = true));
    const giveBack = await this._service.mayUpload(trialSourceOf(req, req.ip));
    const slow = setTimeout(() => {
      req.destroy();
      giveBack();
    }, UPLOAD_MS);
    res.locals.giveBack = () => {
      clearTimeout(slow);
      giveBack();
    };
    res.once('close', res.locals.giveBack);
    if (gone) res.locals.giveBack();
    return !gone;
  }
}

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

  // Held in memory and never stored: only the page's own small copies fit,
  // and they are gone once the posts are written.
  @Post('/photos')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThreePostsUploadGuard)
  @UseInterceptors(
    FilesInterceptor('photos', THREE_POSTS_PHOTOS, {
      limits: { fileSize: THREE_POSTS_PHOTO_BYTES, files: THREE_POSTS_PHOTOS, fields: 3, fieldSize: 4096 },
    })
  )
  startPhotos(
    @Body() body: ThreePostsPhotosDto, @UploadedFiles() photos: Express.Multer.File[] | undefined,
    @Res({ passthrough: true }) res: Response
  ) {
    return this._service.startPhotos(body, (photos || []).map(({ buffer }) => buffer), res.locals.giveBack);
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

  @Post('/saved')
  @HttpCode(200)
  async saved(@GetOrgFromRequest() org: Organization, @Body() body: ThreePostsSavedDto) {
    await this._service.saved(org.id, body.post);
    return { saved: true };
  }
}
