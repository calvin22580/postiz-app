// OURS (2026-12-24): lets in someone with an approval link instead of an
// account. As AuthMiddleware does for a signed-in request, it puts the
// business on the request, so upstream's own plan checks (@CheckPolicies)
// apply here too. The token and code come in the body, never in the address.
import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { ApprovalLinkService } from '@gitroom/nestjs-libraries/ours/approval-links/approval.link.service';

@Injectable()
export class ApprovalLinkMiddleware implements NestMiddleware {
  constructor(private _approvalLinkService: ApprovalLinkService) {}

  async use(req: Request, res: Response, next: NextFunction) {
    res.setHeader('Cache-Control', 'private, no-store');
    const { link, org } = await this._approvalLinkService.enter(req.body?.token, req.body?.code);
    // the controllers read only their own fields from the body
    delete req.body.token;
    delete req.body.code;
    Object.assign(req, { org, approvalLink: link });
    next();
  }
}
