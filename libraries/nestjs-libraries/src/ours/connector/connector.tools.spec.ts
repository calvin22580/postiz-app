// OURS (2026-12-12): exercise our descriptions and validation against the
// actual upstream tool schemas. Channel lookups and writes stay in memory.
import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import dayjs from 'dayjs';
import { standardSchemaToJSONSchema } from '@mastra/core/schema';
import type { z } from 'zod';
import { runWithContext } from '@gitroom/nestjs-libraries/chat/async.storage';
import { IntegrationListTool } from '@gitroom/nestjs-libraries/chat/tools/integration.list.tool';
import { PostsListTool } from '@gitroom/nestjs-libraries/chat/tools/posts.list.tool';
import { IntegrationSchedulePostTool } from '@gitroom/nestjs-libraries/chat/tools/integration.schedule.post';
import { connectorInstructions, connectorTools, POSTS_SHOWN } from '@gitroom/nestjs-libraries/ours/connector/connector.tools';

vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));

const post = {
  integrationId: 'sample-week',
  isPremium: false,
  date: '2026-12-15T10:00:00Z',
  shortLink: false,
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
  const tools = connectorTools({
    upstream,
    connectorService: {
      assertCanSave, deleteWaiting: vi.fn(), businessFacts: vi.fn(),
      channelRules: vi.fn(), supportsLookup: () => false, discordChannels: vi.fn(), pinterestBoards: vi.fn(),
      channelAvailability: vi.fn(), savingAllowed: vi.fn(), savedCopy: vi.fn(async () => null), postDetails: vi.fn(),
    },
    postsService: { validatePosts: posts.validatePosts, getPostsRecursively: vi.fn() } as never,
    profileOn: false, access: 'draft', allowDelete: true,
  });
  const save = tools.saveDraftsForReview;
  const execute = (socialPost: unknown[]) =>
    runWithContext({ requestId: 'test', auth: { id: 'workspace' } }, () =>
      save.execute!({ socialPost }, { requestContext: new Map() } as never)
    );
  return { tools, schema: save.inputSchema as unknown as z.AnyZodObject, assertCanSave, posts, execute };
};

describe('assistant connector tool guidance', () => {
  it('keeps the optional channel filter without pointing to an unavailable tool', () => {
    const { tools } = setup();
    const list = tools.integrationList;
    const schema = list.inputSchema as unknown as z.AnyZodObject;
    expect(list.description).not.toMatch(/groupList/i);
    expect(schema.shape.group.description).not.toMatch(/groupList/i);
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ group: 'customer-1' })).toEqual({ group: 'customer-1' });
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

  it('explains when to avoid saving, how to supply plain text and which drafts can be deleted', () => {
    const { tools, schema } = setup();
    for (const text of [connectorInstructions(tools), tools.saveDraftsForReview.description]) {
      expect(text).toMatch(/not for requests only to publish, skip approval or change a scheduled post/i);
      expect(text).toContain('one post only');
      expect(text).toMatch(/owner asks to save/i);
      expect(text).toContain('text, business, account, channel, destination, channel settings, links, media');
      expect(text).toContain('local date, time and time zone the owner has seen');
      expect(text).toMatch(/explicitly confirmed in this session\. Any change needs a new confirmation/);
      expect(text).toMatch(/identical save .*returns the existing post with alreadySaved instead of a copy/i);
      expect(text).toMatch(/changed retry saves a new draft.*calendar before retrying/i);
      expect(text).toContain('businessId');
      expect(text).toContain('Previews can differ from the editor');
      expect(text).toMatch(/calendar editor.*words, replies, links, media, destination and time/);
      expect(text).not.toContain('approveAt');
    }
    const content = schema.shape.socialPost.element.shape.postsAndComments.element.shape.content;
    expect(content.description).toMatch(/plain text/i);
    expect(tools.deleteWaitingAssistantDraft.description).toContain('any connected assistant');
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
        date: '2026-12-20T10:00:00',
        type: 'schedule',
        postsAndComments: [{ ...post.postsAndComments[0], content: '<p>Hello</p>' }],
      },
      { ...post, date: '2028-02-29T09:30:00.125Z' },
      { ...post, date: '2026-12-20T11:00:00+01:00' },
    ];
    expect(schema.parse({ socialPost: inputs }).socialPost[0]).toEqual(post);
    await execute(inputs);
    expect(posts.createPost).toHaveBeenCalledTimes(inputs.length);
    inputs.forEach(({ date }, index) => {
      const expected = index === 1 ? '2026-12-20T10:00:00Z' : date;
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

  it('still requires attachments and validates their paths even on drafts', () => {
    const { schema } = setup();
    for (const part of [{ content: 'Hello' }, { content: 'Hello', attachments: ['file.txt'] }]) {
      expect(schema.safeParse({ socialPost: [{ ...post, postsAndComments: [part] }] }).success).toBe(false);
    }
  });
});
