// OURS: the tools the assistant connector offers (connector.config.ts).
// Mostly upstream's own MCP tools (libraries/nestjs-libraries/src/chat/tools),
// picked and, where needed, wrapped:
// - integrationSchedulePostTool always saves drafts: every post waits for the
//   owner's approval in the app. Our M8 gate in PostsService.createPost
//   refuses anything else from MCP anyway; this makes it the only option the
//   assistant is offered, and says so.
// - deletePostTool only deletes a post the assistant saved that still waits.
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

export const WAITING_FOR_APPROVAL = 'waiting_for_approval';

export interface ConnectorToolDeps {
  // upstream's tools by name (LoadToolsService.loadTools())
  upstream: Record<string, ToolReturn>;
  connectorService: Pick<ConnectorService, 'assertCanSave' | 'deleteWaiting' | 'businessFacts'>;
  postsService: Pick<PostsService, 'validatePosts' | 'getPostsRecursively'>;
  profileOn: boolean;
  env?: NodeJS.ProcessEnv;
}

type Attachment = string | { path: string; alt?: string; thumbnail?: string; thumbnailTimestamp?: number };
interface SocialPostInput {
  integrationId: string;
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

// What the owner will have to fix before a saved post can be approved, in the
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

const saveForApprovalTool = (deps: ConnectorToolDeps) => {
  const upstream = deps.upstream.integrationSchedulePostTool;
  const name = connectorName(deps.env);
  const shape = (upstream.inputSchema as unknown as z.AnyZodObject).shape;
  const item = (shape.socialPost as z.ZodArray<z.AnyZodObject>).element;
  return createTool({
    id: 'integrationSchedulePostTool',
    description: `
Use this when the user wants to create social media posts on their connected channels. Every post is saved as a draft waiting for the owner's approval: nothing is published until the owner approves it in ${name}.
"date" is when the post should go out once approved, in UTC. Check each channel's rules and settings with the integrationSchema tool first.
Examples of the input shape:

A single LinkedIn post with one comment
- socialPost array length will be one
- postsAndComments array length will be two (one for the post, one for the comment)

5 Facebook posts each on individual days without comments
- socialPost array length will be 5
- postsAndComments array length will be one

Do not use this to update or delete existing posts.
On success, each item in output has the post id and a previewUrl, and approveAt is the page where the owner approves the posts. warnings lists anything the owner must fix before a post can be approved (for example a post that is too long for the platform).
`,
    mcp: {
      annotations: {
        title: 'Save posts for approval',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    inputSchema: z.object({
      socialPost: z.array(item.omit({ type: true })).describe('One item per post on one channel'),
    }),
    outputSchema: z.object({
      output: z
        .array(
          z.object({
            postId: z.string(),
            integration: z.string(),
            previewUrl: z.string(),
            status: z.string(),
          })
        )
        .or(z.object({ errors: z.string() })),
      approveAt: z.string().optional(),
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
        { socialPost: socialPost.map((p) => ({ ...p, type: 'draft' })) } as any,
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
          previewUrl: p.previewUrl,
          status: WAITING_FOR_APPROVAL,
        })),
        approveAt: reviewUrl(deps.env),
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
Use this when the user wants to delete a post that is still waiting for the owner's approval (a draft saved with integrationSchedulePostTool).
Find the post first with postsListTool (its state is DRAFT) and pass its "id".
It deletes the post on that one channel together with its comments.
Scheduled and published posts can't be deleted here: the owner manages them in ${name}.
The deletion cannot be undone. If the post cannot be deleted, the result contains output.errors explaining why.
`,
    mcp: {
      annotations: {
        title: 'Delete a post waiting for approval',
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
  const picked = Object.fromEntries(
    CONNECTOR_UPSTREAM_TOOLS.filter((key) => deps.upstream[key]).map((key) => [
      key,
      inOwnWords(deps.upstream[key], name, { description: descriptions[key] }),
    ])
  );
  return {
    ...picked,
    ...(deps.upstream.uploadFromUrlTool ? { uploadFromUrlTool: uploadFromUrlTool(deps) } : {}),
    integrationSchedulePostTool: saveForApprovalTool(deps),
    deletePostTool: deleteWaitingTool(deps),
    ...(deps.profileOn ? { businessProfileTool: businessProfileTool(deps) } : {}),
  } as Record<string, ToolReturn>;
};

// Told to the assistant when it connects (MCP server instructions).
export const connectorInstructions = (profileOn: boolean, env: NodeJS.ProcessEnv = process.env) => {
  const name = connectorName(env);
  return `${name} plans and schedules social media posts for a business. Posts saved through this connector wait for the owner's approval in ${name}; nothing is published until the owner approves it there.
Channels: integrationList. Each channel's rules and settings: integrationSchema.${
    profileOn ? ' Checked facts about the business: businessProfileTool.' : ''
  } Saving posts: integrationSchedulePostTool. Dates are in UTC.`;
};
