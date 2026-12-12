// OURS (2026-12-12): the signed-in assistant screen and connected apps.
// Only the calendar editor can schedule an assistant draft.
import { Controller, Delete, Get, GoneException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { ConnectorService } from '@gitroom/nestjs-libraries/ours/connector/connector.service';

@ApiTags('Assistant connector')
@Controller('/ours/connector')
export class ConnectorController {
  constructor(private _connectorService: ConnectorService) {}

  @Get('/status')
  status(@GetOrgFromRequest() org: Organization) {
    const status = this._connectorService.status();
    // Consent needs only the signed-in organisation. Never send the raw
    // organisation, the user record or a list of other businesses.
    if (!status.on || !org?.id || !org.name?.trim()) return status;
    return { ...status, workspace: { id: org.id, name: org.name } };
  }

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this._connectorService.overview(org.id, user.id);
  }

  // Old pages may still send this request. Never look up the draft or
  // check scheduling allowances, even when the connector is switched off.
  @Post('/posts/:group/approve')
  approve(): never {
    throw new GoneException(
      'Quick approval is no longer available. Open the draft in the calendar editor to review and schedule it.'
    );
  }

  @Delete('/posts/:group')
  deleteWaiting(@GetOrgFromRequest() org: Organization, @Param('group') group: string) {
    return this._connectorService.deleteWaiting(org.id, group);
  }

  @Delete('/connections/:id')
  disconnect(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string
  ) {
    return this._connectorService.disconnect(org.id, user.id, id);
  }
}
