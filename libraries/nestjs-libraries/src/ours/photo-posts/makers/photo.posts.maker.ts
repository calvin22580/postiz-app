// OURS: the adapter between the photo posts service and whatever looks at the
// photos and writes. Claude is used when ANTHROPIC_API_KEY is set; otherwise a
// demo maker runs, and its posts only ever go to Sandbox channels.
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { CaptionFact, CaptionPlatform } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { RawPhotoPosts, SeenPhoto, WrittenPost } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';

export interface PhotoPostsInput {
  // small copies, in the order the owner sent them, called "1", "2" and so on.
  // null: it couldn't be opened
  photos: (Buffer | null)[];
  // the business profile, what the owner said they do, and their note
  facts: CaptionFact[];
  tone: string;
  platforms: CaptionPlatform[];
  // the first and about the last day they can go out, in words
  goOut: { first: string; last: string };
  // what brand memory has learned about how the owner likes posts written
  brief?: string;
  // the owner sent these photos again with a few words, so they want them used
  again?: boolean;
  // what we asked them about these photos, which the note answers
  asked?: string;
  // the words of posts these photos are already in
  before?: string[];
}

export interface PostProblem {
  key: string;
  platform: CaptionPlatform;
  problem: string;
}

export interface CheckedPosts {
  // the words to use, for each post and platform the checker read
  texts: { key: string; platform: string; ok: boolean; text: string }[];
  photos: SeenPhoto[];
}

export interface PhotoPostsMaker {
  readonly name: 'anthropic' | 'demo';
  write(input: PhotoPostsInput): Promise<{ raw: RawPhotoPosts; usages: AiCallUsage[] }>;
  // reads every post against its photos and the facts, and puts right what it can
  check(input: PhotoPostsInput, posts: WrittenPost[], problems: PostProblem[]): Promise<{ checked: CheckedPosts; usages: AiCallUsage[] }>;
}

// message: for the owner. A call that was billed but failed carries its usage.
export class PhotoPostsMakerError extends Error {
  constructor(message: string, public usages: AiCallUsage[] = []) {
    super(message);
  }
}
