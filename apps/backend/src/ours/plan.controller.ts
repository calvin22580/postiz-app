// OURS: plan and usage (Milestone 7), under /ours/plan.
// The organisation always comes from the signed-in session.
import { Body, Controller, Get, Post, Put, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { ChangePlanDto } from '@gitroom/nestjs-libraries/ours/plans/dtos/plan.dto';
import { autumnSandboxMode } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

const signedInOrgId = (org: Organization) => {
  if (!org?.id) throw new UnauthorizedException();
  return org.id;
};

// Same rule as upstream's billing: admins manage the plan. The signed-in
// user's role in this organisation is users[0] (see users.controller.ts).
const canManagePlan = (org: Organization) =>
  // @ts-ignore
  ['ADMIN', 'SUPERADMIN'].includes(org?.users?.[0]?.role);

@ApiTags('Plan')
@Controller('/ours/plan')
export class PlanController {
  constructor(private _planService: PlanService) {}

  @Get('/')
  getOverview(@GetOrgFromRequest() org: Organization) {
    return this._planService.overview(signedInOrgId(org), canManagePlan(org));
  }

  @Post('/autumn/trial')
  startAutumnTrial(@GetOrgFromRequest() org: Organization) {
    return this._planService.startAutumnTrial(signedInOrgId(org), canManagePlan(org));
  }

  // Stripe's billing page: card details, invoices and cancelling
  @Get('/billing')
  manageBilling(@GetOrgFromRequest() org: Organization) {
    return this._planService.manageBilling(signedInOrgId(org), canManagePlan(org));
  }

  @Put('/')
  changePlan(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: ChangePlanDto
  ) {
    const orgId = signedInOrgId(org);
    if (autumnSandboxMode()) {
      return this._planService.changePlan(orgId, body.plan, canManagePlan(org));
    }
    // the signed-in admin's email goes on the payment customer, so receipts
    // go to the account and not to whatever is typed at checkout
    return this._planService.changePlan(orgId, body.plan, canManagePlan(org), user?.email);
  }
}
