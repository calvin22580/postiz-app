// OURS: plan and usage (Milestone 7), under /ours/plan.
// The organisation always comes from the signed-in session.
import { Body, Controller, Get, HttpException, Post, Put, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { BuyCreditsDto, ChangePlanDto, CreditCapDto, MovePlanDto, QuoteMoveDto, StartSubscriptionDto } from '@gitroom/nestjs-libraries/ours/plans/dtos/plan.dto';
import { autumnMode, autumnSandboxMode } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { AutumnSubscription } from '@gitroom/nestjs-libraries/ours/plans/autumn/subscription';
import { CreditTopUps } from '@gitroom/nestjs-libraries/ours/credits/credit.top.ups';

const signedInOrgId = (org: Organization) => {
  if (!org?.id) throw new UnauthorizedException();
  return org.id;
};

// OURS (2026-12-19): the visitor's country, as Cloudflare's Worker passes it
// on (ours/deploy/cloudflare/src/index.ts). Only picks a currency to
// offer, or the country already chosen on the plan screen.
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
  constructor(private _planService: PlanService, private _subscription: AutumnSubscription, private _topUps: CreditTopUps) {}

  // OURS (2026-12-20): billing through Autumn (OURS_BILLING_MODE=autumn).
  // The plan screen asks here first; any other mode keeps the screen above.
  @Get('/subscription')
  getSubscription(@GetOrgFromRequest() org: Organization, @Req() request?: Request) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) return { mode: 'other' as const };
    return this._subscription.overview(orgId, canManagePlan(org), visitorCountry(request));
  }

  @Post('/subscription/start')
  startSubscription(@GetOrgFromRequest() org: Organization, @Body() body: StartSubscriptionDto) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) throw new HttpException('Not found', 404);
    return this._subscription.start(orgId, canManagePlan(org), body.paysWith, body.trial, body.country, body.dates, body.plan);
  }

  @Post('/subscription/cancel')
  cancelSubscription(@GetOrgFromRequest() org: Organization) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) throw new HttpException('Not found', 404);
    return this._subscription.cancel(orgId, canManagePlan(org));
  }

  // OURS (2026-12-24): moving to another plan: what it costs, doing it, and
  // taking it back while it waits
  @Post('/subscription/move/quote')
  quoteMove(@GetOrgFromRequest() org: Organization, @Body() body: QuoteMoveDto) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) throw new HttpException('Not found', 404);
    return this._subscription.quoteMove(orgId, canManagePlan(org), body.plan);
  }

  @Post('/subscription/move')
  moveSubscription(@GetOrgFromRequest() org: Organization, @Body() body: MovePlanDto) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) throw new HttpException('Not found', 404);
    return this._subscription.move(orgId, canManagePlan(org), body.plan, body.paysWith, { today: body.today, on: body.on });
  }

  @Post('/subscription/stay')
  staySubscription(@GetOrgFromRequest() org: Organization) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) throw new HttpException('Not found', 404);
    return this._subscription.stay(orgId, canManagePlan(org));
  }

  // OURS (2026-12-23): within 14 days of the first payment
  @Post('/subscription/refund')
  refundSubscription(@GetOrgFromRequest() org: Organization) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) throw new HttpException('Not found', 404);
    return this._subscription.refund(orgId, canManagePlan(org));
  }

  @Post('/subscription/resume')
  resumeSubscription(@GetOrgFromRequest() org: Organization) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) throw new HttpException('Not found', 404);
    return this._subscription.resume(orgId, canManagePlan(org));
  }

  // OURS (2026-12-27): credits (ours/credits): the balance, buying more, and
  // the most that can cost in a month
  @Get('/credits')
  getCredits(@GetOrgFromRequest() org: Organization) {
    return this._topUps.overview(signedInOrgId(org), canManagePlan(org));
  }

  @Post('/subscription/credits')
  buyCredits(@GetOrgFromRequest() org: Organization, @Body() body: BuyCreditsDto) {
    const orgId = signedInOrgId(org);
    if (!autumnMode()) throw new HttpException('Not found', 404);
    return this._subscription.buyCredits(orgId, canManagePlan(org), body.pack, body.paysWith, body.organizationId);
  }

  @Put('/credits/limit')
  setCreditLimit(@GetOrgFromRequest() org: Organization, @Body() body: CreditCapDto) {
    return this._topUps.setCap(signedInOrgId(org), canManagePlan(org), body.cap, body.organizationId);
  }

  @Get('/')
  getOverview(@GetOrgFromRequest() org: Organization, @Req() request?: Request) {
    return this._planService.overview(signedInOrgId(org), canManagePlan(org), visitorCountry(request));
  }

  // OURS (2026-12-23): what the menu and our screens may offer
  @Get('/features')
  async getFeatures(@GetOrgFromRequest() org: Organization) {
    const organizationId = signedInOrgId(org);
    return { organizationId, ...(await this._planService.features(organizationId)) };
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
    const orgId = signedInOrgId(org);
    if (autumnMode()) return this._subscription.portal(orgId, canManagePlan(org));
    return this._planService.manageBilling(orgId, canManagePlan(org));
  }

  @Put('/')
  async changePlan(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: ChangePlanDto,
    @Req() request?: Request
  ) {
    const orgId = signedInOrgId(org);
    if (autumnSandboxMode() || autumnMode()) {
      throw new HttpException('Billing has changed. Refresh the page before choosing a plan.', 409);
    }
    // the signed-in admin's email goes on the payment customer, so receipts
    // go to the account and not to whatever is typed at checkout
    return this._planService.changePlan(orgId, body.plan, canManagePlan(org), user?.email,
      { country: visitorCountry(request), currency: body.currency, monthlyPence: body.monthlyPence });
  }
}
