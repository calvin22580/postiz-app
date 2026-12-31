// OURS: "How your posts did", under /ours/post-results. The organisation
// always comes from the signed-in session. Answers 404 unless
// OURS_POST_RESULTS=true, except the status, which says it is off.
import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { PostResultsDto } from '@gitroom/nestjs-libraries/ours/post-results/dtos/post.results.dto';
import { PostResultsService } from '@gitroom/nestjs-libraries/ours/post-results/post.results.service';

@ApiTags('How your posts did')
@Controller('/ours/post-results')
export class PostResultsController {
  constructor(private _postResultsService: PostResultsService) {}

  @Get('/status')
  status() {
    return this._postResultsService.status();
  }

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Query() query: PostResultsDto) {
    return this._postResultsService.overview(org.id, query, new Date(), user.timezoneName);
  }
}
