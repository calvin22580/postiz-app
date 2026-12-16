import { initializeSentry } from '@gitroom/nestjs-libraries/sentry/initialize.sentry';
initializeSentry('orchestrator', true);
import 'source-map-support/register';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
dayjs.extend(utc);

import { NestFactory } from '@nestjs/core';
import { AppModule } from '@gitroom/orchestrator/app.module';
// OURS (2026-12-16): hosted poller lifecycle.
import { prepareHostedWorkers } from './ours/maintenance';
import * as dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const port = process.env.ORCHESTRATOR_PORT || 3002;
  const startWorkers = prepareHostedWorkers(app); // OURS (2026-12-16): private readiness probe
  await app.listen(port);
  await startWorkers(); // OURS (2026-12-16): start once and watch for a hold
  console.log(`Orchestrator health check listening on port ${port}`);
}


bootstrap();
