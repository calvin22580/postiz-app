// OURS (2026-12-27): the link page, under /ours/link-page. The organisation
// always comes from the signed-in session. Everything answers 404 unless
// OURS_LINK_PAGE=true, except the status, which says it is off.
import { Body, Controller, Get, Param, Put, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { Response } from 'express';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { canManagePlan } from '@gitroom/backend/ours/plan.controller';
import { LinkPageDownDto, LinkPageDto } from '@gitroom/nestjs-libraries/ours/link-page/dtos/link.page.dto';
import { LinkPageService } from '@gitroom/nestjs-libraries/ours/link-page/link.page.service';

// The page speaks for the business, so a member sees it but only an admin
// changes it.
@ApiTags('Link page')
@Controller('/ours/link-page')
export class LinkPageController {
  constructor(private _linkPageService: LinkPageService) {}

  @Get('/status')
  status() {
    return this._linkPageService.status();
  }

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization) {
    return this._linkPageService.overview(org.id, canManagePlan(org));
  }

  @Get('/posts')
  posts(@GetOrgFromRequest() org: Organization, @Query('channel') channel?: string) {
    return this._linkPageService.posts(org.id, channel ? String(channel) : null);
  }

  @Put('/')
  save(@GetOrgFromRequest() org: Organization, @Body() body: LinkPageDto) {
    return this._linkPageService.save(org.id, canManagePlan(org), body);
  }

  @Put('/down')
  takeDown(@GetOrgFromRequest() org: Organization, @Body() body: LinkPageDownDto) {
    return this._linkPageService.takeDown(org.id, canManagePlan(org), body.organizationId);
  }
}

// No sign-in: what anyone who opens the page's address gets. We save nothing
// about them; Cloudflare's log of requests keeps their address for 7 days.
@ApiTags('Link page')
@Controller('/ours/l')
export class PublicLinkPageController {
  constructor(private _linkPageService: LinkPageService) {}

  @Get('/:name')
  visit(@Param('name') name: string) {
    return this._linkPageService.visit(name);
  }

  @Get('/:name/logo')
  async logo(@Param('name') name: string, @Res() res: Response) {
    const png = await this._linkPageService.logo(name);
    res.setHeader('Content-Type', 'image/png');
    // its address changes with the logo
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(png);
  }
}
