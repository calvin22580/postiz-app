// OURS: plan and usage (Milestone 7), under /ours/plan.
// The organisation always comes from the signed-in session.
import { Body, Controller, Get, HttpException, Post, Put, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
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

// OURS (2026-12-19): the visitor's country, as Cloudflare's Worker passes it
// on (ours/deploy/cloudflare/src/index.ts). Only picks a currency to offer.
const visitorCountry = (request?: Request) => {
  const country = request?.headers['cf-ipcountry'];
  return typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : undefined;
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
  getOverview(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user?: User,
    @Req() request?: Request
  ) {
    const auth = request?.cookies?.auth || request?.headers.auth;
    return this._planService.overview(signedInOrgId(org), canManagePlan(org),
      user?.id && typeof auth === 'string' ? { ownerId: user.id, auth } : undefined, visitorCountry(request));
  }

  @Post('/autumn/trial')
  startAutumnTrial(@GetOrgFromRequest() org: Organization) {
    return this._planService.startAutumnTrial(signedInOrgId(org), canManagePlan(org));
  }

  // A test tab left open across a restart must never reach ordinary checkout.
  @Put('/autumn')
  async changeAutumnPlan(@GetOrgFromRequest() org: Organization, @Body() body: ChangePlanDto) {
    const orgId = signedInOrgId(org);
    if (!autumnSandboxMode()) throw new HttpException('Not found', 404);
    return this._planService.changePlan(orgId, body.plan, canManagePlan(org));
  }

  // Stripe's billing page: card details, invoices and cancelling
  @Get('/billing')
  manageBilling(@GetOrgFromRequest() org: Organization) {
    return this._planService.manageBilling(signedInOrgId(org), canManagePlan(org));
  }

  // Recovery never falls through to a purchase, even outside the fixture.
  @Put('/recover')
  recoverCheckout(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: ChangePlanDto,
    @Req() request: Request
  ) {
    const auth = request.cookies?.auth || request.headers.auth;
    return this._planService.recoverOwnerCheckout(signedInOrgId(org), body.plan, canManagePlan(org), {
      ownerId: user?.id, auth: typeof auth === 'string' ? auth : '', revision: body.approvalRevision,
    });
  }

  @Put('/')
  async changePlan(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: ChangePlanDto,
    @Req() request?: Request
  ) {
    const orgId = signedInOrgId(org);
    if (autumnSandboxMode()) {
      throw new HttpException('Billing has changed. Refresh the page before choosing a plan.', 409);
    }
    // the signed-in admin's email goes on the payment customer, so receipts
    // go to the account and not to whatever is typed at checkout
    const auth = request?.cookies?.auth || request?.headers.auth;
    return this._planService.changePlan(orgId, body.plan, canManagePlan(org), user?.email,
      body.approvalRevision === undefined ? undefined : {
        ownerId: user?.id, auth: typeof auth === 'string' ? auth : '', revision: body.approvalRevision,
      }, { country: visitorCountry(request), currency: body.currency, monthlyPence: body.monthlyPence });
  }
}
