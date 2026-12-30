// OURS (2026-12-12): the assistant connector offers draft-only saves and
// a link to review drafts. Scheduling is confined to the calendar editor.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { BadRequestException, HttpException, Logger } from '@nestjs/common';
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
  registeredRedirect,
  openAiChallenge,
} from '@gitroom/nestjs-libraries/ours/connector/connector.config';
import {
  connectorInstructions,
  connectorTools,
  type ConnectorToolDeps,
} from '@gitroom/nestjs-libraries/ours/connector/connector.tools';
import {
  ConnectorService,
  NOT_WAITING,
  presentFacts,
  previewText,
} from '@gitroom/nestjs-libraries/ours/connector/connector.service';

// OURS (2026-12-15): isolate the calendar loader here. The HTTP suite runs it.
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service', () => ({ OAuthService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/plans/plan.service', () => ({ PlanService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/profile/business.profile.repository', () => ({ BusinessProfileRepository: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/memory/brand.memory.service', () => ({ BrandMemoryService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/connector/connector.repository', () => ({ ConnectorRepository: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.service', () => ({ TrialChannelService: class {} }));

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

  // OURS (2026-12-22)
  it('lets an app on the owner’s own computer return to any port, and nothing else', () => {
    const registered = ['http://localhost/callback', 'http://127.0.0.1:3118/callback', 'https://claude.ai/api/mcp/auth_callback'];
    for (const uri of [...registered, 'http://localhost:4555/callback', 'http://127.0.0.1/callback']) {
      expect(registeredRedirect(registered, uri), uri).toBe(true);
    }
    for (const uri of [
      undefined, '', 'http://localhost:4555/other', 'http://localhost:4555/callback?x=1', 'https://localhost:4555/callback',
      'http://[::1]:4555/callback', 'https://claude.ai:8443/api/mcp/auth_callback', 'http://localhost:4555@example.test/callback',
      'http://localhost.example.test/callback', 'http://localhost:4555x/callback', 'http://localhost:99999/callback',
    ]) {
      expect(registeredRedirect(registered, uri), uri).toBe(false);
    }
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
  triggerTool: fakeTool('triggerTool'),
  postsListTool: fakeTool('postsListTool'),
  mediaListTool: fakeTool('mediaListTool'),
  mediaStatusTool: createTool({
    id: 'mediaStatusTool',
    description: 'using the media id returned by uploadFromUrlTool or the Postiz CLI (postiz upload)',
    inputSchema: z.object({}),
    execute: async () => ({ error: 'Media status lookup failed: Media not found' }),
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
              'Failed to upload media from URL: Failed to fetch URL (fetch failed: connect ECONNREFUSED 10.1.2.3:80). Only public http(s) URLs work: upload local or private files with the Postiz CLI (postiz upload, https://docs.postiz.com/cli/introduction) or the public API',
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
    channelRules: vi.fn(),
    offersPlatform: vi.fn(async () => true),
    supportsLookup: (platform: string) => platform === 'discord',
    discordChannels: vi.fn(),
    pinterestBoards: vi.fn(),
    assertCanSave: vi.fn(async () => undefined),
    deleteWaiting: vi.fn(async (_org: string, _group: string) => ({ postId: 'p1' })),
    businessFacts: vi.fn(async () => ({ facts: { businessName: [{ value: 'Kett Plumbing', source: 'https://example.test/' }] }, styleNotes: null })),
    channelAvailability: vi.fn(async () => ({ channels: {}, availableToConnect: [] })),
    savingAllowed: vi.fn(async () => ({ allowed: true as const })),
    channelPlatforms: vi.fn(async () => new Map([['int-1', 'instagram'], ['int-2', 'facebook']])),
    unknownSettings: vi.fn((_platform: string, _keys: string[]): string[] => []),
    savedCopy: vi.fn(async (_org: string, _draft: unknown): Promise<{ id: string; state: string; content: string; image: string | null } | null> => null),
    postDetails: vi.fn(async () => ({})),
  },
  postsService: {
    validatePosts: vi.fn(async () => [{
      id: 'int-1', identifier: 'instagram', name: 'Instagram', valid: true, errors: true as const,
      settingsError: '', tooLong: false, maximumCharacters: 2200, emptyContent: false,
    }]),
    getPostsRecursively: vi.fn(async () => [
      { id: 'p1', group: 'g1', parentPostId: null },
    ]) as unknown as ConnectorToolDeps['postsService']['getPostsRecursively'],
  },
  profileOn: true,
  access: 'draft' as const, allowDelete: true, allowImport: true,
  env: LIVE_ENV,
  ...over,
});

const asOrg = <T>(fn: () => T) => runWithContext<T>({ requestId: 'pos_x', auth: { id: 'org-1' } }, fn);
// what Mastra hands a tool: upstream's checkAuth puts the organisation in it
const ctx = () => ({ requestContext: new Map<string, string>() });

const post = (type: string) => ({
  integrationId: 'int-1',
  isPremium: false,
  date: '2027-12-20T10:00:00',
  shortLink: false,
  type,
  settings: [] as const,
  postsAndComments: [{ content: '<p>Hello</p>', attachments: [] as const }],
});

describe('connector tools', () => {
  beforeEach(() => upstreamSchedule.mockClear());

  it('offers only the tools we picked', () => {
    const tools = connectorTools(toolDeps());
    expect(Object.keys(tools).sort()).toEqual(
      [
        'businessProfileTool',
        'deleteWaitingAssistantDraft',
        'integrationList',
        'saveDraftsForReview',
        'integrationSchema',
        'mediaListTool',
        'mediaStatusTool',
        'postsListTool',
        'listDiscordChannels',
        'uploadFromUrlTool',
      ].sort()
    );
    expect(Object.keys(connectorTools(toolDeps({ profileOn: false })))).not.toContain('businessProfileTool');
  });

  it('keeps drafts in chat when the upstream writer is unavailable, even with both extras requested', () => {
    const { integrationSchedulePostTool, ...upstream } = upstreamTools();
    const tools = connectorTools(toolDeps({ upstream }));
    expect(Object.keys(tools)).toEqual(Object.keys(connectorTools(toolDeps({ access: 'read' }))));
    const instructions = connectorInstructions(tools);
    expect(instructions).toContain('keep the draft in chat');
    expect(instructions).toContain('This connector has no scheduling tool.');
    expect(tools.mediaStatusTool.description).not.toContain('uploadFromUrlTool');
    expect(tools.mediaListTool.description).not.toContain('draft attachment');
  });

  it('preserves the inline picture rules without requesting an unnecessary public import', async () => {
    const deps = toolDeps();
    deps.connectorService.channelRules.mockReturnValue({
      rules: 'Use inline images (from the media library, upload it with uploadFromUrlTool first) for articles.',
      maxLength: 280, settings: {},
    });
    const tool = connectorTools(deps).integrationSchema;
    const response = await asOrg(() => tool.execute!({ platform: 'x', isPremium: false }, ctx() as never));
    expect(response).toEqual({
      output: { rules: 'Use inline images (from the media library) for articles.', maxLength: 280, settings: {} },
    });
  });

  it('gives every tool a title and the right hints', () => {
    const tools = connectorTools(toolDeps()) as Record<string, any>;
    expect(tools.saveDraftsForReview.mcp.annotations).toMatchObject({ title: 'Save drafts for calendar review', readOnlyHint: false, destructiveHint: false });
    expect(tools.deleteWaitingAssistantDraft.mcp.annotations).toMatchObject({ destructiveHint: true });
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
    expect(tools).not.toHaveProperty('triggerTool');
    const upload = await tools.uploadFromUrlTool.execute({ url: 'https://private.example/a.png' }, {});
    expect(upload.error).toBe(
      'Failed to upload media from URL: Failed to fetch URL. Only public http(s) URLs work: the owner can upload local or private files to the media library in Kanosena'
    );
    expect(await tools.uploadFromUrlTool.execute({ url: 'https://example.com/a.png' }, {})).toEqual({
      id: 'm1',
      path: 'https://example.com/a.png',
      status: 'ready',
    });
    expect(await tools.mediaStatusTool.execute({}, {})).toEqual({ error: 'Media status lookup failed: Media not found' });
  });

  it('does not offer a choice of post type', () => {
    const tool = connectorTools(toolDeps()).saveDraftsForReview as any;
    expect(Object.keys(tool.inputSchema.shape.socialPost.element.shape)).not.toContain('type');
  });

  it('saves every post as a draft waiting for review, even when asked to post now', async () => {
    const deps = toolDeps();
    const tool = connectorTools(deps).saveDraftsForReview as any;
    const { type: _t, ...now } = post('now');
    const result = await asOrg(() => tool.execute({ socialPost: [{ ...now, type: 'now' }, post('schedule')] }, ctx()));
    expect(upstreamSchedule).toHaveBeenCalledTimes(1);
    const sent = upstreamSchedule.mock.calls[0][0] as any;
    expect(sent.socialPost.map((p: any) => p.type)).toEqual(['draft', 'draft']);
    expect(result.output).toEqual([0, 1].map((i) => ({
      postId: `post-${i}`, integration: 'int-1', status: 'waiting_for_review',
      reviewAt: expect.stringMatching(/^https:\/\/app\.kanosena\.com\/connect-claude#draft=[0-9a-f]{32}$/),
    })));
    expect(result.output[0].reviewAt).not.toBe(result.output[1].reviewAt);
    expect(result.reviewAt).toBe('https://app.kanosena.com/connect-claude');
    expect(result).not.toHaveProperty('approveAt');
    expect(deps.connectorService.assertCanSave).toHaveBeenCalledWith('org-1');
  });

  // OURS (2026-12-20): retries and the wrong business.
  it('returns an existing identical post instead of saving it again, in the order supplied', async () => {
    const deps = toolDeps();
    deps.connectorService.savedCopy
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'earlier', state: 'DRAFT', content: '<p>Hello</p>', image: '[]' })
      .mockResolvedValueOnce({ id: 'scheduled', state: 'QUEUE', content: '<p>Hello</p>', image: '[]' });
    const tool = connectorTools(deps).saveDraftsForReview as any;
    const result = await asOrg(() => tool.execute({ socialPost: [post('draft'), post('draft'), post('draft')] }, ctx()));
    expect(upstreamSchedule).toHaveBeenCalledTimes(1);
    expect((upstreamSchedule.mock.calls[0][0] as any).socialPost).toHaveLength(1);
    expect(deps.connectorService.savedCopy).toHaveBeenCalledWith('org-1', {
      integrationId: 'int-1', date: new Date('2027-12-20T10:00:00Z'), content: '<p>Hello</p>', attachments: [], settings: {},
    });
    expect(result.output).toEqual([
      { postId: 'post-0', integration: 'int-1', status: 'waiting_for_review', reviewAt: expect.stringContaining('#draft=') },
      { postId: 'earlier', integration: 'int-1', status: 'waiting_for_review', alreadySaved: true, reviewAt: expect.stringContaining('#draft=') },
      { postId: 'scheduled', integration: 'int-1', status: 'already_in_calendar', alreadySaved: true },
    ]);
    expect(result.business).toEqual({ id: 'org-1', name: null });
  });

  it('keeps every result when the writer returns a different number of posts', async () => {
    const deps = toolDeps();
    deps.connectorService.savedCopy
      .mockResolvedValueOnce({ id: 'earlier', state: 'DRAFT', content: '<p>Hello</p>', image: '[]' })
      .mockResolvedValue(null);
    deps.upstream.integrationSchedulePostTool.execute = async () => ({ output: [] });
    const tool = connectorTools(deps).saveDraftsForReview as any;
    const result = await asOrg(() => tool.execute({ socialPost: [post('draft'), post('draft')] }, ctx()));
    expect(result.output).toEqual([{ postId: 'earlier', integration: 'int-1', status: 'waiting_for_review', alreadySaved: true }]);
  });

  it('passes attachment paths and settings to the retry check', async () => {
    const deps = toolDeps();
    const tool = connectorTools(deps).saveDraftsForReview as any;
    const withMedia = {
      ...post('draft'),
      settings: [{ key: 'channel', value: '123' }, { key: 'title', value: 'Hi' }],
      postsAndComments: [{ content: '<p>Hello</p>', attachments: ['https://m.test/a.jpg', { path: 'https://m.test/b.jpg', alt: 'B' }] }],
    };
    await asOrg(() => tool.execute({ socialPost: [withMedia] }, ctx()));
    expect(deps.connectorService.savedCopy).toHaveBeenCalledWith('org-1', expect.objectContaining({
      attachments: ['https://m.test/a.jpg', 'https://m.test/b.jpg'], settings: { channel: '123', title: 'Hi' },
    }));
  });

  it('writes nothing when every item was already saved', async () => {
    const deps = toolDeps();
    deps.connectorService.savedCopy.mockResolvedValue({ id: 'earlier', state: 'DRAFT', content: '<p>Hello</p>', image: '[]' });
    const tool = connectorTools(deps).saveDraftsForReview as any;
    const result = await asOrg(() => tool.execute({ socialPost: [post('draft')] }, ctx()));
    expect(upstreamSchedule).not.toHaveBeenCalled();
    expect(result.output).toEqual([{ postId: 'earlier', integration: 'int-1', status: 'waiting_for_review', alreadySaved: true }]);
    expect(result.reviewAt).toMatch(/\/connect-claude#draft=[0-9a-f]{32}$/);
  });

  it('saves nothing for another business ID', async () => {
    const deps = toolDeps();
    const tool = connectorTools(deps).saveDraftsForReview as any;
    const named = () => runWithContext({ requestId: 'pos_x', auth: { id: 'org-1', name: 'Kett Plumbing', apiKey: 'secret' } },
      () => tool.execute({ businessId: 'org-2', socialPost: [post('draft')] }, ctx()));
    const result = await named();
    expect(result.output.errors).toBe('Nothing was saved. This connection is signed in to Kett Plumbing (org-1), not the business ID supplied. Check the business with the owner.');
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(deps.connectorService.assertCanSave).not.toHaveBeenCalled();
    expect(deps.connectorService.savedCopy).not.toHaveBeenCalled();
    expect(upstreamSchedule).not.toHaveBeenCalled();
  });

  it('says what the owner must fix before scheduling', async () => {
    const deps = toolDeps();
    deps.postsService.validatePosts = vi.fn(async () => [
      { name: 'X', valid: true, errors: true, tooLong: true, maximumCharacters: 280, emptyContent: false },
    ]) as any;
    const tool = connectorTools(deps).saveDraftsForReview as any;
    const result = await asOrg(() => tool.execute({ socialPost: [post('draft')] }, ctx()));
    expect(result.warnings).toEqual(['X: The maximum characters is 280']);
  });

  it('saves nothing when the plan has ended', async () => {
    const deps = toolDeps();
    deps.connectorService.assertCanSave = vi.fn(async () => {
      throw new HttpException('Your free trial ended on 01/12/2026. Choose a plan on Plan and usage to keep going.', 402);
    });
    const tool = connectorTools(deps).saveDraftsForReview as any;
    const result = await asOrg(() => tool.execute({ socialPost: [post('draft')] }, ctx()));
    expect(result.output.errors).toMatch(/free trial ended/);
    expect(upstreamSchedule).not.toHaveBeenCalled();
  });

  // OURS (2026-12-21): database and code errors never reach the assistant.
  const leak = () => new Error('Invalid `prisma.post.findMany()` invocation: organizationId: "org-1"');

  it('saves nothing, in plain words, when the check for an earlier copy fails', async () => {
    const deps = toolDeps();
    deps.connectorService.savedCopy.mockRejectedValue(leak());
    const result = await asOrg(() => (connectorTools(deps).saveDraftsForReview as any).execute({ socialPost: [post('draft')] }, ctx()));
    expect(result).toEqual({ output: { errors: 'Nothing was saved. Saving could not be checked just now. Try again shortly.' } });
    expect(upstreamSchedule).not.toHaveBeenCalled();
  });

  it('explains a plan check, a write or a draft check that fails without its internal text', async () => {
    const deps = toolDeps();
    const save = () => asOrg(() => (connectorTools(deps).saveDraftsForReview as any).execute({ socialPost: [post('draft')] }, ctx()));
    deps.connectorService.assertCanSave.mockRejectedValueOnce(leak());
    expect((await save()).output.errors).toMatch(/^Nothing was saved\. Saving could not be checked/);
    upstreamSchedule.mockRejectedValueOnce(leak());
    expect((await save()).output.errors).toMatch(/^Saving stopped before it finished.*Check the calendar/);
    upstreamSchedule.mockRejectedValueOnce(new BadRequestException('Integration with id int-1 not found'));
    expect((await save()).output.errors).toBe('Nothing was saved. Integration with id int-1 not found. Check the channel in integrationList.');
    // a long made-up message is read in one pass
    const started = Date.now();
    upstreamSchedule.mockRejectedValueOnce(new HttpException('.'.repeat(80000) + 'x', 400));
    expect((await save()).output.errors).toContain('Some drafts may already be in the calendar');
    expect(Date.now() - started).toBeLessThan(2000);
    upstreamSchedule.mockRejectedValueOnce(new HttpException('The plan has no posts left', 402));
    expect((await save()).output.errors).toBe('The plan has no posts left. Some drafts may already be in the calendar. Check the calendar before trying again.');
    deps.postsService.validatePosts = vi.fn(async () => { throw leak(); }) as any;
    const saved = await save();
    expect(saved.output).toMatchObject([{ postId: 'post-0', status: 'waiting_for_review' }]);
    expect(saved.warnings).toEqual([expect.stringMatching(/^These posts could not be checked\./)]);
    deps.postsService.validatePosts = vi.fn(async () => [{ name: 'X', valid: true, errors: 'connect ECONNREFUSED 10.1.2.3' }]) as any;
    expect((await save()).warnings).toEqual(['X: The media could not be checked. Check it in the calendar editor.']);
    for (const errors of ['socket hang up', 'Request failed with status code 403', 'Input buffer contains unsupported image format']) {
      deps.postsService.validatePosts = vi.fn(async () => [{ name: 'X', valid: true, errors }]) as any;
      expect((await save()).warnings).toEqual(['X: The media could not be checked. Check it in the calendar editor.']);
    }
    deps.postsService.validatePosts = vi.fn(async () => [{ name: 'X', valid: true, errors: 'There can be maximum 4 pictures in a post.' }]) as any;
    expect((await save()).warnings).toEqual(['X: There can be maximum 4 pictures in a post.']);
  });

  it('keeps internal text out of the reads, the import and the delete', async () => {
    const log = vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
    const deps = toolDeps();
    const run = (name: string, input = {}) => asOrg(() => (connectorTools(deps) as any)[name].execute(input, ctx()));
    deps.upstream.mediaListTool.execute = async () => { throw leak(); };
    await expect(run('mediaListTool')).rejects.toThrow('These details could not be read just now. Try again shortly.');
    deps.upstream.mediaListTool.execute = async () => { throw new HttpException('Ask in Postiz.', 400); };
    await expect(run('mediaListTool')).rejects.toThrow('Ask in Kanosena.');
    for (const text of [leak().message, "Can't reach database server at db.internal:5432", "Cannot read properties of null (reading 'status')"]) {
      deps.upstream.mediaStatusTool.execute = async () => ({ error: 'Media status lookup failed: ' + text });
      expect(await run('mediaStatusTool')).toEqual({ error: 'These details could not be read just now. Try again shortly.' });
      deps.upstream.uploadFromUrlTool.execute = async () => ({ error: `Failed to upload media from URL: ${text}. Only public http(s) URLs work` });
      expect(await run('uploadFromUrlTool', { url: 'https://example.com/a.png' })).toEqual({
        error: 'The media could not be imported just now. Check the media library before trying again.',
      });
    }
    // a file that will never work says so
    const failed = { id: 'm1', path: 'https://example.com/a.mov', status: 'failed', error: 'Processing failed and the original file cannot be used' };
    deps.upstream.mediaStatusTool.execute = async () => failed;
    expect(await run('mediaStatusTool')).toEqual(failed);
    // the original goes to our log instead, without the words of a post
    deps.connectorService.businessFacts.mockRejectedValueOnce(new Error('Invalid `prisma.post.create()` invocation:\n{ content: "Our words" }\nExpected a DateTime.'));
    await expect(run('businessProfileTool')).rejects.toThrow('These details could not be read just now.');
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('Expected a DateTime.'), 'Connector');
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('Our words'), 'Connector');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('db.internal'), 'Connector');
    deps.connectorService.businessFacts.mockRejectedValueOnce(leak());
    await expect(run('businessProfileTool')).rejects.toThrow('These details could not be read just now.');
    deps.connectorService.deleteWaiting.mockRejectedValueOnce(leak());
    expect((await run('deleteWaitingAssistantDraft', { id: 'p1' })).output.errors).toMatch(/^The draft could not be deleted just now/);
    log.mockRestore();
  });

  it('deletes only through the waiting check, by group', async () => {
    const deps = toolDeps();
    const tool = connectorTools(deps).deleteWaitingAssistantDraft as any;
    const result = await asOrg(() => tool.execute({ id: 'p1' }, ctx()));
    expect(deps.connectorService.deleteWaiting).toHaveBeenCalledWith('org-1', 'g1');
    expect(result.output).toEqual({ postId: 'p1' });

    deps.connectorService.deleteWaiting = vi.fn(async () => {
      throw new HttpException(NOT_WAITING, 409);
    });
    const refused = await asOrg(() => (connectorTools(deps).deleteWaitingAssistantDraft as any).execute({ id: 'p1' }, ctx()));
    expect(refused.output.errors).toBe(NOT_WAITING);
  });

  it('refuses a comment id', async () => {
    const deps = toolDeps();
    deps.postsService.getPostsRecursively = vi.fn(async () => [{ id: 'c1', group: 'g1', parentPostId: 'p1' }]) as any;
    const result = await asOrg(() => (connectorTools(deps).deleteWaitingAssistantDraft as any).execute({ id: 'c1' }, ctx()));
    expect(result.output.errors).toMatch(/comment/);
    expect(deps.connectorService.deleteWaiting).not.toHaveBeenCalled();
  });

  it('reads the profile of the connected business only', async () => {
    const deps = toolDeps();
    const result = await asOrg(() => (connectorTools(deps).businessProfileTool as any).execute({}, ctx()));
    expect(deps.connectorService.businessFacts).toHaveBeenCalledWith('org-1');
    expect(result.facts.businessName[0].value).toBe('Kett Plumbing');
  });

  it('directs the assistant to the calendar for owner review', () => {
    expect(connectorInstructions(connectorTools(toolDeps()), LIVE_ENV)).toMatch(/cannot approve, schedule or publish/);
    expect(connectorInstructions(connectorTools(toolDeps({ profileOn: false })), LIVE_ENV)).not.toMatch(/businessProfileTool/);
  });
});

describe('ConnectorService', () => {
  const NOW = new Date('2026-12-09T12:00:00Z');

  const setup = () => {
    const repo = {
      deleteDraft: vi.fn(async (): Promise<{ id: string } | null> => ({ id: 'p1' })),
      connections: vi.fn(async () => [{ id: 'auth-1', createdAt: NOW, name: 'Claude', choice: null as 'draft' | null, destinationLookups: false }]),
      connection: vi.fn(async (_org: string, _user: string, id: string) => (id === 'auth-1' ? { id } : null)),
      waitingPosts: vi.fn(async () => []),
      countWaiting: vi.fn(async () => 0),
    };
    const oauth = {
      connectorCatalogue: vi.fn(() => ({ read: ['integrationList'], draft: ['listDiscordChannels'] })),
      revokeApp: vi.fn(async () => ({ success: true })),
    };
    const plans = { assertActive: vi.fn(async () => undefined) };
    const profiles = { getProfile: vi.fn(async () => null) };
    const memory = { brief: vi.fn(async () => '') };
    const integrations = { getIntegrationById: vi.fn() };
    const providers = { isHiddenProvider: vi.fn(() => false), getSocialIntegration: vi.fn() };
    const trialChannels = { available: vi.fn(async () => ({ social: [] as { identifier: string; name: string }[] })) };
    const service = new ConnectorService(
      repo as never, oauth as never, plans as never, profiles as never, memory as never,
      integrations as never, providers as never, trialChannels as never
    );
    return { service, repo, oauth, plans, profiles, memory, integrations, providers, trialChannels };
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
    await expect(service.deleteWaiting('org-1', 'g1')).rejects.toMatchObject({ status: 404 });
    expect(repo.deleteDraft).not.toHaveBeenCalled();
  });

  it('only reports deletion when the scoped draft was removed', async () => {
    const { service, repo } = setup();
    expect(await service.deleteWaiting('org-1', 'g1')).toEqual({ postId: 'p1' });
    expect(repo.deleteDraft).toHaveBeenCalledExactlyOnceWith('org-1', 'g1', undefined);
    repo.deleteDraft.mockResolvedValue(null);
    await expect(service.deleteWaiting('org-1', 'g1')).rejects.toMatchObject({ status: 409, message: NOT_WAITING });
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
    expect(service.status()).toEqual({ on: true, profileShared: true, lookups: { discord: true, pinterest: true }, issuer: 'https://app.kanosena.com' });
    process.env.NEXT_PUBLIC_BACKEND_URL = '';
    expect(service.status()).toEqual({ on: true, profileShared: true, lookups: { discord: true, pinterest: true }, issuer: undefined });
    delete process.env.OURS_MCP_CONNECTOR;
    expect(service.status()).toEqual({ on: false, profileShared: false });
  });

  it('names a waiting draft’s channel as renamed, as integrationList does', async () => {
    const { service, repo } = setup();
    const row = (customName: string | null) => ({
      id: 'p1', group: 'g1', content: '<p>Hello</p>', image: null,
      publishDate: NOW, createdAt: NOW, updatedAt: NOW,
      integration: { id: 'int-1', name: 'Sandbox · Lark A', customName, picture: null, providerIdentifier: 'sandbox', disabled: false },
    });
    repo.waitingPosts.mockResolvedValueOnce([row('Blue Loom')] as never);
    const renamed: any = await service.overview('org-1', 'user-1');
    expect(renamed.waiting[0].channel).toEqual({
      id: 'int-1', name: 'Blue Loom', picture: null, identifier: 'sandbox', disabled: false,
    });
    expect(renamed.waiting[0].channel).not.toHaveProperty('customName');
    repo.waitingPosts.mockResolvedValueOnce([row(null)] as never);
    const original: any = await service.overview('org-1', 'user-1');
    expect(original.waiting[0].channel.name).toBe('Sandbox · Lark A');
  });

  it('lists the connections without tokens', async () => {
    const { service } = setup();
    const overview: any = await service.overview('org-1', 'user-1');
    expect(overview.on).toBe(true);
    expect(overview.connections).toEqual([{
      id: 'auth-1', name: 'Claude', connectedAt: NOW.toISOString(), choice: null, destinationLookups: false,
    }]);
  });

  // OURS (2026-12-15): no client name or generic write scope determines the receipt.
  it('labels destination lookups from each connection, not from what is on offer', async () => {
    const { repo, service, oauth } = setup();
    const catalogue = { read: ['integrationList'], draft: ['listDiscordChannels'] };
    oauth.connectorCatalogue.mockReturnValue(catalogue);
    for (const destinationLookups of [true, false]) {
      repo.connections.mockResolvedValue([{ id: 'one', name: 'App', createdAt: NOW, choice: 'draft', destinationLookups }]);
      const result = await service.overview('org', 'owner');
      expect(repo.connections).toHaveBeenCalledWith('org', 'owner', catalogue);
      expect(result.on && result.connections[0]).toEqual({
        id: 'one', name: 'App', connectedAt: NOW.toISOString(), choice: 'draft', destinationLookups,
      });
    }
  });

  it('avoids lookups on hidden, inactive and unrelated connections', async () => {
    const { service, integrations, providers } = setup();
    providers.isHiddenProvider.mockReturnValueOnce(true);
    expect(await service.pinterestBoards('org-1', 'channel')).toBeNull();
    expect(integrations.getIntegrationById).not.toHaveBeenCalled();
    for (const inactive of [
      { disabled: true }, { refreshNeeded: true }, { inBetweenSteps: true },
      { deletedAt: new Date() }, { providerIdentifier: 'slack' },
    ]) {
      integrations.getIntegrationById.mockResolvedValueOnce({
        providerIdentifier: 'discord', internalId: 'server', ...inactive,
      });
      expect(await service.discordChannels('org-1', 'channel')).toBeNull();
      expect(integrations.getIntegrationById).toHaveBeenLastCalledWith('org-1', 'channel');
    }
    expect(providers.getSocialIntegration).not.toHaveBeenCalled();
  });

  // OURS (2026-12-20)
  it('explains each channel, restricted platforms and what the business can still connect', async () => {
    const { service, integrations, providers, trialChannels } = setup();
    process.env.OURS_RESTRICTED_PROVIDERS = ' threads , tiktok';
    try {
      const channels = [
        { id: 'a', providerIdentifier: 'facebook', disabled: false, refreshNeeded: false, inBetweenSteps: false },
        { id: 'b', providerIdentifier: 'threads', disabled: false, refreshNeeded: true, inBetweenSteps: false },
        { id: 'c', providerIdentifier: 'x', disabled: true, refreshNeeded: true, inBetweenSteps: false },
        { id: 'd', providerIdentifier: 'instagram', disabled: false, refreshNeeded: false, inBetweenSteps: true },
        // a token refresh cleared inBetweenSteps before a page was chosen
        { id: 'e', providerIdentifier: 'linkedin-page', disabled: false, refreshNeeded: false, inBetweenSteps: false },
      ];
      (integrations as any).getIntegrationsList = vi.fn(async () => channels);
      const pageProvider = { identifier: 'linkedin-page', pageRequiredToPost: true };
      providers.getSocialIntegration.mockImplementation((id: string) => (id === 'linkedin-page' ? pageProvider : { identifier: id }) as never);
      (integrations as any).needsPageSelection = vi.fn((row: { id: string }, provider: unknown) => row.id === 'e' && provider === pageProvider);
      trialChannels.available.mockResolvedValue({ social: [
        { identifier: 'facebook', name: 'Facebook Page' }, { identifier: 'tiktok', name: 'TikTok' },
        { identifier: 'tumblr', name: 'Tumblr' }, { identifier: 'instagram', name: 'Instagram\n(Facebook Business)' },
      ] });
      const result = await service.channelAvailability('org-1');
      expect(trialChannels.available).toHaveBeenCalledWith('org-1');
      expect(result.channels).toEqual({
        a: { status: 'ready' },
        b: { status: 'reconnect_needed', restriction: expect.stringContaining('review') },
        c: { status: 'disabled' },
        d: { status: 'setup_incomplete' },
        e: { status: 'setup_incomplete' },
      });
      expect((integrations as any).needsPageSelection).toHaveBeenCalledWith(channels[4], pageProvider);
      expect(result.availableToConnect).toEqual([
        { platform: 'facebook', name: 'Facebook Page', alreadyConnected: true },
        { platform: 'tiktok', name: 'TikTok', alreadyConnected: false, restriction: expect.stringContaining('review') },
        { platform: 'tumblr', name: 'Tumblr', alreadyConnected: false },
        { platform: 'instagram', name: 'Instagram (Facebook Business)', alreadyConnected: true },
      ]);
    } finally {
      delete process.env.OURS_RESTRICTED_PROVIDERS;
    }
  });

  // OURS (2026-12-29)
  it('has rules only for a platform on offer or one this business already uses', async () => {
    const { service, integrations, trialChannels } = setup();
    trialChannels.available.mockResolvedValue({ social: [{ identifier: 'facebook', name: 'Facebook Page' }] });
    (integrations as any).getIntegrationsList = vi.fn(async () => [{ id: 'a', providerIdentifier: 'x' }]);
    expect(await service.offersPlatform('org-1', 'facebook')).toBe(true);
    expect((integrations as any).getIntegrationsList).not.toHaveBeenCalled();
    expect(trialChannels.available).toHaveBeenLastCalledWith('org-1');
    expect(await service.offersPlatform('org-1', 'x')).toBe(true);
    expect(await service.offersPlatform('org-1', 'tiktok-business')).toBe(false);
    expect((integrations as any).getIntegrationsList).toHaveBeenLastCalledWith('org-1');
    const deps = toolDeps();
    deps.connectorService.offersPlatform.mockResolvedValue(false);
    await expect(asOrg(() => connectorTools(deps).integrationSchema.execute!({ platform: 'tiktok-business' }, ctx() as never)))
      .rejects.toThrow('Unknown platform');
    expect(deps.connectorService.channelRules).not.toHaveBeenCalled();
  });

  // OURS (2026-12-22)
  it('names the settings a platform doesn’t have', () => {
    const { service } = setup();
    const rules = vi.spyOn(service, 'channelRules');
    rules.mockReturnValue({ rules: '', maxLength: 1, settings: { properties: { title: {}, url: {} } } } as never);
    expect(service.unknownSettings('facebook', ['title', 'madeUp'])).toEqual(['madeUp']);
    rules.mockReturnValue({ rules: '', maxLength: 1, settings: 'No additional settings required' } as never);
    expect(service.unknownSettings('sandbox', ['madeUp'])).toEqual(['madeUp']);
    rules.mockReturnValue(null);
    expect(service.unknownSettings('gone', ['madeUp'])).toEqual(['madeUp']);
  });

  it('reports whether saving is allowed without throwing', async () => {
    const { service, plans } = setup();
    expect(await service.savingAllowed('org-1')).toEqual({ allowed: true });
    plans.assertActive.mockRejectedValueOnce(new HttpException('Your free trial ended on 01/12/2026.', 402));
    expect(await service.savingAllowed('org-1')).toEqual({ allowed: false, reason: 'Your free trial ended on 01/12/2026.' });
    plans.assertActive.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.1:5432'));
    expect(await service.savingAllowed('org-1')).toEqual({ allowed: false, reason: expect.not.stringContaining('ECONNREFUSED') });
  });

  it('finds an identical post in the same slot, ignoring markup, spacing and changed links', async () => {
    const { service, repo } = setup();
    const date = new Date('2027-06-08T10:00:00Z');
    (repo as any).sameSlot = vi.fn(async () => [
      { id: 'other', state: 'DRAFT', content: '<p>Different words</p>', image: '[]', settings: '{"__type":"discord"}' },
      {
        id: 'match', state: 'DRAFT', content: '<p>Roof checks this week.</p><p>Book: https://sho.rt/abc</p>',
        image: '[{"id":"x","path":"https://m.test/a.jpg"}]', settings: '{"__type":"discord","title":"Hi","channel":"123"}',
      },
    ]);
    const draft = {
      integrationId: 'int-1', date, content: 'Roof checks   this week. Book: https://example.test/book',
      attachments: ['https://m.test/a.jpg'], settings: { channel: '123', title: 'Hi' },
    };
    expect(await service.savedCopy('org-1', draft)).toMatchObject({ id: 'match' });
    expect((repo as any).sameSlot).toHaveBeenCalledWith('org-1', 'int-1', date);
    expect(await service.savedCopy('org-1', { ...draft, attachments: [] })).toBeNull();
    expect(await service.savedCopy('org-1', { ...draft, attachments: ['https://m.test/other.jpg'] })).toBeNull();
    expect(await service.savedCopy('org-1', { ...draft, settings: { channel: '456', title: 'Hi' } })).toBeNull();
    expect(await service.savedCopy('org-1', { ...draft, content: 'Roof checks next week.' })).toBeNull();
    // the same words with other markup, or none, still match
    expect(await service.savedCopy('org-1', {
      ...draft, content: '<p><strong>Roof checks</strong> this week.</p><p>Book: https://example.test/book</p>',
    })).toMatchObject({ id: 'match' });
    // a long run of unfinished tags is read in one pass
    const started = Date.now();
    await service.savedCopy('org-1', { ...draft, content: '<p '.repeat(80000) });
    expect(Date.now() - started).toBeLessThan(2000);
    // paragraphs left unclosed are still separate words
    expect(await service.savedCopy('org-1', {
      ...draft, content: '<p>Roof checks this week.<p>Book: https://example.test/book',
    })).toMatchObject({ id: 'match' });
    (repo as any).sameSlot.mockResolvedValueOnce([{
      id: 'plain', state: 'DRAFT', content: 'Roof checks this week. Book: &amp; more', image: '[]', settings: '{}',
    }]);
    expect(await service.savedCopy('org-1', {
      ...draft, content: '<p>Roof checks <u>this</u> week.</p><p>Book: &amp; more</p>', attachments: [], settings: {},
    })).toMatchObject({ id: 'plain' });
  });

  it('lists attachments and the reply chain of each listed post', async () => {
    const { service, repo } = setup();
    (repo as any).groupParts = vi.fn(async () => [
      { id: 'r2', parentPostId: 'r1', content: 'Second', image: 'not json' },
      { id: 'p1', parentPostId: null, content: 'Main', image: '[{"path":"https://m.test/a.jpg","alt":"A"},{"alt":"no path"}]' },
      { id: 'r1', parentPostId: 'p1', content: 'First', image: '[]' },
      { id: 'p2', parentPostId: null, content: 'Other', image: null },
    ]);
    expect(await service.postDetails('org-1', ['g1', 'g2'])).toEqual({
      p1: {
        attachments: [{ path: 'https://m.test/a.jpg', alt: 'A' }],
        replies: [{ content: 'First', attachments: [] }, { content: 'Second', attachments: [] }],
      },
      p2: { attachments: [], replies: [] },
    });
    expect((repo as any).groupParts).toHaveBeenCalledWith('org-1', ['g1', 'g2']);
    expect(await service.postDetails('org-1', [])).toEqual({});
    // A damaged chain that loops back on itself still ends.
    (repo as any).groupParts = vi.fn(async () => [
      { id: 'p1', parentPostId: null, content: 'Main', image: null },
      { id: 'r1', parentPostId: 'p1', content: 'One', image: null },
      { id: 'r2', parentPostId: 'r1', content: 'Two', image: null },
      { id: 'r1', parentPostId: 'r2', content: 'Loop', image: null },
    ]);
    const looped = await service.postDetails('org-1', ['g1']);
    expect(looped.p1.replies.map((reply) => reply.content)).toEqual(['One', 'Two']);
  });

  it('gives the assistant only checked facts, never a demo profile', async () => {
    const { service, profiles } = setup();
    const fields = emptyFields();
    fields.businessName = { claims: [{ value: 'Kett Plumbing', origin: 'website', sources: [{ url: 'https://example.test/', quote: 'Kett Plumbing' }] }] };
    fields.openingHours = { claims: [{ value: 'Mon to Fri, 8am to 5pm', origin: 'owner', sources: [] }] };
    profiles.getProfile.mockResolvedValue({ fields, extractor: 'owner' } as any);
    const real = await service.businessFacts('org-1');
    expect(real.facts).toEqual({
      businessName: [{ value: 'Kett Plumbing', source: 'https://example.test/' }],
      openingHours: [{ value: 'Mon to Fri, 8am to 5pm', source: 'entered by the owner' }],
    });
    profiles.getProfile.mockResolvedValue({ fields, extractor: 'demo' } as any);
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
