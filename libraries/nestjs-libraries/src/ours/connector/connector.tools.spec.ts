// OURS (2026-12-12): exercise our descriptions and validation against the
// actual upstream tool schemas. Channel lookups and writes stay in memory.
import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import dayjs from 'dayjs';
import { standardSchemaToJSONSchema } from '@mastra/core/schema';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { runWithContext } from '@gitroom/nestjs-libraries/chat/async.storage';
import { IntegrationListTool } from '@gitroom/nestjs-libraries/chat/tools/integration.list.tool';
import { PostsListTool } from '@gitroom/nestjs-libraries/chat/tools/posts.list.tool';
import { IntegrationSchedulePostTool } from '@gitroom/nestjs-libraries/chat/tools/integration.schedule.post';
import { connectorInstructions, connectorTools, POSTS_LENGTH, POSTS_SHOWN, withPlainErrors } from '@gitroom/nestjs-libraries/ours/connector/connector.tools';

vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));

const post = {
  integrationId: 'sample-week',
  date: '2027-12-15T10:00:00Z',
  postsAndComments: [{ content: 'We repair porch roofs.', attachments: [] }],
  settings: [],
} as const;

const setup = () => {
  const integrations = {
    getIntegrationById: vi.fn(async () => ({ id: post.integrationId, providerIdentifier: 'sandbox' })),
  };
  const posts = {
    validatePosts: vi.fn(async () => [{ valid: true, errors: true }]),
    createPost: vi.fn(async (_org: string, _draft: { date: string }) => [{ postId: 'draft-1', integration: post.integrationId }]),
  };
  const upstream = {
    integrationList: new IntegrationListTool(integrations as never).run(),
    integrationSchedulePostTool: new IntegrationSchedulePostTool(posts as never, integrations as never).run(),
  };
  const assertCanSave = vi.fn();
  const deps = {
    upstream,
    connectorService: {
      assertCanSave, deleteWaiting: vi.fn(), businessFacts: vi.fn(),
      channelRules: vi.fn(), supportsLookup: () => false, discordChannels: vi.fn(), pinterestBoards: vi.fn(),
      channelAvailability: vi.fn(), savingAllowed: vi.fn(),
      channelPlatforms: vi.fn(async () => new Map([['sample-week', 'sandbox']])),
      unknownSettings: (_platform: string, keys: string[]) => keys.filter((key) => key === 'madeUp'), savedCopy: vi.fn(async () => null), postDetails: vi.fn(),
    },
    postsService: { validatePosts: posts.validatePosts, getPostsRecursively: vi.fn() } as never,
    profileOn: false, access: 'draft' as const, allowDelete: true,
  };
  const tools = connectorTools(deps);
  const save = tools.saveDraftsForReview;
  const execute = (socialPost: unknown[]) =>
    runWithContext({ requestId: 'test', auth: { id: 'workspace' } }, () =>
      save.execute!({ socialPost }, { requestContext: new Map() } as never)
    );
  return { deps, tools, schema: save.inputSchema as unknown as z.AnyZodObject, assertCanSave, posts, execute };
};

describe('assistant connector tool guidance', () => {
  // OURS (2026-12-22): no tool gives a customer group's ID, and a wrong one
  // used to answer with no channels, as if none were connected.
  it('offers no filter whose ID no tool gives', () => {
    const { tools } = setup();
    const list = tools.integrationList;
    const schema = list.inputSchema as unknown as z.AnyZodObject;
    expect(list.description).not.toMatch(/group/i);
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ includeAvailable: true })).toEqual({ includeAvailable: true });
    expect(schema.safeParse({ group: 'customer-1' }).success).toBe(false);
  });

  // OURS (2026-12-21): a bad date used to return the database query.
  it('checks calendar dates before reading and lists the earliest posts first, up to the cap', async () => {
    const getPosts = vi.fn(async () => Array.from({ length: POSTS_SHOWN + 3 }, (_, i) => ({
      id: `p${i}`, group: `g${i}`, content: '', state: 'DRAFT', settings: '{}',
      publishDate: new Date(Date.UTC(2027, 5, 8, 0, POSTS_SHOWN + 3 - i)),
      integration: { id: 'c', providerIdentifier: 'sandbox', name: 'Sample week' },
    })));
    const list = connectorTools({
      upstream: { postsListTool: new PostsListTool({ getPosts } as never).run() },
      connectorService: { postDetails: vi.fn(async () => ({})) } as never,
      postsService: {} as never, profileOn: false, access: 'read',
    }).postsListTool;
    const read = (startDate: string, endDate = '2027-07-08') =>
      runWithContext({ requestId: 'test', auth: { id: 'workspace' } }, () =>
        list.execute!({ startDate, endDate }, { requestContext: new Map() } as never)) as Promise<any>;
    for (const bad of ['not a date', '', '2027-02-30', '2027-06-08T25:00:00']) {
      expect(await read(bad)).toMatchObject({ error: true, message: expect.stringContaining('Use a valid UTC date and time') });
    }
    expect(await read('2027-07-08', '2027-06-08')).toMatchObject({ error: true, message: expect.stringContaining('Use an end that is not before the start') });
    expect(await read('2027-06-08', '2028-06-10')).toMatchObject({ error: true, message: expect.stringContaining('Use a window of a year or less') });
    expect(getPosts).not.toHaveBeenCalled();
    expect(standardSchemaToJSONSchema(list.inputSchema!, { io: 'input' })).toMatchObject({
      type: 'object', required: ['startDate', 'endDate'], properties: { startDate: { type: 'string' }, endDate: { type: 'string' } },
    });
    expect((await read('2027-06-08T10:00:00', '2027-06-08T10:00:00')).output.posts).toHaveLength(POSTS_SHOWN);
    for (const good of ['2027-06-08', '2027-06-08T00:00:00', '2027-06-08T00:00:00Z', '2027-06-08T01:00:00+01:00']) {
      const { output } = await read(good);
      expect(output.posts).toHaveLength(POSTS_SHOWN);
      expect(output.notShown).toBe(3);
      expect(output.posts[0].id).toBe(`p${POSTS_SHOWN + 2}`);
    }
  });

  // OURS (2026-12-22)
  it('leaves long posts out of an answer an assistant would refuse, but never all of them', async () => {
    const read = async (content: string) => {
      const getPosts = vi.fn(async () => Array.from({ length: 40 }, (_, i) => ({
        id: `p${i}`, group: `g${i}`, content, state: 'DRAFT', settings: '{}', publishDate: new Date(Date.UTC(2027, 5, 8, 0, i)),
        integration: { id: 'c', providerIdentifier: 'sandbox', name: 'Sample week' },
      })));
      const list = connectorTools({
        upstream: { postsListTool: new PostsListTool({ getPosts } as never).run() },
        connectorService: { postDetails: vi.fn(async () => ({})) } as never,
        postsService: {} as never, profileOn: false, access: 'read',
      }).postsListTool;
      return (await runWithContext({ requestId: 'test', auth: { id: 'workspace' } }, () =>
        list.execute!({ startDate: '2027-06-08', endDate: '2027-07-08' }, { requestContext: new Map() } as never)) as any).output;
    };
    const long = await read('x'.repeat(5000));
    // sent twice, as text and as data
    expect(JSON.stringify(long).length * 2).toBeLessThan(150_000);
    expect(long.posts.length + long.notShown).toBe(40);
    expect(long.posts[0]).not.toHaveProperty('group');
    expect(await read('x'.repeat(POSTS_LENGTH))).toMatchObject({ posts: [{ id: 'p0' }], notShown: 39 });
    expect(await read('short')).not.toHaveProperty('notShown');
  });

  // OURS (2026-12-23): narrowing the window can't split posts at one time.
  it('reads on through posts at the same time without missing or repeating one', async () => {
    const readAll = async (count: number, content: string) => {
      const posts = Array.from({ length: count }, (_, i) => ({
        id: `p${i}`, group: `g${i}`, content, state: 'DRAFT', settings: '{}', publishDate: new Date(Date.UTC(2027, 5, 8)),
        integration: { id: 'c', providerIdentifier: 'sandbox', name: 'Sample week' },
      }));
      // the database gives posts at one time in any order
      const getPosts = vi.fn(async () => [...posts.reverse()]);
      const list = connectorTools({
        upstream: { postsListTool: new PostsListTool({ getPosts } as never).run() },
        connectorService: { postDetails: vi.fn(async () => ({})) } as never,
        postsService: {} as never, profileOn: false, access: 'read',
      }).postsListTool;
      const ids: string[] = [];
      for (let left = 1; left;) {
        const { output } = await runWithContext({ requestId: 'test', auth: { id: 'workspace' } }, () =>
          list.execute!({ startDate: '2027-06-08', endDate: '2027-06-09', skip: ids.length }, { requestContext: new Map() } as never)) as any;
        expect(output.posts.length).toBeGreaterThan(0);
        ids.push(...output.posts.map((p: any) => p.id));
        left = output.notShown || 0;
        expect(ids.length + left).toBe(count);
      }
      expect(new Set(ids).size).toBe(count);
      return getPosts.mock.calls.length;
    };
    expect(await readAll(POSTS_SHOWN * 2 + 3, '')).toBe(3);
    expect(await readAll(4, 'x'.repeat(17_000))).toBe(2);
  });

  it('explains when to avoid saving, how to supply plain text and which drafts can be deleted', () => {
    const { tools, schema } = setup();
    // OURS (2026-12-22): the instructions say how to save, the description
    // only what the tool does (Claude's directory asks for that split).
    const text = connectorInstructions(tools);
    expect(text).toMatch(/not for requests only to publish, skip approval or change a scheduled post/i);
    expect(text).toMatch(/owner asks to save/i);
    expect(text).toContain('text, business, account, channel, destination, channel settings, links, media');
    expect(text).toMatch(/local date, time and time zone, and save once the owner has confirmed them\. A change needs a new confirmation/);
    expect(text).toMatch(/changed retry saves a new draft.*calendar before retrying/i);
    expect(text).toContain('businessId');
    expect(text).toContain('Previews can differ from the editor');
    expect(text).toMatch(/calendar editor.*words, replies, links, media, destination and time/);
    const description = tools.saveDraftsForReview.description;
    expect(description.length).toBeLessThan(1500);
    expect(description).toMatch(/cannot publish, schedule, update or delete posts/);
    expect(description).toMatch(/one post on one channel/);
    expect(description).toMatch(/identical post .* returned with alreadySaved instead of a copy/i);
    const content = schema.shape.socialPost.element.shape.postsAndComments.element.shape.content;
    expect(content.description).toMatch(/plain text/i);
    expect(tools.deleteWaitingAssistantDraft.description).toContain('any connected assistant');
    // OURS (2026-12-29): facts only. Claude's directory sends back a
    // description that tells the assistant how to behave.
    for (const [name, tool] of Object.entries(tools)) {
      expect(JSON.stringify([tool.description, standardSchemaToJSONSchema(tool.inputSchema!, { io: 'input' })]), name)
        .not.toMatch(/\b(?:never|always|confirm (?:it|the)|before reporting|do not|you must|ask the owner)\b/i);
    }
  });
});

describe('assistant draft inputs', () => {
  it('rejects incomplete settings and attempts to override the selected platform before writing', async () => {
    const { execute, assertCanSave, posts } = setup();
    for (const setting of [{ key: 'channel' }, { key: '__type', value: 'another-platform' }]) {
      expect(await execute([{ ...post, settings: [setting] }])).toMatchObject({ error: true });
    }
    expect(assertCanSave).not.toHaveBeenCalled();
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('rejects a thread anywhere in a batch before checking the plan or writing a post', async () => {
    const { tools, assertCanSave, posts, execute } = setup();
    const schema = standardSchemaToJSONSchema(tools.saveDraftsForReview.inputSchema!, { io: 'input' });
    const parts = 'properties.socialPost.items.properties.postsAndComments';
    expect(schema).toHaveProperty(`${parts}.minItems`, 1);
    expect(schema).toHaveProperty(`${parts}.maxItems`, 1);
    const thread = {
      ...post,
      postsAndComments: [...post.postsAndComments, { ...post.postsAndComments[0], content: 'An unseen reply' }],
    };
    for (const batch of [[thread], [post, thread], [thread, post]]) {
      expect(await execute(batch)).toMatchObject({
        error: true,
        message: expect.stringMatching(/Nothing was saved.*one post.*replies in the calendar editor/),
      });
    }
    expect(assertCanSave).not.toHaveBeenCalled();
    expect(posts.validatePosts).not.toHaveBeenCalled();
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('keeps calendar timestamps without a suffix valid in the schema shown to clients', () => {
    const { tools } = setup();
    const schema = standardSchemaToJSONSchema(tools.saveDraftsForReview.inputSchema!, { io: 'input' });
    const date = 'properties.socialPost.items.properties.date';
    expect(schema).toHaveProperty(`${date}.type`, 'string');
    expect(schema).not.toHaveProperty(`${date}.format`, 'date-time');
  });

  it('rejects empty lists and malformed times before saving any part of a batch', async () => {
    const { schema, assertCanSave, posts, execute } = setup();
    const invalidDates = [
      '',
      'not-a-date',
      '2026-12-15',
      '2026-02-29T10:00:00Z',
      '2026-12-15T24:00:00',
      '2026-12-15T10:60:00Z',
      '2026-12-15T10:00:00+00:60',
      '2026-12-15T10:00:00+24:00',
      '2026-12-15T10:00:00+01',
    ];
    for (const socialPost of [
      [],
      [{ ...post, postsAndComments: [] as const }],
      ...invalidDates.map((date) => [post, { ...post, date }]),
    ]) {
      expect(schema.safeParse({ socialPost }).success).toBe(false);
      expect(await execute(socialPost)).toMatchObject({ error: true });
    }
    expect(assertCanSave).not.toHaveBeenCalled();
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it.each([
    ['2027-03-28T01:30:00', '2027-03-28T01:30:00Z'],
    ['2027-06-08T09:00:00.239', '2027-06-08T09:00:00.239Z'],
    ['2027-10-31T01:30:00', '2027-10-31T01:30:00Z'],
    ['2027-06-08T10:00:00+01:00', '2027-06-08T10:00:00+01:00'],
    ['2027-06-08T05:00:00-04:00', '2027-06-08T05:00:00-04:00'],
    ['2027-06-08T10:00:00+0100', '2027-06-08T10:00:00+0100'],
  ])('keeps UTC calendar entries and explicit offsets unambiguous for %s', async (input, expected) => {
    const { posts, execute } = setup();
    await execute([{ ...post, date: input }]);
    // PostsRepository stores the result of dayjs(date).toDate().
    const sent = posts.createPost.mock.calls[0];
    expect(dayjs(sent[1].date).toDate().getTime()).toBe(Date.parse(expected));
    expect(posts.createPost).toHaveBeenCalledExactlyOnceWith(
      'workspace',
      expect.objectContaining({ type: 'draft', date: expected }),
      'MCP'
    );
  });

  it('preserves the proposed instant, plain text and HTML as drafts only', async () => {
    const { schema, posts, execute } = setup();
    const inputs = [
      { ...post, type: 'now' },
      {
        ...post,
        date: '2027-12-20T10:00:00',
        type: 'schedule',
        postsAndComments: [{ ...post.postsAndComments[0], content: '<p>Hello</p>' }],
      },
      { ...post, date: '2028-02-29T09:30:00.125Z' },
      { ...post, date: '2027-12-20T11:00:00+01:00' },
    ];
    expect(schema.parse({ socialPost: inputs }).socialPost[0]).toEqual(post);
    await execute(inputs);
    expect(posts.createPost).toHaveBeenCalledTimes(inputs.length);
    inputs.forEach(({ date }, index) => {
      const expected = index === 1 ? '2027-12-20T10:00:00Z' : date;
      expect(posts.createPost).toHaveBeenNthCalledWith(
        index + 1,
        'workspace',
        expect.objectContaining({ type: 'draft', date: expected }),
        'MCP'
      );
    });
  });

  // OURS (2026-12-21)
  it('passes on the writer’s own explanation and hides anything internal', async () => {
    const { posts, execute } = setup();
    posts.validatePosts.mockRejectedValueOnce(new BadRequestException('Integration with id sample-week not found'));
    expect(await execute([post])).toEqual({ output: { errors: expect.stringMatching(/^Nothing was saved\. Integration with id sample-week not found/) } });
    posts.createPost.mockRejectedValueOnce(new Error('Invalid `prisma.post.upsert()` invocation'));
    expect(await execute([post])).toEqual({ output: { errors: expect.stringMatching(/^Saving stopped before it finished\. Some drafts may/) } });
  });

  // OURS (2026-12-22)
  it('saves nothing for a past date or a channel this business doesn’t have, and names a setting the channel lacks', async () => {
    const { deps, posts, execute } = setup();
    expect(await execute([post, { ...post, date: '2020-01-04T10:00:00Z' }])).toEqual({ output: { errors: expect.stringMatching(/^Nothing was saved\. A suggested date is in the past/) } });
    expect(await execute([post, { ...post, integrationId: 'gone' }])).toEqual({ output: { errors: expect.stringMatching(/^Nothing was saved\..*no connected channel with the ID gone/) } });
    // an hour's grace, and a retry whose first attempt did save is still found
    expect(posts.createPost).not.toHaveBeenCalled();
    deps.connectorService.savedCopy.mockResolvedValueOnce({ id: 'copy', state: 'DRAFT' } as never);
    expect((await execute([{ ...post, date: '2020-01-04T10:00:00Z' }]) as any).output).toEqual([expect.objectContaining({ postId: 'copy', alreadySaved: true })]);
    expect(posts.createPost).not.toHaveBeenCalled();
    // part of a batch was saved before, so a new date for all of it would copy that part
    deps.connectorService.savedCopy.mockResolvedValueOnce({ id: 'copy', state: 'DRAFT' } as never);
    expect(await execute([post, { ...post, date: '2020-01-04T10:00:00Z' }])).toEqual({ output: { errors: expect.stringContaining('already in the calendar') } });
    expect(posts.createPost).not.toHaveBeenCalled();
    await execute([{ ...post, date: new Date(Date.now() - 30 * 60 * 1000).toISOString() }]);
    expect(posts.createPost).toHaveBeenCalledOnce();
    expect((await execute([{ ...post, settings: [{ key: 'madeUp', value: 1 }] }]) as any).warnings).toEqual([
      expect.stringContaining('no setting called madeUp'),
    ]);
    // the draft is saved by then, so a failed check can't hide it
    deps.connectorService.unknownSettings = () => { throw new Error('Invalid `prisma.x()` invocation'); };
    expect(await execute([post])).toEqual(expect.objectContaining({
      output: [expect.objectContaining({ status: 'waiting_for_review' })], warnings: [expect.stringContaining('could not be checked')],
    }));
  });

  // OURS (2026-12-22): Mastra sent "Required, Required" and its own JSON.
  it('names the field that is wrong and marks every failure as one, in plain words', async () => {
    const { tools } = setup();
    const plain = withPlainErrors({
      ...tools,
      thrown: createTool({ id: 'thrown', description: '', inputSchema: z.object({}), execute: async () => { throw new Error('Unknown platform.'); } }) as never,
      internal: createTool({ id: 'internal', description: '', inputSchema: z.object({}), execute: async () => { throw new Error('connect ECONNREFUSED 10.0.0.1:5432'); } }) as never,
      stopped: createTool({ id: 'stopped', description: '', inputSchema: z.object({}), execute: async () => ({ error: 'Media not found' }) }) as never,
      failedFile: createTool({ id: 'failedFile', description: '', inputSchema: z.object({}), execute: async () => ({ id: 'm', status: 'failed', error: 'Too large' }) }) as never,
    });
    const problems = (tool: string, input: unknown) =>
      (plain[tool].inputSchema as unknown as z.ZodTypeAny).safeParse(input).error?.issues.map((i) => i.message);
    expect(problems('saveDraftsForReview', { socialPost: [{ ...post, date: undefined, integrationId: 7 }] })).toEqual(
      expect.arrayContaining(['socialPost.0.date: Required', 'socialPost.0.integrationId: Expected string, received number']));
    expect(problems('saveDraftsForReview', { socialPost: [{ ...post, date: 'soon' }] })?.[0]).toMatch(/^Use a valid date and time in UTC/);
    expect(standardSchemaToJSONSchema(plain.saveDraftsForReview.inputSchema!, { io: 'input' }))
      .toEqual(standardSchemaToJSONSchema(tools.saveDraftsForReview.inputSchema!, { io: 'input' }));
    const run = (tool: string, input: unknown) => runWithContext({ requestId: 'test', auth: { id: 'workspace' } }, () =>
      plain[tool].execute!(input as never, { requestContext: new Map() } as never));
    expect(await run('saveDraftsForReview', { socialPost: [{ ...post, integrationId: 'gone' }] }))
      .toEqual({ error: true, message: expect.stringMatching(/^Nothing was saved/), validationErrors: {} });
    expect(await run('thrown', {})).toEqual({ error: true, message: 'Unknown platform.', validationErrors: {} });
    expect(await run('stopped', {})).toEqual({ error: true, message: 'Media not found', validationErrors: {} });
    expect((await run('internal', {}) as any).message).not.toContain('ECONNREFUSED');
    expect(await run('failedFile', {})).toEqual({ id: 'm', status: 'failed', error: 'Too large' });
  });

  it('still requires attachments and validates their paths even on drafts', () => {
    const { schema } = setup();
    for (const part of [{ content: 'Hello' }, { content: 'Hello', attachments: ['file.txt'] }]) {
      expect(schema.safeParse({ socialPost: [{ ...post, postsAndComments: [part] }] }).success).toBe(false);
    }
  });
});

// QA R12-003: with direct posting on, a batch with a channel disabled since
// saved the first posts before the disabled one was refused
describe('upstream schedule tool and a disabled channel', () => {
  it('checks every post before saving any', async () => {
    const integrations = {
      getIntegrationById: vi.fn(async (_org: string, id: string) => ({
        id, providerIdentifier: 'sandbox', name: 'Sandbox · Orb', customName: id === 'off' ? 'Orb' : null, disabled: id === 'off',
      })),
    };
    const posts = {
      validatePosts: vi.fn(async () => [{ valid: true, errors: true }]),
      createPost: vi.fn(async () => [{ postId: 'post-1', integration: 'live' }]),
    };
    const tool = new IntegrationSchedulePostTool(posts as never, integrations as never).run();
    // fields only upstream's own tool asks for
    const upstreamOnly = { isPremium: false, shortLink: false };
    const run = (type: string) => runWithContext({ requestId: 'test', auth: { id: 'workspace' } }, () =>
      tool.execute!({ socialPost: [{ ...post, ...upstreamOnly, integrationId: 'live', type }, { ...post, ...upstreamOnly, integrationId: 'off', type }] } as never,
        { requestContext: new Map() } as never)
    );
    for (const type of ['schedule', 'now']) {
      expect(await run(type)).toEqual({ output: { errors: expect.stringContaining('“Orb” is disabled') } });
    }
    expect(posts.createPost).not.toHaveBeenCalled();
    // drafts are still saved on it
    await run('draft');
    expect(posts.createPost).toHaveBeenCalledTimes(2);
  });
});
