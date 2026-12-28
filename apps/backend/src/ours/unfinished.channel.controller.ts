// OURS (2026-12-24): removing a channel nobody finished connecting, for anyone
// in the business. The business always comes from the signed-in session.
import { Controller, Delete, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { UnfinishedChannelService } from '@gitroom/nestjs-libraries/ours/channels/unfinished.channel.service';

@ApiTags('Channels')
@Controller('/ours/unfinished-channels')
export class UnfinishedChannelController {
  constructor(private _service: UnfinishedChannelService) {}

  @Delete('/:id')
  remove(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._service.remove(org.id, id);
  }
}
