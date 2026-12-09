// OURS: the "Use Kanosena in Claude" screen, under /ours/connector: the
// connector's address, the apps connected, and the posts an assistant saved
// that wait for approval. The organisation and person always come from the
// signed-in session. Everything but the overview answers 404 unless
// OURS_MCP_CONNECTOR=true; the overview says it is off.
import { Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { ConnectorService } from '@gitroom/nestjs-libraries/ours/connector/connector.service';

@ApiTags('Assistant connector')
@Controller('/ours/connector')
export class ConnectorController {
  constructor(private _connectorService: ConnectorService) {}

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this._connectorService.overview(org.id, user.id);
  }

  // Schedules the saved post at the time it was saved with.
  @Post('/posts/:group/approve')
  approve(@GetOrgFromRequest() org: Organization, @Param('group') group: string) {
    return this._connectorService.approve(org.id, group);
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
