// OURS: campaign endpoints ("Promote something"), under /ours/campaigns. The
// organisation always comes from the signed-in session. Everything answers
// 404 unless OURS_CAMPAIGNS=true, except the status, which says it is off. A
// campaign's posts are approved, edited and rejected at /ours/captions.
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { CampaignService } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.service';
import { StartCampaignDto } from '@gitroom/nestjs-libraries/ours/campaigns/dtos/campaign.dto';

@ApiTags('Campaigns')
@Controller('/ours/campaigns')
export class CampaignsController {
  constructor(private _campaignService: CampaignService) {}

  @Get('/status')
  status() {
    return this._campaignService.status();
  }

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization) {
    return this._campaignService.overview(org.id);
  }

  @Post('/')
  start(@GetOrgFromRequest() org: Organization, @Body() body: StartCampaignDto) {
    const { organizationId, ...brief } = body;
    return this._campaignService.start(org.id, organizationId, brief);
  }

  @Get('/:id')
  getCampaign(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._campaignService.getCampaign(org.id, id);
  }
}
