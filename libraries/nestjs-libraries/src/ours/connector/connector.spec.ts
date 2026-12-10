// OURS: the assistant connector (MCP). Every post an assistant saves waits for
// the owner's approval; it is offered only the tools we picked; its discovery
// documents keep the backend's /api path; approving schedules the saved draft
// as a signed-in action.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { HttpException } from '@nestjs/common';
import { runWithContext } from '@gitroom/nestjs-libraries/chat/async.storage';
import { emptyFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  authorizationServerMetadata,
  claudeInstallLink,
  connectorOn,
  connectorOnlyToken,
  connectorProfileOn,
  connectorUrl,
  issuer,
  protectedResourceMetadata,
  resourceMetadataPath,
  upstreamMcpOn,
  issuerIfSet,
  openAiChallenge,
} from '@gitroom/nestjs-libraries/ours/connector/connector.config';
import {
  connectorInstructions,
  connectorTools,
  WAITING_FOR_APPROVAL,
} from '@gitroom/nestjs-libraries/ours/connector/connector.tools';
import {
  ConnectorService,
  NOT_WAITING,
  presentFacts,
  previewText,
  TIME_PASSED,
} from '@gitroom/nestjs-libraries/ours/connector/connector.service';

vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service', () => ({ OAuthService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.service', () => ({ PlanService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/profile/business.profile.service', () => ({ BusinessProfileService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/memory/brand.memory.service', () => ({ BrandMemoryService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/connector/connector.repository', () => ({ ConnectorRepository: class {} }));

const LIVE_ENV = {
  OURS_MCP_CONNECTOR: 'true',
  NEXT_PUBLIC_BACKEND_URL: 'https://app.kanosena.com/api/',
  FRONTEND_URL: 'https://app.kanosena.com',
  NEXT_PUBLIC_BRAND_NAME: 'Kanosena',
} as NodeJS.ProcessEnv;

describe('connector settings', () => {
  it('is off unless switched on, and leaves upstream MCP alone while off', () => {
    expect(connectorOn({})).toBe(false);
    expect(upstreamMcpOn({})).toBe(true);
    expect(connectorOn(LIVE_ENV)).toBe(true);
    expect(upstreamMcpOn(LIVE_ENV)).toBe(false);
    expect(upstreamMcpOn({ ...LIVE_ENV, OURS_UPSTREAM_MCP: 'true' })).toBe(true);
  });

  it('gives no issuer for a missing or partial backend address, instead of failing', () => {
    expect(issuerIfSet(LIVE_ENV)).toBe('https://app.kanosena.com');
    expect(issuerIfSet({})).toBeUndefined();
    expect(issuerIfSet({ NEXT_PUBLIC_BACKEND_URL: '/api' })).toBeUndefined();
  });

  it('reads ChatGPT’s domain check text only when set', () => {
    expect(openAiChallenge({})).toBe('');
    expect(openAiChallenge({ OPENAI_APP_CHALLANGE: ' abc123 \n' })).toBe('abc123');
  });

  it('shares the profile with the connector unless that is switched off', () => {
    expect(connectorProfileOn({})).toBe(false);
    expect(connectorProfileOn(LIVE_ENV)).toBe(true);
    expect(connectorProfileOn({ ...LIVE_ENV, OURS_MCP_CONNECTOR_PROFILE: 'false' })).toBe(false);
  });

  it('keeps the backend path in every address', () => {
    expect(connectorUrl(LIVE_ENV)).toBe('https://app.kanosena.com/api/connector');
    expect(issuer(LIVE_ENV)).toBe('https://app.kanosena.com');
    expect(resourceMetadataPath(LIVE_ENV)).toBe('/.well-known/oauth-protected-resource/api/connector');
    const as = authorizationServerMetadata(LIVE_ENV);
    expect(as.issuer).toBe('https://app.kanosena.com');
    expect(as.authorization_endpoint).toBe('https://app.kanosena.com/oauth/authorize-connector');
    expect(as.token_endpoint).toBe('https://app.kanosena.com/api/oauth/token');
    expect(as.registration_endpoint).toBe('https://app.kanosena.com/api/oauth/register');
    expect(as.code_challenge_methods_supported).toEqual(['S256']);
    // RFC 9207: ChatGPT then uses its stable callback address
    expect(as.authorization_response_iss_parameter_supported).toBe(true);
    expect(as.token_endpoint_auth_methods_supported).toContain('none');
    const pr = protectedResourceMetadata(LIVE_ENV);
    // Claude requires the resource to equal the address the customer enters
    expect(pr.resource).toBe(connectorUrl(LIVE_ENV));
    expect(pr.authorization_servers).toEqual(['https://app.kanosena.com']);
    expect(pr.resource_name).toBe('Kanosena');
  });

  it('keeps a self-registered app’s token to the connector while it is on', () => {
    expect(connectorOnlyToken({ oauthApp: { dynamic: true } }, LIVE_ENV)).toBe(true);
    expect(connectorOnlyToken({ oauthApp: { dynamic: false } }, LIVE_ENV)).toBe(false);
    expect(connectorOnlyToken({ oauthApp: { dynamic: true } }, { ...LIVE_ENV, OURS_MCP_CONNECTOR: '' })).toBe(false);
  });

  it('builds a Claude install link with the name and address filled in', () => {
    const link = new URL(claudeInstallLink(LIVE_ENV));
    expect(link.origin + link.pathname).toBe('https://claude.ai/customize/connectors');
    expect(link.searchParams.get('modal')).toBe('add-custom-connector');
    expect(link.searchParams.get('connectorName')).toBe('Kanosena');
    expect(link.searchParams.get('connectorUrl')).toBe('https://app.kanosena.com/api/connector');
  });
});

// Upstream-shaped tools, as LoadToolsService.loadTools() returns them.
const upstreamSchedule = vi.fn(async (input: any) => ({
  output: (input?.socialPost || []).map((p: any, i: number) => ({
    postId: `post-${i}`,
    integration: p.integrationId,
    previewUrl: `https://app.kanosena.com/p/post-${i}?share=true`,
  })),
}));
const fakeTool = (id: string) =>
  createTool({ id, description: id, inputSchema: z.object({}), execute: async () => ({ ok: id }) });
const upstreamTools = () => ({
  integrationList: fakeTool('integrationList'),
  integrationSchema: fakeTool('integrationSchema'),
  triggerTool: createTool({
    id: 'triggerTool',
    description: 'triggerTool',
    inputSchema: z.object({}),
    execute: async () => {
      throw new Error('The channel was disconnected because its token expired, the user needs to reconnect it in Postiz');
    },
  }),
  postsListTool: fakeTool('postsListTool'),
  mediaListTool: fakeTool('mediaListTool'),
  mediaStatusTool: createTool({
    id: 'mediaStatusTool',
    description: 'using the media id returned by uploadFromUrlTool or the Postiz CLI (postiz upload)',
    inputSchema: z.object({}),
    execute: async () => ({ error: 'Media status lookup failed: not found' }),
  }),
  groupList: fakeTool('groupList'),
  integrationConnectTool: fakeTool('integrationConnectTool'),
  postSettingsTool: fakeTool('postSettingsTool'),
  generateImageTool: fakeTool('generateImageTool'),
  generateVideoTool: fakeTool('generateVideoTool'),
  clippingTool: fakeTool('clippingTool'),
  uploadFromUrlTool: createTool({
    id: 'uploadFromUrlTool',
    description: 'upload it with the Postiz CLI (postiz upload)',
    inputSchema: z.object({ url: z.string().url().describe('use the Postiz CLI'), adjust: z.boolean().optional() }),
    execute: async (input: any) =>
      input.url.includes('private')
        ? {
            error:
              'Failed to upload media from URL: blocked. Only public http(s) URLs work: upload local or private files with the Postiz CLI (postiz upload, https://docs.postiz.com/cli/introduction) or the public API',
          }
        : { id: 'm1', path: input.url, status: 'ready' },
  }),
  deletePostTool: fakeTool('deletePostTool'),
  integrationSchedulePostTool: createTool({
    id: 'schedulePostTool',
    description: 'upstream',
    inputSchema: z.object({
      socialPost: z.array(
        z.object({
          integrationId: z.string(),
          date: z.string(),
          type: z.enum(['draft', 'schedule', 'now']),
          settings: z.array(z.object({ key: z.string(), value: z.any() })),
          postsAndComments: z.array(z.object({ content: z.string(), attachments: z.array(z.any()) })),
        })
      ),
    }),
    execute: async (input: any) => upstreamSchedule(input),
  }),
});

const toolDeps = (over: Record<string, any> = {}) => ({
  upstream: upstreamTools() as any,
  connectorService: {
    assertCanSave: vi.fn(async () => undefined),
    deleteWaiting: vi.fn(async (_org: string, _group: string) => ({ postId: 'p1' })),
    businessFacts: vi.fn(async () => ({ facts: { businessName: [{ value: 'Kett Plumbing', source: 'https://example.test/' }] }, styleNotes: null })),
  },
  postsService: {
    validatePosts: vi.fn(async () => [{ name: 'Instagram', valid: true, errors: true, tooLong: false, emptyContent: false }]),
    getPostsRecursively: vi.fn(async () => [{ id: 'p1', group: 'g1', parentPostId: null }]),
  },
  profileOn: true,
  env: LIVE_ENV,
  ...over,
});

const asOrg = <T>(fn: () => Promise<T>) => runWithContext({ requestId: 'pos_x', auth: { id: 'org-1' } }, fn);
// what Mastra hands a tool: upstream's checkAuth puts the organisation in it
const ctx = () => ({ requestContext: new Map<string, string>() });

const post = (type: string) => ({
  integrationId: 'int-1',
  isPremium: false,
  date: '2026-12-20T10:00:00',
  shortLink: false,
  type,
  settings: [],
  postsAndComments: [{ content: '<p>Hello</p>', attachments: [] }],
});

describe('connector tools', () => {
  beforeEach(() => upstreamSchedule.mockClear());

  it('offers only the tools we picked', () => {
    const tools = connectorTools(toolDeps());
    expect(Object.keys(tools).sort()).toEqual(
      [
        'businessProfileTool',
        'deletePostTool',
        'integrationList',
        'integrationSchedulePostTool',
        'integrationSchema',
        'mediaListTool',
        'mediaStatusTool',
        'postsListTool',
        'triggerTool',
        'uploadFromUrlTool',
      ].sort()
    );
    expect(Object.keys(connectorTools(toolDeps({ profileOn: false })))).not.toContain('businessProfileTool');
  });

  it('gives every tool a title and the right hints', () => {
    const tools = connectorTools(toolDeps()) as Record<string, any>;
    expect(tools.integrationSchedulePostTool.mcp.annotations).toMatchObject({ title: 'Save posts for approval', readOnlyHint: false });
    expect(tools.deletePostTool.mcp.annotations).toMatchObject({ destructiveHint: true });
    expect(tools.businessProfileTool.mcp.annotations).toMatchObject({ readOnlyHint: true });
    expect(tools.uploadFromUrlTool.description).not.toMatch(/postiz/i);
    expect(JSON.stringify(tools.uploadFromUrlTool.inputSchema.shape.url.description)).not.toMatch(/postiz/i);
  });

  it('never names upstream in what the assistant reads', async () => {
    const tools = connectorTools(toolDeps()) as Record<string, any>;
    for (const tool of Object.values(tools)) {
      expect(tool.description).not.toMatch(/postiz/i);
    }
    expect(tools.mediaStatusTool.description).toMatch(/uploadFromUrlTool/);
    await expect(tools.triggerTool.execute({}, {})).rejects.toThrow(
      'the user needs to reconnect it in Kanosena'
    );
    const upload = await tools.uploadFromUrlTool.execute({ url: 'https://private.example/a.png' }, {});
    expect(upload.error).toBe(
      'Failed to upload media from URL: blocked. Only public http(s) URLs work: the owner can upload local or private files to the media library in Kanosena'
    );
    expect(await tools.uploadFromUrlTool.execute({ url: 'https://example.com/a.png' }, {})).toEqual({
      id: 'm1',
      path: 'https://example.com/a.png',
      status: 'ready',
    });
    expect(await tools.mediaStatusTool.execute({}, {})).toEqual({ error: 'Media status lookup failed: not found' });
  });

  it('does not offer a choice of post type', () => {
    const tool = connectorTools(toolDeps()).integrationSchedulePostTool as any;
    expect(Object.keys(tool.inputSchema.shape.socialPost.element.shape)).not.toContain('type');
  });

  it('saves every post as a draft waiting for approval, even when asked to post now', async () => {
    const deps = toolDeps();
    const tool = connectorTools(deps).integrationSchedulePostTool as any;
    const { type: _t, ...now } = post('now');
    const result = await asOrg(() => tool.execute({ socialPost: [{ ...now, type: 'now' }, post('schedule')] }, ctx()));
    expect(upstreamSchedule).toHaveBeenCalledTimes(1);
    const sent = upstreamSchedule.mock.calls[0][0] as any;
    expect(sent.socialPost.map((p: any) => p.type)).toEqual(['draft', 'draft']);
    expect(result.output.map((p: any) => p.status)).toEqual([WAITING_FOR_APPROVAL, WAITING_FOR_APPROVAL]);
    expect(result.approveAt).toBe('https://app.kanosena.com/connect-claude');
    expect(deps.connectorService.assertCanSave).toHaveBeenCalledWith('org-1');
  });

  it('says what the owner must fix before approving', async () => {
    const deps = toolDeps();
    deps.postsService.validatePosts = vi.fn(async () => [
      { name: 'X', valid: true, errors: true, tooLong: true, maximumCharacters: 280, emptyContent: false },
    ]) as any;
    const tool = connectorTools(deps).integrationSchedulePostTool as any;
    const result = await asOrg(() => tool.execute({ socialPost: [post('draft')] }, ctx()));
    expect(result.warnings).toEqual(['X: The maximum characters is 280']);
  });

  it('saves nothing when the plan has ended', async () => {
    const deps = toolDeps();
    deps.connectorService.assertCanSave = vi.fn(async () => {
      throw new HttpException('Your free trial ended on 01/12/2026. Choose a plan on Plan and usage to keep going.', 402);
    });
    const tool = connectorTools(deps).integrationSchedulePostTool as any;
    const result = await asOrg(() => tool.execute({ socialPost: [post('draft')] }, ctx()));
    expect(result.output.errors).toMatch(/free trial ended/);
    expect(upstreamSchedule).not.toHaveBeenCalled();
  });

  it('deletes only through the waiting check, by group', async () => {
    const deps = toolDeps();
    const tool = connectorTools(deps).deletePostTool as any;
    const result = await asOrg(() => tool.execute({ id: 'p1' }, ctx()));
    expect(deps.connectorService.deleteWaiting).toHaveBeenCalledWith('org-1', 'g1');
    expect(result.output).toEqual({ postId: 'p1' });

    deps.connectorService.deleteWaiting = vi.fn(async () => {
      throw new HttpException(NOT_WAITING, 409);
    });
    const refused = await asOrg(() => (connectorTools(deps).deletePostTool as any).execute({ id: 'p1' }, ctx()));
    expect(refused.output.errors).toBe(NOT_WAITING);
  });

  it('refuses a comment id', async () => {
    const deps = toolDeps();
    deps.postsService.getPostsRecursively = vi.fn(async () => [{ id: 'c1', group: 'g1', parentPostId: 'p1' }]) as any;
    const result = await asOrg(() => (connectorTools(deps).deletePostTool as any).execute({ id: 'c1' }, ctx()));
    expect(result.output.errors).toMatch(/comment/);
    expect(deps.connectorService.deleteWaiting).not.toHaveBeenCalled();
  });

  it('reads the profile of the connected business only', async () => {
    const deps = toolDeps();
    const result = await asOrg(() => (connectorTools(deps).businessProfileTool as any).execute({}, ctx()));
    expect(deps.connectorService.businessFacts).toHaveBeenCalledWith('org-1');
    expect(result.facts.businessName[0].value).toBe('Kett Plumbing');
  });

  it('tells the assistant that posts wait for approval', () => {
    expect(connectorInstructions(true, LIVE_ENV)).toMatch(/nothing is published until the owner approves/);
    expect(connectorInstructions(false, LIVE_ENV)).not.toMatch(/businessProfileTool/);
  });
});

describe('ConnectorService', () => {
  const NOW = new Date('2026-12-09T12:00:00Z');
  const LATER = new Date('2026-12-20T10:00:00Z');

  const setup = (main: any = { id: 'p1', group: 'g1', state: 'DRAFT', creationMethod: 'MCP', publishDate: LATER }) => {
    const repo = {
      mainPost: vi.fn(async () => main),
      countNotDraftInGroup: vi.fn(async () => 0),
      connections: vi.fn(async () => [{ id: 'auth-1', createdAt: NOW, oauthApp: { name: 'Claude' } }]),
      connection: vi.fn(async (_org: string, _user: string, id: string) => (id === 'auth-1' ? { id } : null)),
      waitingPosts: vi.fn(async () => []),
      countWaiting: vi.fn(async () => 0),
    };
    const posts = {
      getPostsByGroup: vi.fn(async () => ({
        group: 'g1',
        integration: 'int-1',
        settings: { __type: 'facebook' },
        posts: [
          { id: 'p1', content: '<p>Hello</p>', delay: 0, image: [{ id: 'm1', path: 'https://media.kanosena.com/a.png' }] },
          { id: 'c1', content: '<p>A comment</p>', delay: 0, image: [] },
        ],
      })),
      mapTypeToPost: vi.fn(async (body: any) => body),
      validatePosts: vi.fn(async () => [{ name: 'Facebook', valid: true, errors: true, tooLong: false, emptyContent: false }]),
      createPost: vi.fn(async () => [{ postId: 'p1', integration: 'int-1' }]),
      deletePost: vi.fn(async () => ({ id: 'p1' })),
    };
    const oauth = { revokeApp: vi.fn(async () => ({ success: true })) };
    const plans = { assertActive: vi.fn(async () => undefined) };
    const profiles = { getProfile: vi.fn(async () => ({ profile: null })) };
    const memory = { brief: vi.fn(async () => '') };
    const service = new ConnectorService(repo as never, posts as never, oauth as never, plans as never, profiles as never, memory as never);
    return { service, repo, posts, oauth, plans, profiles, memory };
  };

  const savedBackendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
  beforeEach(() => {
    process.env.OURS_MCP_CONNECTOR = 'true';
  });
  afterEach(() => {
    delete process.env.OURS_MCP_CONNECTOR;
    if (savedBackendUrl === undefined) {
      delete process.env.NEXT_PUBLIC_BACKEND_URL;
    } else {
      process.env.NEXT_PUBLIC_BACKEND_URL = savedBackendUrl;
    }
  });

  it('says it is off when switched off, and does nothing', async () => {
    delete process.env.OURS_MCP_CONNECTOR;
    const { service, repo } = setup();
    expect(await service.overview('org-1', 'user-1')).toEqual({ on: false });
    expect(repo.connections).not.toHaveBeenCalled();
    await expect(service.approve('org-1', 'g1', NOW)).rejects.toMatchObject({ status: 404 });
    await expect(service.deleteWaiting('org-1', 'g1')).rejects.toMatchObject({ status: 404 });
  });

  it('approves by scheduling the saved post and its comments as a signed-in action', async () => {
    const { service, posts, plans } = setup();
    expect(await service.approve('org-1', 'g1', NOW)).toEqual({ postId: 'p1' });
    expect(plans.assertActive).toHaveBeenCalledWith('org-1', NOW);
    const [org, body, method] = posts.createPost.mock.calls[0] as any;
    expect(org).toBe('org-1');
    expect(method).toBe('WEB');
    expect(body.type).toBe('schedule');
    expect(body.date).toBe('2026-12-20T10:00:00');
    expect(body.posts[0].group).toBe('g1');
    expect(body.posts[0].integration).toEqual({ id: 'int-1' });
    // the same rows are updated, not copied
    expect(body.posts[0].value.map((v: any) => v.id)).toEqual(['p1', 'c1']);
    expect(body.posts[0].value[0].image).toEqual([{ id: 'm1', path: 'https://media.kanosena.com/a.png' }]);
  });

  it('only approves a draft an assistant saved', async () => {
    for (const main of [
      null,
      { id: 'p1', group: 'g1', state: 'QUEUE', creationMethod: 'MCP', publishDate: LATER },
      { id: 'p1', group: 'g1', state: 'DRAFT', creationMethod: 'WEB', publishDate: LATER },
    ]) {
      const { service, posts } = setup(main);
      await expect(service.approve('org-1', 'g1', NOW)).rejects.toMatchObject({ message: NOT_WAITING });
      expect(posts.createPost).not.toHaveBeenCalled();
    }
    const { service, repo, posts } = setup();
    repo.countNotDraftInGroup.mockResolvedValue(1);
    await expect(service.approve('org-1', 'g1', NOW)).rejects.toMatchObject({ message: NOT_WAITING });
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('asks for a new time when the suggested one has passed', async () => {
    const { service, posts } = setup({ id: 'p1', group: 'g1', state: 'DRAFT', creationMethod: 'MCP', publishDate: new Date('2026-12-09T12:01:00Z') });
    await expect(service.approve('org-1', 'g1', NOW)).rejects.toMatchObject({ message: TIME_PASSED });
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('sends the owner to the calendar when the post needs fixing', async () => {
    const { service, posts } = setup();
    posts.validatePosts.mockResolvedValue([
      { name: 'Instagram', valid: true, errors: 'Instagram needs at least one image', tooLong: false, emptyContent: false } as any,
    ]);
    await expect(service.approve('org-1', 'g1', NOW)).rejects.toMatchObject({
      message: 'Instagram needs at least one image Open it in the calendar to fix it, then schedule it there.',
    });
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('deletes a waiting post by its group, and nothing else', async () => {
    const { service, posts } = setup();
    expect(await service.deleteWaiting('org-1', 'g1')).toEqual({ postId: 'p1' });
    expect(posts.deletePost).toHaveBeenCalledWith('org-1', 'g1');

    const other = setup({ id: 'p1', group: 'g1', state: 'QUEUE', creationMethod: 'MCP', publishDate: LATER });
    await expect(other.service.deleteWaiting('org-1', 'g1')).rejects.toMatchObject({ status: 409 });
    expect(other.posts.deletePost).not.toHaveBeenCalled();
  });

  it('disconnects only this person’s connection to this business', async () => {
    const { service, oauth, repo } = setup();
    await service.disconnect('org-1', 'user-1', 'auth-1');
    expect(oauth.revokeApp).toHaveBeenCalledWith('user-1', 'auth-1');
    expect(repo.connection).toHaveBeenCalledWith('org-1', 'user-1', 'auth-1');
    await expect(service.disconnect('org-1', 'user-1', 'auth-2')).rejects.toMatchObject({ status: 404 });
  });

  it('says whether it is on, with the issuer the consent screen adds', () => {
    const { service } = setup();
    process.env.NEXT_PUBLIC_BACKEND_URL = 'https://app.kanosena.com/api';
    expect(service.status()).toEqual({ on: true, profileShared: true, issuer: 'https://app.kanosena.com' });
    process.env.NEXT_PUBLIC_BACKEND_URL = '';
    expect(service.status()).toEqual({ on: true, profileShared: true, issuer: undefined });
    delete process.env.OURS_MCP_CONNECTOR;
    expect(service.status()).toEqual({ on: false, profileShared: false });
  });

  it('lists the connections without tokens', async () => {
    const { service } = setup();
    const overview: any = await service.overview('org-1', 'user-1');
    expect(overview.on).toBe(true);
    expect(overview.connections).toEqual([{ id: 'auth-1', name: 'Claude', connectedAt: NOW.toISOString() }]);
  });

  it('gives the assistant only checked facts, never a demo profile', async () => {
    const { service, profiles } = setup();
    const fields = emptyFields();
    fields.businessName = { claims: [{ value: 'Kett Plumbing', origin: 'website', sources: [{ url: 'https://example.test/', quote: 'Kett Plumbing' }] }] };
    fields.openingHours = { claims: [{ value: 'Mon to Fri, 8am to 5pm', origin: 'owner', sources: [] }] };
    profiles.getProfile.mockResolvedValue({ profile: { fields, demo: false } } as any);
    const real = await service.businessFacts('org-1');
    expect(real.facts).toEqual({
      businessName: [{ value: 'Kett Plumbing', source: 'https://example.test/' }],
      openingHours: [{ value: 'Mon to Fri, 8am to 5pm', source: 'entered by the owner' }],
    });
    profiles.getProfile.mockResolvedValue({ profile: { fields, demo: true } } as any);
    const demo = await service.businessFacts('org-1');
    expect(demo.facts).toEqual({});
    expect(demo.note).toMatch(/profile is empty/);
  });
});

describe('screen helpers', () => {
  it('shows a short plain-text preview', () => {
    expect(previewText('<p>Hello <strong>there</strong></p><p>Second line</p>')).toMatch(/^Hello there\s+Second line$/);
    expect(previewText(`<p>${'a'.repeat(400)}</p>`).length).toBeLessThanOrEqual(280);
  });

  it('leaves out empty profile fields', () => {
    expect(presentFacts(emptyFields())).toEqual({});
  });
});
