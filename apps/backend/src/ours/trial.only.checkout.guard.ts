// OURS: opt-in trial-only checkout switch (OURS_TRIAL_ONLY=true). Registered
// as a global guard in ours.module.ts so no upstream file changes. Stops new
// in-app plan upgrades and direct POST checkout routes before the controller
// runs or calls any payment provider. Signed webhooks, billing management
// URL/invoices, cancellation and plan grants stay open.
import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { autumnMode, autumnSandboxMode, schedulerRequested, trialOnlyMode } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { PLAN_LIMIT_STATUS, TRIAL_ONLY_CHECKOUT_MESSAGE } from '@gitroom/nestjs-libraries/ours/plans/plan.service';

const BLOCKED_UPSTREAM_BILLING_POST_PATHS = new Set([
  '/subscribe',
  '/embedded',
  '/finish-trial',
  '/prorate',
]);

const normalizePath = (value: unknown) =>
  typeof value === 'string' ? `/${value.replace(/^\/+|\/+$/g, '')}` : '';

@Injectable()
export class TrialOnlyCheckoutGuard implements CanActivate {
  constructor(private _reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const sandbox = autumnSandboxMode();
    // OURS (2026-12-17): never route scheduler purchases through upstream checkout.
    // OURS (2026-12-21): nor while Autumn bills: it sells Standard itself.
    if ((!sandbox && !trialOnlyMode() && !schedulerRequested() && !autumnMode()) || context.getType() !== 'http') {
      return true;
    }
    const controllerPath = normalizePath(this._reflector.get(PATH_METADATA, context.getClass()));
    const handlerPath = normalizePath(this._reflector.get(PATH_METADATA, context.getHandler()));
    if (sandbox) {
      // Other billing entry points bypass PlanService. Account deletion and
      // switching login emails also call the upstream payment provider.
      if (
        ['/billing', '/payment', '/stripe', '/ours/stripe', '/auth/trial'].includes(controllerPath) ||
        (controllerPath === '/public' && handlerPath === '/modify-subscription') ||
        // OURS (2026-12-19): upstream's deletion link closes accounts the same way.
        (controllerPath === '/user' && ['/delete-account', '/delete-account-link', '/switch'].includes(handlerPath))
      ) {
        throw new HttpException('Billing is unavailable in the test workspace.', PLAN_LIMIT_STATUS);
      }
      if (!trialOnlyMode()) return true;
    }
    const request: Request = context.switchToHttp().getRequest();
    const method = request.method?.toUpperCase();

    // OURS (2026-12-20): Autumn's checkout and card saving (subscription/start).
    if (trialOnlyMode() && controllerPath === '/ours/plan' &&
      ((method === 'PUT' && handlerPath === '/') || (method === 'POST' && handlerPath === '/subscription/start'))) {
      throw new HttpException(TRIAL_ONLY_CHECKOUT_MESSAGE, PLAN_LIMIT_STATUS);
    }
    if (
      controllerPath === '/billing' &&
      method === 'POST' &&
      BLOCKED_UPSTREAM_BILLING_POST_PATHS.has(handlerPath)
    ) {
      throw new HttpException(TRIAL_ONLY_CHECKOUT_MESSAGE, PLAN_LIMIT_STATUS);
    }
    return true;
  }
}
