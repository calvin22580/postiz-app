// OURS (2026-12-21): counts for the operator's alerts. Not behind sign-in, and
// not for visitors: our Cloudflare Worker asks from inside and answers "not
// found" for this path outside (ours/deploy/cloudflare/src/hidden.paths.ts).
import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { HealthService } from '@gitroom/nestjs-libraries/ours/health/health.service';
import { HealthDto } from '@gitroom/nestjs-libraries/ours/health/health.dto';

@ApiTags('Health')
@Controller('/ours/health')
export class HealthController {
  constructor(private _healthService: HealthService) {}

  @Get('/')
  check(@Query() query: HealthDto) {
    return this._healthService.check(new Date(query.since));
  }
}
