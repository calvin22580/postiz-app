// OURS (2026-12-21): Autumn tells us here when a workspace's plan or
// allowances change (OURS_BILLING_MODE=autumn, step 6). Not behind sign-in:
// every delivery is checked against OURS_AUTUMN_WEBHOOK_SECRET first.
import { Controller, Headers, HttpCode, Post, RawBodyRequest, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { AutumnWebhooks } from '@gitroom/nestjs-libraries/ours/plans/autumn/webhooks';

@ApiTags('Autumn')
@Controller('/ours/autumn')
export class AutumnWebhookController {
  constructor(private _webhooks: AutumnWebhooks) {}

  @Post('/webhook')
  @HttpCode(200)
  async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response
  ) {
    const status = await this._webhooks.receive(req.rawBody, headers);
    // anything but 2xx makes Autumn send the event again later
    res.status(status);
    return { received: status === 200 };
  }
}
