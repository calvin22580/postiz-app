// OURS: Cloudflare Worker that fronts the app container.
//
// - Every request goes to one container instance, in the EU, through its
//   Durable Object.
// - Requests to any host other than FRONTEND_URL's are redirected to it.
// - The visitor's address reaches the app only as Cloudflare saw it
//   (withVisitorAddress), and their country as CF-IPCountry (withCountry).
// - Every response gets HSTS, nosniff and a referrer policy (headers.ts).
// - The app's hashed build files are kept in the edge cache (static.cache.ts).
// - A cron trigger runs every minute and calls keepAlive(), so the container
//   stays on 24/7 (the background worker and cron jobs live inside it), is
//   restarted if it crashed, and is replaced when a new image is deployed or
//   a var, secret or the instance size changes (for example after rotating a
//   key). It then checks that the app works and emails the operator when it
//   doesn't (alerts.ts), and the app's own logs are copied into this Worker's
//   (app.logs.ts).
// - All string vars and secrets on this Worker are passed to the container as
//   environment variables. Secrets are set with `wrangler secret put`, never in
//   the repo. See README.md in this folder.

import { DurableObject } from 'cloudflare:workers';
import { AlertState, firstState, Health, nextAlert } from './alerts';
import { copyAppLogs } from './app.logs';
import { withSecurityHeaders } from './headers';
import { containerUrl, isHiddenPath, notFound } from './hidden.paths';
import { cachedAsset } from './static.cache';

// OURS (2026-12-21): an instance stays where it was first created, and 'app-2'
// was created in the US while the database is in London, so every query crossed
// the Atlantic (about 75 ms). 'app-3' is created in the EU jurisdiction, which
// its container follows. `wrangler dev` has no jurisdictions, so it can't run this.
// ('app' was dropped on 20/11/2026: a settings-API edit left it without a container.)
const INSTANCE_NAME = 'app-3';
const OLD_INSTANCE_NAME = 'app-2';
const PORT = 5000;
// Longer than the 1-minute cron, so the container never idles out between ticks.
const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
// How long a visitor's request waits for a cold start before seeing the holding page.
const REQUEST_WAIT_MS = 20 * 1000;
// Install, schema push and three Node apps can take a few minutes on first boot.
const READY_TIMEOUT_MS = 10 * 60 * 1000;
// How long a container being replaced may take to finish the posts it is
// publishing. start.sh gives up after 200 seconds.
const STOP_TIMEOUT_MS = 4 * 60 * 1000;
// How long the minute's other work waits for the app's logs to be copied.
const LOGS_WAIT_MS = 10 * 1000;
const SIGTERM = 15;
// Memory is most of the bill. The app uses about 2 GiB (2.5 GiB at most, at
// start-up), so 3 GiB leaves room (cut from 4 GiB on 11/12/2026). The disk
// stays at 16 GB because Cloudflare needs it to be at least the image size
// (about 8 GB). CPU is billed only when used, so fewer vCPUs would save nothing.
// The size is part of the fingerprint, so changing it replaces the container.
const INSTANCE = { vcpu: 1, memoryMib: 3072, diskMb: 16000 };

type Env = {
  APP: DurableObjectNamespace<AppContainer>;
  ALERTS?: SendEmail;
} & Record<string, unknown>;

export class AppContainer extends DurableObject<Env> {
  private starting?: Promise<void>;
  private stopping?: Promise<void>;
  private checking?: Promise<void>;
  private copying?: Promise<void>;
  private ready = false;
  // Bumped when a container is replaced, so a start-up check for the old one stops.
  private generation = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container;
    if (container?.running) {
      // A restarted Durable Object loses the timeout and the exit watch; set them again.
      void ctx.blockConcurrencyWhile(() =>
        container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS)
      );
      this.watch();
    }
  }

  async fetch(request: Request): Promise<Response> {
    const startup = this.ensureReady();
    if (!this.ready) {
      const outcome = await Promise.race([
        startup.then(() => 'ready' as const),
        scheduler.wait(REQUEST_WAIT_MS).then(() => 'waiting' as const),
      ]).catch(() => 'failed' as const);
      if (outcome !== 'ready') {
        return holdingPage(outcome === 'failed');
      }
    }

    const incoming = new URL(request.url);
    const headers = new Headers(request.headers);
    // Keep the public host so the app builds correct links and redirects.
    headers.set('Host', incoming.host);
    headers.set('X-Forwarded-Proto', 'https');
    headers.set('X-Forwarded-Host', incoming.host);
    const target = containerUrl(incoming);
    try {
      return await this.ctx.container!
        .getTcpPort(PORT)
        .fetch(new Request(target, { method: request.method, headers, body: request.body, redirect: 'manual' }));
    } catch (err) {
      console.error('Proxy to container failed', err);
      this.ready = false;
      return holdingPage(false);
    }
  }

  // Called every minute by the cron trigger. True once the app answers.
  async keepAlive(): Promise<boolean> {
    const container = this.ctx.container;
    if (!container) {
      throw new Error('No container is attached to this Durable Object instance');
    }
    // First, so a container about to be replaced is asked once more. While it
    // stops, each minute's call asks again. Only its last lines are lost.
    await this.copyLogs(container);
    const current = await fingerprint(container.images.base, containerEnv(this.env));
    const startedWith = await this.ctx.storage.get<string>('fingerprint');
    if (container.running && startedWith !== current) {
      console.log('New image or settings deployed, replacing the running container');
      await this.stopRunning(container);
    }
    // Start (or confirm) in the background, so the cron call returns quickly.
    this.ctx.waitUntil(
      this.ensureReady().catch((err: unknown) => console.error('Keep-alive start failed', err))
    );
    return this.ready;
  }

  isReady(): boolean {
    return this.ready && !!this.ctx.container?.running;
  }

  isRunning(): boolean {
    return !!this.ctx.container?.running;
  }

  // Called every minute by the cron trigger. Calls that waited for the same
  // container to stop arrive together, and share one check and one email.
  async checkHealth(): Promise<void> {
    this.checking ??= this.checkAndEmail().finally(() => {
      this.checking = undefined;
    });
    await this.checking;
  }

  private async checkAndEmail(): Promise<void> {
    const to = this.env.OURS_ALERT_EMAIL;
    if (typeof to !== 'string' || !to || !this.env.ALERTS) return;
    const now = Date.now();
    const stored = (await this.ctx.storage.get<AlertState>('alerts')) ?? firstState(now);
    const { state, alert, sent } = nextAlert(stored, await this.health(stored.failedFrom), now);
    await this.ctx.storage.put('alerts', state);
    if (!alert) return;
    console.warn(alert.subject);
    // An email that hangs must not hold up every later check.
    await Promise.race([
      this.env.ALERTS.send({
        from: { email: 'no-reply@kanosena.com', name: 'Kanosena alerts' },
        to,
        ...alert,
      }),
      scheduler.wait(30 * 1000).then(() => { throw new Error('The alert email was not accepted in 30 seconds'); }),
    ]);
    await this.ctx.storage.put('alerts', sent);
  }

  // One at a time, so no line is copied twice. A slow copy carries on, but
  // nothing else waits for it for long.
  private async copyLogs(container: Container): Promise<void> {
    if (!container.running) return;
    if (!this.copying) {
      const copying: Promise<void> = copyAppLogs(container).finally(() => {
        if (this.copying === copying) {
          this.copying = undefined;
        }
      });
      this.copying = copying;
    }
    await Promise.race([this.copying, scheduler.wait(LOGS_WAIT_MS)]);
  }

  // Undefined when the app doesn't answer.
  private async health(failedFrom: number): Promise<Health | undefined> {
    const container = this.ctx.container;
    if (!container?.running) return undefined;
    try {
      const response = await container.getTcpPort(PORT).fetch(
        `http://container/api/ours/health?since=${new Date(failedFrom).toISOString()}`,
        { signal: AbortSignal.timeout(20 * 1000) }
      );
      // Code from before this check, after a rollback.
      if (response.status === 404) return { problems: [], overdue: 0, failed: {} };
      return response.ok ? await response.json<Health>() : undefined;
    } catch {
      return undefined;
    }
  }

  // Called once another instance has taken over. Stored, so a late visitor can't
  // start this one again, even after the Durable Object itself has restarted.
  async retire(): Promise<void> {
    await this.ctx.storage.put('retired', true);
    if (this.ctx.container?.running) await this.stopRunning(this.ctx.container);
  }

  private async stopRunning(container: Container): Promise<void> {
    this.stopping ??= this.stop(container).finally(() => {
      this.stopping = undefined;
    });
    await this.stopping;
  }

  // Asks the app to stop and lets posts it is publishing finish. A publish cut
  // off part-way can't be confirmed, or goes out twice. The old container keeps
  // serving visitors until it exits.
  private async stop(container: Container): Promise<void> {
    this.generation++;
    this.starting = undefined;
    container.signal(SIGTERM);
    await Promise.race([
      container.monitor().catch(() => undefined),
      scheduler.wait(STOP_TIMEOUT_MS),
    ]);
    this.ready = false;
    if (container.running) {
      console.warn('The old container did not stop in time, ending it now');
      await container.destroy();
    }
  }

  private ensureReady(): Promise<void> {
    const container = this.ctx.container!;
    // A deploy restarts this object, so it hasn't seen the old container ready.
    if (container.running && (this.ready || this.stopping)) {
      return Promise.resolve();
    }
    if (this.stopping) {
      return this.stopping.then(() => this.ensureReady());
    }
    if (!this.starting) {
      const generation = this.generation;
      const starting: Promise<void> = this.startAndWait(generation).finally(() => {
        if (this.starting === starting) {
          this.starting = undefined;
        }
      });
      this.starting = starting;
    }
    return this.starting;
  }

  private async startAndWait(generation: number): Promise<void> {
    const container = this.ctx.container!;
    this.ready = false;
    if (!container.running) {
      const image = container.images.base;
      const env = containerEnv(this.env);
      // Stored first, so a cron call in between never takes the new container
      // for the old one and stops it.
      await this.ctx.storage.put('fingerprint', await fingerprint(image, env));
      // Last, so retire() can't slip in between this check and the start.
      if (await this.ctx.storage.get('retired')) {
        throw new Error('This instance has been replaced by another');
      }
      container.start({
        image,
        instance: INSTANCE,
        enableInternet: true,
        env,
      });
      // One still waiting for the old container must not hold up this one's.
      this.copying = undefined;
      this.watch();
    }
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);

    // Ready once nginx reaches both the frontend and the API (no 502/503/504).
    const port = container.getTcpPort(PORT);
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (generation !== this.generation) {
        throw new Error('Container was replaced during start-up');
      }
      if ((await answers(port, '/')) && (await answers(port, '/api/'))) {
        this.ready = true;
        return;
      }
      // An app that can't start may not last until the next minute's copy.
      void this.copyLogs(container);
      await scheduler.wait(2000);
    }
    throw new Error(`App did not become ready on port ${PORT}`);
  }

  private watch(): void {
    const generation = this.generation;
    this.ctx.waitUntil(
      this.ctx.container!
        .monitor()
        .then(() => console.log('Container exited'))
        .catch((err: unknown) => console.error('Container stopped with an error', err))
        .finally(() => {
          if (generation === this.generation) {
            this.ready = false;
          }
        })
    );
  }
}

async function answers(port: Fetcher, path: string): Promise<boolean> {
  try {
    const res = await port.fetch(`http://container${path}`, {
      signal: AbortSignal.timeout(5000),
      redirect: 'manual',
    });
    await res.body?.cancel();
    return res.status < 502;
  } catch {
    return false;
  }
}

function containerEnv(env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') {
      out[key] = value;
    }
  }
  return out;
}

// A hash of the image, the instance size and every value passed to the
// container, so a changed secret or size restarts the container without the
// secret itself being stored.
async function fingerprint(image: string, env: Record<string, string>): Promise<string> {
  const sorted = Object.keys(env).sort().map((key) => [key, env[key]]);
  const data = new TextEncoder().encode(JSON.stringify([image, sorted, INSTANCE]));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function holdingPage(failed: boolean): Response {
  const message = failed
    ? 'The app is having trouble starting. Please try again in a few minutes.'
    : 'The app is starting up. This page will refresh by itself.';
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="15"><title>Starting up</title>
<style>body{font-family:system-ui,sans-serif;background:#f7f7f5;color:#1d2322;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.25rem;font-weight:600;margin:0 0 .5rem}p{margin:0;line-height:1.5;color:#4a5452}</style>
</head><body><main><h1>Just a moment</h1><p>${message}</p></main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': '15', 'cache-control': 'no-store' },
  });
}

const currentApp = (env: Env) =>
  env.APP.jurisdiction('eu').getByName(INSTANCE_NAME, { locationHint: 'weur' });
const oldApp = (env: Env) => env.APP.getByName(OLD_INSTANCE_NAME);
// For a few minutes after a deploy a busy Durable Object still runs the code
// from before it, which has no isRunning() but was running.
const oldAppRunning = (env: Env) => oldApp(env).isRunning().catch(() => true);

// The old instance serves visitors until the one in the EU is ready, which each
// Worker isolate asks about until it has seen it once. This, OLD_INSTANCE_NAME
// and tick()'s use of oldApp() can go once 'app-2' has stopped.
let moved = false;
async function servingApp(env: Env) {
  moved ||= await currentApp(env).isReady().catch(() => false);
  return !moved && (await oldAppRunning(env)) ? oldApp(env) : currentApp(env);
}

async function tick(env: Env): Promise<void> {
  // Asked first, because the call also keeps the old container awake, and the
  // posts it sends on time, for as long as the new one can't start.
  const oldRunning = await oldAppRunning(env);
  const ready = await currentApp(env).keepAlive().catch((err: unknown) => {
    console.error('Keep-alive failed', err);
    return false;
  });
  await currentApp(env).checkHealth().catch((err: unknown) => console.error('Health check failed', err));
  // Asked again, as the new one may have stopped during the health check.
  if (oldRunning && ready && (await currentApp(env).isReady().catch(() => false))) {
    // Code from before the deploy has no retire(); the next minute asks again.
    await oldApp(env).retire().catch((err: unknown) => console.warn('Could not stop the old instance yet', err));
  }
}

// Any other host on this Worker (the old app.steadylamp.com address) gets a
// permanent redirect to the same path on FRONTEND_URL. 308 keeps the method.
function redirectToCanonical(request: Request, env: Env): Response | undefined {
  if (typeof env.FRONTEND_URL !== 'string' || !env.FRONTEND_URL) return undefined;
  const canonical = new URL(env.FRONTEND_URL);
  const url = new URL(request.url);
  if (url.host === canonical.host) return undefined;
  url.protocol = canonical.protocol;
  url.host = canonical.host;
  return Response.redirect(url.toString(), 308);
}

// OURS (2026-12-19): the visitor's country, from Cloudflare's own lookup
// (request.cf), as CF-IPCountry. It replaces any value the browser sent and
// is there even where the zone doesn't add the header. The app only uses it
// to pick the currency a new customer is offered.
function withCountry(request: Request): Request {
  const headers = new Headers(request.headers);
  const country = request.cf?.country;
  if (typeof country === 'string' && /^[A-Z]{2}$/.test(country)) headers.set('CF-IPCountry', country);
  else headers.delete('CF-IPCountry');
  return new Request(request, { headers });
}

// OURS (2026-12-19): the visitor's address, from Cloudflare (CF-Connecting-IP),
// as X-Forwarded-For. Cloudflare appends to an X-Forwarded-For the browser
// sent, and the app's IP readers (upstream's rate limits, the address stored
// at sign-up) take its first valid entry, then X-Client-IP, so a visitor
// could choose their own address. Every address header a browser could send
// is dropped; nginx then appends its own hop after the visitor's. Without
// CF-Connecting-IP (local wrangler dev) every request shares nginx's address.
const ADDRESS_HEADERS = [
  'X-Forwarded-For', 'X-Client-IP', 'X-Real-IP', 'True-Client-IP', 'X-Cluster-Client-IP',
  'Fastly-Client-IP', 'X-Forwarded', 'Forwarded-For', 'Forwarded',
];
function withVisitorAddress(request: Request): Request {
  const headers = new Headers(request.headers);
  const visitor = request.headers.get('CF-Connecting-IP');
  for (const name of ADDRESS_HEADERS) headers.delete(name);
  if (visitor) headers.set('X-Forwarded-For', visitor);
  return new Request(request, { headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return withSecurityHeaders(
      redirectToCanonical(request, env) ??
        (isHiddenPath(request) ? notFound() : undefined) ??
        (await cachedAsset(
          request,
          async () => (await servingApp(env)).fetch(withVisitorAddress(withCountry(request))),
          (promise) => ctx.waitUntil(promise)
        ))
    );
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(tick(env));
  },
} satisfies ExportedHandler<Env>;
