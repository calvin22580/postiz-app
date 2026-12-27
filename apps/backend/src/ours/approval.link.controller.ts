// OURS (2026-12-24): approving a week's posts by a link (ours/docs/approval-links.md).
import { Body, Controller, createParamDecorator, ExecutionContext, Get, HttpCode, Param, Post, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Organization, OursApprovalLink, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import { AuthorizationActions, Sections } from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { ApprovalLinkService } from '@gitroom/nestjs-libraries/ours/approval-links/approval.link.service';
import {
  ApprovalLinkDto, ApproveSharedDto, AskForChangeDto, CreateApprovalLinkDto, ShareAgainDto, SharedPictureDto,
} from '@gitroom/nestjs-libraries/ours/approval-links/dtos/approval.link.dto';

// The signed-in user's role in this organisation is users[0], as in
// plan.controller.ts. Handing approval to someone else is for whoever runs it.
const canManage = (org: Organization) =>
  // @ts-ignore
  ['SUPERADMIN', 'ADMIN'].includes(org?.users?.[0]?.role);

@ApiTags('Approval links')
@Controller('/ours/approval-links')
export class ApprovalLinksController {
  constructor(private _approvalLinkService: ApprovalLinkService) {}

  @Get('/')
  getLinks(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this._approvalLinkService.overview(org.id, canManage(org), user.id);
  }

  @Post('/')
  create(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Body() body: CreateApprovalLinkDto) {
    return this._approvalLinkService.create(org.id, canManage(org), user.id, body);
  }

  @Post('/:id/share')
  shareAgain(
    @GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Param('id') id: string, @Body() body: ShareAgainDto
  ) {
    return this._approvalLinkService.shareAgain(org.id, canManage(org), user.id, id, body);
  }

  @Post('/:id/stop')
  stop(
    @GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Param('id') id: string, @Body() body: ApprovalLinkDto
  ) {
    return this._approvalLinkService.stop(org.id, canManage(org), user.id, id, body.organizationId);
  }
}

// set by approval.link.middleware.ts
const GetApprovalLink = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): OursApprovalLink => ctx.switchToHttp().getRequest().approvalLink
);

// No sign-in: ApprovalLinkMiddleware checks the link and its code first. Only
// POST, so nothing here can be reached by opening an address. Each address
// takes 300 requests an hour from one network: a full week opened a few times.
@ApiTags('Approval links')
@UseGuards(ThrottlerRealIpGuard)
@Throttle({ default: { limit: 300, ttl: 3600000 } })
@Controller('/ours/approve-by-link')
export class ApproveByLinkController {
  constructor(private _approvalLinkService: ApprovalLinkService) {}

  @Post('/open')
  @HttpCode(200)
  open(@GetApprovalLink() link: OursApprovalLink, @GetOrgFromRequest() org: Organization) {
    return this._approvalLinkService.view(link, org.name);
  }

  @Post('/picture')
  @HttpCode(200)
  async picture(@GetApprovalLink() link: OursApprovalLink, @Body() body: SharedPictureDto, @Res() res: Response) {
    const { image, mime } = await this._approvalLinkService.picture(link, body.id);
    res.setHeader('Content-Type', mime);
    res.send(image);
  }

  // the same plan check as approving in the app (captions.controller.ts)
  @Post('/approve')
  @HttpCode(200)
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  approve(
    @GetApprovalLink() link: OursApprovalLink, @GetOrgFromRequest() org: Organization, @Body() body: ApproveSharedDto
  ) {
    return this._approvalLinkService.approve(link, org.name, body);
  }

  @Post('/change')
  @HttpCode(200)
  askForChange(
    @GetApprovalLink() link: OursApprovalLink, @GetOrgFromRequest() org: Organization, @Body() body: AskForChangeDto
  ) {
    return this._approvalLinkService.askForChange(link, org.name, body);
  }
}
