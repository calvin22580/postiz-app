// OURS (2026-12-23): levels that may also schedule, for the businesses named in
// OURS_MCP_CONNECTOR_SCHEDULE (connector.schedule.service.ts).
// OURS (2026-12-14): route each validated grant to its own tool set.
// OURS: starts the assistant connector's routes (connector.config.ts). Called
// from apps/backend/src/main.ts in place of upstream's startMcp (one marked
// line); it still starts upstream's MCP routes whenever upstreamMcpOn() says
// so, which is always while the connector is off.
//
// Routes, all on the backend (the public address adds /api on the live site):
// - /.well-known/oauth-authorization-server   our OAuth metadata (RFC 8414)
// - /.well-known/oauth-protected-resource/... the MCP address's metadata (RFC 9728)
// - /connector                                the MCP endpoint (OAuth bearer token)
// - /.well-known/openai-apps-challenge        ChatGPT's domain check, when set
// The OAuth endpoints themselves are upstream's (/oauth/register, /oauth/token)
// and our consent screen (frontend, CONSENT_PATH).
import { randomUUID } from 'node:crypto';
import { type ConnectorCaller, runWithCaller } from './connector.caller';
import { ConnectorScheduleService } from './connector.schedule.service';
import { catalogueNames, connectorGrant, type ConnectorAccess, type ConnectorCatalogue, isConnectorToken, isLookup, lookupSets } from './connector.grant';
import { INestApplication, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { MCPServer } from '@mastra/mcp';
import { LoadToolsService } from '@gitroom/nestjs-libraries/chat/load.tools.service';
import { runWithContext } from '@gitroom/nestjs-libraries/chat/async.storage';
import { createOAuthMiddleware } from '@gitroom/nestjs-libraries/chat/oauth-middleware';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { ConnectorService } from '@gitroom/nestjs-libraries/ours/connector/connector.service';
import {
  authorizationServerMetadata,
  backendUrl,
  CONNECTOR_PATH,
  CONNECTOR_SCOPES,
  connectorName,
  connectorOn,
  connectorProfileOn,
  connectorUrl,
  frontendUrl,
  issuer,
  openAiChallenge,
  protectedResourceMetadata,
  schedulingBusinesses,
  upstreamMcpOn,
} from '@gitroom/nestjs-libraries/ours/connector/connector.config';
import {
  connectorInstructions,
  connectorTools,
  withPlainErrors,
} from '@gitroom/nestjs-libraries/ours/connector/connector.tools';

// Same two request fixes as upstream's start.mcp.ts (not exported there).
// Some clients send an Accept header the MCP transport rejects.
const fixAcceptHeader = (req: Request) => {
  const value = 'application/json, text/event-stream';
  req.headers.accept = value;
  const idx = req.rawHeaders.findIndex((h) => h.toLowerCase() === 'accept');
  if (idx !== -1) {
    req.rawHeaders[idx + 1] = value;
  } else {
    req.rawHeaders.push('Accept', value);
  }
};

// 2026-07-28 clients hold a subscriptions/listen stream open for the whole
// session, and the tool list never changes: end it once acknowledged.
const endListenStream = (req: Request, res: Response) => {
  if (req.headers['mcp-method'] !== 'subscriptions/listen') {
    return;
  }
  const timer = setTimeout(() => res.end(), 10000);
  res.on('close', () => clearTimeout(timer));
};

const sendJson = (req: Request, res: Response, body: unknown) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
    return;
  }
  res.setHeader('Cache-Control', 'max-age=3600');
  res.json(body);
};

export const startConnector = async (
  app: INestApplication,
  startUpstreamMcp: (app: INestApplication) => Promise<void>
) => {
  if (upstreamMcpOn()) {
    await startUpstreamMcp(app);
  }
  if (!connectorOn()) {
    return;
  }
  if (!backendUrl() || !frontendUrl()) {
    Logger.warn('OURS_MCP_CONNECTOR is on but NEXT_PUBLIC_BACKEND_URL or FRONTEND_URL is missing, so it is not started', 'Connector');
    return;
  }

  const oauthService = app.get(OAuthService, { strict: false });
  const connectorService = app.get(ConnectorService, { strict: false });
  const postsService = app.get(PostsService, { strict: false });
  const loadToolsService = app.get(LoadToolsService, { strict: false });

  const profileOn = connectorProfileOn();
  const upstream = await loadToolsService.loadTools();
  // Separate registries enforce both discovery and execution, including
  // clients with cached tool lists. Never switch tools on a shared server.
  const deps = { upstream, connectorService, postsService, profileOn };
  const reads = connectorTools({ ...deps, access: 'read' });
  // OURS (2026-12-15): one fixed server per supported choice, shared by all
  // clients with that grant. No per-request mutation or client detection.
  const catalogue: ConnectorCatalogue = { read: catalogueNames(reads) };
  const servers = new Map<string, MCPServer>();
  const mount = (access: ConnectorAccess, tools: typeof reads) => {
    catalogue[access] = catalogueNames(tools);
    // OURS (2026-12-22): one for each set of look-ups an owner may have approved.
    for (const approved of lookupSets) {
      const own = Object.fromEntries(Object.entries(tools).filter(([name]) => !isLookup(name) || approved.includes(name)));
      const key = catalogueNames(own).join();
      if (servers.has(key)) continue;
      servers.set(key, new MCPServer({
        name: connectorName(), version: '2.0.0', protocolVersion: '2026-07-28',
        instructions: connectorInstructions(own), tools: withPlainErrors(own),
      }));
    }
  };
  mount('read', reads);
  const scheduler = schedulingBusinesses().length ? app.get(ConnectorScheduleService, { strict: false }) : undefined;
  const mountDrafts = (extra: '' | '-schedule') => {
    const draft = { ...deps, access: 'draft' as const, ...(extra ? { scheduler } : {}) };
    mount(`draft${extra}`, connectorTools(draft));
    mount(`remove${extra}`, connectorTools({ ...draft, allowDelete: true }));
    if (upstream.uploadFromUrlTool) {
      mount(`import${extra}`, connectorTools({ ...draft, allowImport: true }));
      mount(`both${extra}`, connectorTools({ ...draft, allowDelete: true, allowImport: true }));
    }
  };
  if (upstream.integrationSchedulePostTool) {
    mountDrafts('');
    if (scheduler) mountDrafts('-schedule');
  }
  // OURS (2026-12-15): reject stale registries if settings change in place.
  // A restart builds the new sets. An older approval cannot acquire them.
  const currentCatalogue = () =>
    connectorProfileOn() === profileOn && !!schedulingBusinesses().length === !!scheduler &&
    (!catalogue.draft || (
      connectorService.supportsLookup('discord') === catalogue.draft.includes('listDiscordChannels') &&
      connectorService.supportsLookup('pinterest') === catalogue.draft.includes('listPinterestBoards')
    ))
      ? catalogue : undefined;
  oauthService.connectorCatalogue = currentCatalogue;

  const resource = connectorUrl();
  const resourceUrl = new URL(resource);
  const middleware = createOAuthMiddleware({
    oauth: {
      resource,
      authorizationServers: [issuer()],
      scopesSupported: CONNECTOR_SCOPES,
      resourceName: connectorName(),
      validateToken: async (token: string) => {
        const grant = isConnectorToken(token)
          ? await oauthService.getOrgByOAuthToken(token, true)
          : null;
        const approved = grant?.organization && connectorGrant(token, currentCatalogue());
        return approved
          ? {
              valid: true, subject: approved.tools.join(), claims: {
                organization: grant.organization,
                caller: { connectionId: grant.id, userId: grant.userId, token } satisfies ConnectorCaller,
              },
            }
          : {
              valid: false,
              error: 'invalid_token',
              errorDescription: 'Sign in again to review and explicitly approve the current permissions.',
            };
      },
    },
    mcpPath: resourceUrl.pathname,
  });

  app.use('/.well-known/oauth-authorization-server', (req: Request, res: Response, next: () => void) => {
    if (req.path !== '/' && req.path !== '') {
      next();
      return;
    }
    sendJson(req, res, authorizationServerMetadata());
  });

  // ChatGPT's domain check. Upstream's MCP serves it itself while it runs.
  const challenge = openAiChallenge();
  if (challenge && !upstreamMcpOn()) {
    app.use('/.well-known/openai-apps-challenge', (req: Request, res: Response) => {
      res.setHeader('Content-Type', 'text/plain');
      res.send(challenge);
    });
  }

  // the public path (/api/connector on the live site), and the backend's own
  // path for a backend reached without a prefix
  const resourcePaths = [resourceUrl.pathname, CONNECTOR_PATH];
  app.use('/.well-known/oauth-protected-resource', (req: Request, res: Response, next: () => void) => {
    if (!resourcePaths.includes(req.path)) {
      next();
      return;
    }
    sendJson(req, res, protectedResourceMetadata());
  });

  app.use(CONNECTOR_PATH, async (req: Request, res: Response, next: () => void) => {
    if (req.path !== '/' && req.path !== '') {
      next();
      return;
    }

    const result = await middleware(req, res, resourceUrl);
    if (!result.proceed) {
      return;
    }

    const { subject, claims } = result.tokenValidation!;
    const server = servers.get(subject);
    if (!server) return res.sendStatus(401);
    endListenStream(req, res);
    fixAcceptHeader(req);
    await runWithCaller(claims!.caller as ConnectorCaller, () => runWithContext({ requestId: randomUUID(), auth: claims!.organization }, async () => {
      await server.startHTTP({
        url: resourceUrl,
        httpPath: resourceUrl.pathname,
        options: { serverless: true },
        req,
        res,
      });
    }));
  });

  Logger.log(`Assistant connector on at ${resource}`, 'Connector');
};
