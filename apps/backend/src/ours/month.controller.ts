// OURS: hands-off month endpoints, under /ours/month. Its posts are caption
// drafts: they are edited, turned down, approved and previewed through
// /ours/captions/:id. The organisation always comes from the signed-in
// session. Nothing here works unless OURS_MONTH=true, except the month
// itself, which says it is off.
import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { MonthService } from '@gitroom/nestjs-libraries/ours/month/month.service';
import { MonthNewsDto, WriteMonthDto } from '@gitroom/nestjs-libraries/ours/month/dtos/month.dto';

@ApiTags('Month')
@Controller('/ours/month')
export class MonthController {
  constructor(private _monthService: MonthService) {}

  @Get('/')
  getMonth(@GetOrgFromRequest() org: Organization, @Query('month') month?: string) {
    return this._monthService.getMonth(org.id, typeof month === 'string' ? month : undefined);
  }

  // the screen sends the business it was showing: nothing starts when the
  // session has moved to another business since
  @Post('/write')
  write(@GetOrgFromRequest() org: Organization, @Body() body: WriteMonthDto) {
    return this._monthService.startWriting(org.id, body.organizationId, body.platforms);
  }

  // something that happened since: a post about it, and any it makes wrong
  @Post('/news')
  addNews(@GetOrgFromRequest() org: Organization, @Body() body: MonthNewsDto) {
    return this._monthService.addNews(org.id, body.organizationId, body.monthId, body.text);
  }

  // a post's finished video; its still picture is /ours/captions/:id/graphic
  @Get('/posts/:id/video')
  async getVideo(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Res() res: Response) {
    const video = await this._monthService.getVideo(org.id, id);
    res.setHeader('Cache-Control', 'private, no-store');
    if (!video) {
      // still being made: ask again
      res.status(202).end();
      return;
    }
    res.setHeader('Content-Type', video.mime);
    res.send(video.image);
  }
}
