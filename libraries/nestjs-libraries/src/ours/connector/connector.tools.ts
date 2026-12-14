// OURS (2026-12-14): separate the read-only tool registry from draft access.
// OURS (2026-12-12): the tools the assistant connector offers (connector.config.ts).
// Mostly upstream's own MCP tools (libraries/nestjs-libraries/src/chat/tools),
// picked and, where needed, wrapped:
// - integrationSchedulePostTool only saves independent drafts for the owner
//   to review in the calendar. Our M8 gate in PostsService.createPost
//   refuses anything else from MCP anyway; this makes it the only option the
//   assistant is offered, and says so.
// - deletePostTool only deletes a waiting draft saved by an assistant in this workspace.
// - the rest keep their behaviour, in words that name this app rather than
//   upstream's product, CLI and docs (inOwnWords).
// - businessProfileTool (ours) reads the checked business profile.
// Left out on purpose: AI image and video generation and clipping (upstream's
// paid services, and not allowed in Claude's directory), connecting channels,
// changing scheduled posts, customer groups and the in-app agent.
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import type { ToolReturn } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import type { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import type { ConnectorService } from '@gitroom/nestjs-libraries/ours/connector/connector.service';
import { connectorName, reviewUrl } from '@gitroom/nestjs-libraries/ours/connector/connector.config';

// Upstream tools offered with their own behaviour (in our words).
export const CONNECTOR_UPSTREAM_TOOLS = [
  'integrationList',
  'integrationSchema',
  'triggerTool',
  'postsListTool',
  'mediaListTool',
  'mediaStatusTool',
] as const;

export interface ConnectorToolDeps {
  // upstream's tools by name (LoadToolsService.loadTools())
  upstream: Record<string, ToolReturn>;
  connectorService: Pick<ConnectorService, 'assertCanSave' | 'deleteWaiting' | 'businessFacts'>;
  postsService: Pick<PostsService, 'validatePosts' | 'getPostsRecursively'>;
  profileOn: boolean;
  readOnly?: boolean;
  env?: NodeJS.ProcessEnv;
}

type Attachment = string | { path: string; alt?: string; thumbnail?: string; thumbnailTimestamp?: number };
interface SocialPostInput {
  integrationId: string;
  date: string;
  settings: { key: string; value: any }[];
  postsAndComments: { content: string; attachments?: Attachment[] }[];
  [key: string]: any;
}

const toMedia = (a: Attachment) => (typeof a === 'string' ? { path: a } : a);

// The organisation the token belongs to, read the way upstream's tools do.
const orgId = (inputData: unknown, context: unknown) => {
  checkAuth(inputData, context);
  try {
    return JSON.parse((context as any)?.requestContext?.get('organization'))?.id as string | undefined;
  } catch {
    return undefined;
  }
};

const NO_ORG = 'This connection is not linked to a business. Connect again.';

// What the owner will have to fix before a saved post can be scheduled, in the
// same words upstream's schedule tool uses for scheduled posts. Drafts are
// saved either way.
export const draftWarnings = async (
  postsService: ConnectorToolDeps['postsService'],
  organizationId: string,
  socialPost: SocialPostInput[]
) => {
  const warnings: string[] = [];
  for (const platform of socialPost) {
    const settings = (platform.settings || []).reduce(
      (acc, s) => ({ ...acc, [s.key]: s.value }),
      {} as Record<string, any>
    );
    const [validation] = await postsService.validatePosts(organizationId, [
      {
        integration: { id: platform.integrationId },
        settings,
        value: (platform.postsAndComments || []).map((p) => ({
          content: p.content,
          image: (p.attachments || []).map(toMedia),
        })),
      } as any,
    ]);
    if (!validation || validation.emptyContent) {
      continue;
    }
    if (!validation.valid) {
      warnings.push(`${validation.name}: ${validation.settingsError || 'Please fix your settings'}`);
    } else if (validation.errors !== true) {
      warnings.push(`${validation.name}: ${validation.errors}`);
    } else if (validation.tooLong) {
      warnings.push(`${validation.name}: The maximum characters is ${validation.maximumCharacters}`);
    }
  }
  return warnings;
};

const SAVE_GUIDANCE =
  'Use integrationSchedulePostTool to save independent drafts for review. Do not call it when asked only to publish, skip approval or change a scheduled post. Each draft can contain one post only. The owner can add replies in the calendar editor. Never turn replies into separate posts.';

const ONE_POST =
  'Nothing was saved. Include exactly one post in each postsAndComments list. The owner can add replies in the calendar editor where supported.';

const REVIEW_GUIDANCE =
  'Previews are partial. Ask the owner to open each draft in the calendar editor, check all the words, replies, links, media, destination and time, and schedule it only there.';

// Calendar timestamps omit the UTC suffix. Validate inside a refinement so
// clients don't enforce JSON Schema's stricter date-time format on them.
const draftTime = z.string().datetime({ local: true, offset: true });

// The calendar reports UTC without 'Z'. The post repository parses a bare
// time in the server's local zone, which can move a draft across a clock change.
const explicitTime = (date: string) => /(?:Z|[+-]\d{2}:?\d{2})$/i.test(date) ? date : date + 'Z';

const saveDraftTool = (deps: ConnectorToolDeps) => {
  const upstream = deps.upstream.integrationSchedulePostTool;
  const name = connectorName(deps.env);
  const shape = (upstream.inputSchema as unknown as z.AnyZodObject).shape;
  const item = (shape.socialPost as z.ZodArray<z.AnyZodObject>).element;
  const part = (item.shape.postsAndComments as z.ZodArray<z.AnyZodObject>).element;
  const draft = item.omit({ type: true }).extend({
    date: (item.shape.date as z.ZodString)
      .refine(
        // Zod checks the calendar and clock, Date.parse also checks the offset.
        (value) => draftTime.safeParse(value).success && Number.isFinite(Date.parse(explicitTime(value))),
        'Use a valid date and time in UTC, for example 2026-12-15T10:00:00Z'
      )
      .describe('Proposed publication time in UTC, for example 2026-12-15T10:00:00Z'),
    postsAndComments: z
      .array(
        part.extend({
          content: part.shape.content.describe(
            'Plain text or HTML. For HTML use p for paragraphs, h1, h2, h3, li, ul, u or strong (do not combine u and strong). Use img only for channels that require inline pictures and span only for mentions in the exact format returned by the channel.'
          ),
        })
      )
      // The upstream writer saves each part separately. A reply could arrive
      // after the owner opened the main draft. Validate the entire batch first.
      .min(1, ONE_POST)
      .max(1, ONE_POST)
      .describe('Exactly one post. Replies and comments can only be added in the calendar editor.'),
  });
  return createTool({
    id: 'integrationSchedulePostTool',
    description: `
${SAVE_GUIDANCE}
This tool cannot publish, schedule, update or delete posts. Check the channel's rules and settings with integrationSchema first.
Supply one socialPost item per independent draft per channel, with a suggested UTC date and time. Put exactly one post in postsAndComments.
Explain any warnings. Send the owner to reviewAt in ${name} to choose “Open in calendar”. ${REVIEW_GUIDANCE}
`,
    mcp: {
      annotations: {
        title: 'Save drafts for calendar review',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    inputSchema: z.object({
      socialPost: z.array(draft).min(1).describe('One item per post on one channel'),
    }),
    outputSchema: z.object({
      output: z
        .array(
          z.object({
            postId: z.string(),
            integration: z.string(),
            status: z.literal('waiting_for_review'),
          })
        )
        .or(z.object({ errors: z.string() })),
      reviewAt: z.string().optional(),
      warnings: z.array(z.string()).optional(),
    }),
    execute: async (inputData, context) => {
      const organizationId = orgId(inputData, context);
      if (!organizationId) {
        return { output: { errors: NO_ORG } };
      }
      try {
        await deps.connectorService.assertCanSave(organizationId);
      } catch (e) {
        return { output: { errors: (e as Error).message } };
      }
      const socialPost = inputData.socialPost as SocialPostInput[];
      const result = (await upstream.execute!(
        { socialPost: socialPost.map((p) => ({ ...p, date: explicitTime(p.date), type: 'draft' })) } as any,
        context as any
      )) as any;
      if (!Array.isArray(result?.output)) {
        // upstream's own error ({ output: { errors } }) or a validation message
        return result?.output
          ? result
          : { output: { errors: result?.message || 'The posts could not be saved.' } };
      }
      const warnings = await draftWarnings(deps.postsService, organizationId, socialPost);
      return {
        output: result.output.map((p: any) => ({
          postId: p.postId,
          integration: p.integration,
          status: 'waiting_for_review' as const,
        })),
        reviewAt: reviewUrl(deps.env),
        ...(warnings.length ? { warnings } : {}),
      };
    },
  });
};

const deleteWaitingTool = (deps: ConnectorToolDeps) => {
  const name = connectorName(deps.env);
  return createTool({
    id: 'deletePostTool',
    description: `
Use this when the user asks to delete a draft. It can delete posts saved by any connected assistant in this workspace while they are still drafts.
Find the main post with postsListTool and pass its "id". The DRAFT state alone does not show who saved it.
It deletes the post on that one channel together with its comments. Ask the owner to close any open editor for that draft first.
This tool cannot delete scheduled or published posts. The owner manages them in ${name}.
The deletion cannot be undone. If the post cannot be deleted, the result contains output.errors explaining why.
`,
    mcp: {
      annotations: {
        title: 'Delete an assistant draft',
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    inputSchema: z.object({
      id: z.string().describe('The "id" of the post to delete'),
    }),
    outputSchema: z.object({
      output: z.object({ postId: z.string() }).or(z.object({ errors: z.string() })),
    }),
    execute: async (inputData, context) => {
      const organizationId = orgId(inputData, context);
      if (!organizationId) {
        return { output: { errors: NO_ORG } };
      }
      const [post] = await deps.postsService.getPostsRecursively(
        inputData.id,
        false,
        organizationId,
        true
      );
      if (!post) {
        return { output: { errors: 'Post not found' } };
      }
      if (post.parentPostId) {
        return { output: { errors: 'This id belongs to a comment, pass the id of the main post' } };
      }
      try {
        return { output: await deps.connectorService.deleteWaiting(organizationId, post.group) };
      } catch (e) {
        return { output: { errors: (e as Error).message } };
      }
    },
  });
};

// Upstream's words name upstream's product, its CLI and its docs; the owner
// only knows this app.
export const ownWords = (text: string, name: string) =>
  text
    .replace(
      /upload local or private files with the Postiz CLI[\s\S]*$/,
      `the owner can upload local or private files to the media library in ${name}`
    )
    .replace(/\bPostiz\b/g, name);

const withOwnErrors = (result: any, name: string) => {
  if (typeof result?.error === 'string') {
    return { ...result, error: ownWords(result.error, name) };
  }
  if (typeof result?.output?.errors === 'string') {
    return { ...result, output: { ...result.output, errors: ownWords(result.output.errors, name) } };
  }
  return result;
};

// An upstream tool as it is, with its description, field descriptions (when
// given) and error messages in our words.
const inOwnWords = (
  tool: ToolReturn,
  name: string,
  own: { description?: string; inputSchema?: z.AnyZodObject } = {}
) =>
  createTool({
    id: tool.id,
    description: own.description ?? ownWords(tool.description, name),
    mcp: tool.mcp,
    inputSchema: own.inputSchema ?? (tool.inputSchema as any),
    outputSchema: tool.outputSchema as any,
    execute: async (inputData, context) => {
      try {
        return withOwnErrors(await tool.execute!(inputData as any, context as any), name);
      } catch (e) {
        throw new Error(ownWords((e as Error)?.message || String(e), name));
      }
    },
  });

const ownDescriptions = (name: string): Partial<Record<string, string>> => ({
  integrationList: 'List connected channels in this workspace. Omit the group filter to list them all.',
  integrationSchema: 'Check a channel’s rules, character limit and settings before drafting a post. Use triggerTool for lookups listed in tools, including IDs and mentions.',
  mediaStatusTool: `Check whether a media uploaded with adjust set to true finished adjusting to the platforms' limits, using the media id returned by uploadFromUrlTool.
Only a media with the status "processing" needs checking: wait about 10 seconds and call again. Don't save a post with its path until it is "ready": a post that goes out while it is processing uses the original, unadjusted file.
"ready" means the adjusted file is in place at the same path. "ready" with a warning means the adjustment failed and the original file was kept and will be used.`,
  uploadFromUrlTool: `Upload a remote image or video into the media library from a public http(s) URL.
Local or private files cannot be fetched by this tool: the owner can upload them to the media library in ${name}, and mediaListTool then finds them.
Use this before saving a post when the user gives an external media URL, so the attachment passes the upload-domain validation. Returns the hosted media { id, path, status } to use as an attachment (or as the src of an <img> in the content, when the channel rules say pictures go inside the content), or { error } on failure.
Set adjust to true (off by default) to adjust the media to the platforms' limits after the upload: videos are scaled and re-encoded to H.264 MP4, images are only scaled down. With adjust the status is "processing" until the adjusted file replaces the original at the same path, usually within seconds: check it with mediaStatusTool and the returned id.`,
});

const uploadFromUrlTool = (deps: ConnectorToolDeps) => {
  const upstream = deps.upstream.uploadFromUrlTool;
  const name = connectorName(deps.env);
  return inOwnWords(upstream, name, {
    description: ownDescriptions(name).uploadFromUrlTool,
    inputSchema: (upstream.inputSchema as unknown as z.AnyZodObject).extend({
      url: z
        .string()
        .url()
        .describe(
          'The public http(s) URL of the image or video to upload. Local files and private addresses are not supported'
        ),
    }),
  });
};

const businessProfileTool = (deps: ConnectorToolDeps) => {
  const name = connectorName(deps.env);
  return createTool({
    id: 'businessProfileTool',
    description: `Read the business's profile in ${name}: the facts the owner has checked (what the business does, its services, location, opening hours, contact details and similar), each with where it came from, and style notes learnt from the owner's edits when there are any. Use it when writing posts about the business.`,
    mcp: {
      annotations: {
        title: 'Read business profile',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    inputSchema: z.object({}),
    outputSchema: z.object({
      facts: z.record(z.string(), z.array(z.object({ value: z.string(), source: z.string() }))),
      styleNotes: z.string().nullable(),
      note: z.string().optional(),
    }),
    execute: async (inputData, context) => {
      const organizationId = orgId(inputData, context);
      if (!organizationId) {
        return { facts: {}, styleNotes: null, note: NO_ORG };
      }
      return deps.connectorService.businessFacts(organizationId);
    },
  });
};

export const connectorTools = (deps: ConnectorToolDeps): Record<string, ToolReturn> => {
  const name = connectorName(deps.env);
  const descriptions = ownDescriptions(name);
  // triggerTool can refresh credentials and disconnect a channel. Keep
  // the read list explicit so adding an upstream tool never adds read access.
  const allowed = deps.readOnly
    ? ['integrationList', 'integrationSchema', 'postsListTool', 'mediaListTool', 'mediaStatusTool']
    : CONNECTOR_UPSTREAM_TOOLS;
  if (deps.readOnly) {
    descriptions.integrationSchema = 'Check a channel’s rules, character limit and settings. Provider lookups are unavailable with read-only access.';
    descriptions.mediaStatusTool = 'Check the status of an existing media item by its ID.';
  }
  const picked = Object.fromEntries(
    allowed.filter((key) => deps.upstream[key]).map((key) => {
      const tool = deps.upstream[key];
      const schema = tool.inputSchema as unknown as z.AnyZodObject;
      const inputSchema = key === 'integrationList' && schema.shape.group
        ? schema.extend({ group: schema.shape.group.describe('Optional customer group ID, if already known') })
        : undefined;
      return [key, inOwnWords(tool, name, { description: descriptions[key], inputSchema })];
    })
  );
  const profile = deps.profileOn ? { businessProfileTool: businessProfileTool(deps) } : {};
  if (deps.readOnly) return { ...picked, ...profile } as Record<string, ToolReturn>;
  return {
    ...picked,
    ...(deps.upstream.uploadFromUrlTool ? { uploadFromUrlTool: uploadFromUrlTool(deps) } : {}),
    integrationSchedulePostTool: saveDraftTool(deps),
    deletePostTool: deleteWaitingTool(deps),
    ...profile,
  } as Record<string, ToolReturn>;
};

// Told to the assistant when it connects (MCP server instructions).
export const connectorInstructions = (profileOn: boolean, env: NodeJS.ProcessEnv = process.env, readOnly = false) => {
  if (readOnly) {
    return `This connection is read-only. You cannot save or delete drafts, upload media, run provider lookups, schedule or publish posts.${
      profileOn ? ' Use businessProfileTool for checked business facts and writing preferences.' : ''
    }`;
  }
  const name = connectorName(env);
  return `${SAVE_GUIDANCE} You cannot approve, schedule or publish posts in ${name}. Dates are suggestions in UTC. ${REVIEW_GUIDANCE}
Use integrationList for connected channels and integrationSchema for their rules and settings.${
    profileOn ? ' Use businessProfileTool for checked business facts, their sources and any writing preferences.' : ''
  }`;
};
