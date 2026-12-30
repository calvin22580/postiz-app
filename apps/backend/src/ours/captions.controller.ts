// OURS: caption endpoints, under /ours/captions.
// The organisation always comes from the signed-in session.
import { Body, Controller, Get, Param, Post, Put, Res } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { CaptionService } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import {
  ApproveCaptionDto,
  EditCaptionDto,
  RejectReasonDto,
  RewriteCaptionDto,
  WriteCaptionsDto,
} from '@gitroom/nestjs-libraries/ours/captions/dtos/caption.dto';
import { GraphicLayoutDto } from '@gitroom/nestjs-libraries/ours/graphics/dtos/brand.kit.dto';
import { CaptionPhotoDto } from '@gitroom/nestjs-libraries/ours/photos/dtos/photo.dto';

@ApiTags('Captions')
@Controller('/ours/captions')
export class CaptionsController {
  constructor(private _captionService: CaptionService) {}

  // the week, and which business it belongs to
  @Get('/')
  getWeek(@GetOrgFromRequest() org: Organization) {
    return this._captionService.getWeekForScreen(org.id);
  }

  // the screen sends the business it was showing: nothing starts when the
  // session has moved to another business since
  @Post('/write')
  write(@GetOrgFromRequest() org: Organization, @Body() body: WriteCaptionsDto) {
    return this._captionService.startWritingFromScreen(org.id, body.organizationId);
  }

  @Get('/channels')
  async getChannels(@GetOrgFromRequest() org: Organization) {
    // Like the week, identify the session's business in case another tab switched it.
    return { organizationId: org.id, ...(await this._captionService.getChannels(org.id)) };
  }

  // approving creates a post, so it counts towards the plan's monthly posts.
  // Only the version of the post the owner saw is approved (QA R11-003).
  @Post('/:id/approve')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  approve(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: ApproveCaptionDto
  ) {
    return this._captionService.approve(
      org.id,
      id,
      body.integrationId,
      body.choice,
      body.version,
      body.batch,
      body.photoVersion
    );
  }

  // a preview of the caption's graphic, drawn from the current profile and
  // brand kit, or of the owner's photo when one was chosen
  @Get('/:id/graphic')
  async getGraphic(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Res() res: Response
  ) {
    const { image, mime } = await this._captionService.getGraphic(org.id, id);
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(image);
  }

  // photo touch-ups: one of the owner's photos instead of the graphic
  @Put('/:id/photo')
  setPhoto(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: CaptionPhotoDto
  ) {
    return this._captionService.setPhoto(org.id, id, body.photoId);
  }

  @Put('/:id/graphic')
  setGraphicLayout(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: GraphicLayoutDto
  ) {
    return this._captionService.setGraphicLayout(org.id, id, body.layout);
  }

  // Milestone 5: review. Edit, reject, bring back and rewrite only apply to
  // a caption that is still waiting for approval (or rejected, to restore).
  // An edit is saved only over the version the editor opened (QA R13-001).
  @Put('/:id/text')
  editText(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: EditCaptionDto
  ) {
    return this._captionService.editText(org.id, id, body.text, body.version);
  }

  @Post('/:id/reject')
  reject(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._captionService.reject(org.id, id);
  }

  // a yes to a month's post that only goes on the calendar once the owner's
  // paid plan has started, taken back
  @Post('/:id/take-back')
  takeBack(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._captionService.takeBackYes(org.id, id);
  }

  // Content engine E1: the owner's optional reason, after rejecting
  @Put('/:id/reject-reason')
  rejectReason(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: RejectReasonDto
  ) {
    return this._captionService.setRejectReason(org.id, id, body.reason);
  }

  @Post('/:id/restore')
  restore(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._captionService.restore(org.id, id);
  }

  @Post('/:id/keep-previous')
  keepPrevious(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._captionService.keepPrevious(org.id, id);
  }

  @Post('/:id/rewrite')
  rewrite(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: RewriteCaptionDto
  ) {
    return this._captionService.rewrite(org.id, id, body.note);
  }
}
