// OURS: "What this brought you", under /ours/brought. The organisation and
// the owner always come from the signed-in session. Everything answers 404
// unless OURS_WHAT_IT_BROUGHT=true, except the status, which says it is off.
import { Body, Controller, Get, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { Request, Response } from 'express';
import { trialSourceOf } from '@gitroom/backend/ours/trial-signup/trial.signup.controller';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { BroughtService } from '@gitroom/nestjs-libraries/ours/brought/brought.service';
import { CountedLinkDto, LinkAddressDto, MonthAnswerDto } from '@gitroom/nestjs-libraries/ours/brought/dtos/brought.dto';

// The signed-in user's role in this organisation is users[0], as in
// plan.controller.ts.
const isOwner = (org: Organization) =>
  // @ts-ignore
  org?.users?.[0]?.role === 'SUPERADMIN';

@ApiTags('What this brought you')
@Controller('/ours/brought')
export class BroughtController {
  constructor(private _broughtService: BroughtService) {}

  @Get('/status')
  status() {
    return this._broughtService.status();
  }

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization, @Query('month') month?: string) {
    return this._broughtService.overview(org.id, isOwner(org), month ? String(month) : undefined);
  }

  @Post('/answer')
  answer(@GetOrgFromRequest() org: Organization, @Body() body: MonthAnswerDto) {
    return this._broughtService.answer(org.id, isOwner(org), body.organizationId, body.month, body.answer, body.note);
  }

  @Post('/links')
  addLink(@GetOrgFromRequest() org: Organization, @Body() body: CountedLinkDto) {
    return this._broughtService.addLink(org.id, body.organizationId, body.label, body.url);
  }

  @Put('/links/:id')
  changeLink(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Body() body: LinkAddressDto) {
    return this._broughtService.changeLink(org.id, body.organizationId, id, body.url);
  }
}

const GONE = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>This link doesn’t work any more</title></head><body style="font:18px/1.5 system-ui,sans-serif;max-width:32em;margin:20vh auto;padding:0 24px">
<h1 style="font-size:24px">This link doesn’t work any more</h1><p>Try searching for the business by name instead.</p></body></html>`;

// No sign-in: anyone who taps a counted link. No cookie is set and nothing
// about them is kept. Stays on while the page is off, because the links are
// already in owners' posts and emails.
@ApiTags('What this brought you')
@Controller('/ours/go')
export class CountedLinkController {
  constructor(private _broughtService: BroughtService) {}

  @Get('/:code')
  async open(@Param('code') code: string, @Req() req: Request, @Res() res: Response) {
    const page = await this._broughtService.open(code, {
      method: req.method,
      userAgent: req.get('user-agent'),
      purposes: ['purpose', 'x-purpose', 'sec-purpose', 'x-moz'].map((name) => req.get(name)),
      source: trialSourceOf(req, req.ip),
    });
    // every click has to reach us to be counted, and search engines should
    // list the owner's page, not this address
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    if (!page) return res.status(404).type('html').send(GONE);
    return res.redirect(302, page);
  }
}
