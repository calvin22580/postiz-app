// OURS: a stand-in for the AI, used when no ANTHROPIC_API_KEY is set (local
// development, tests). It doesn't look at the photos: each one becomes a post
// with a fixed line, and its posts only ever go to Sandbox channels.
import { CheckedPosts, PhotoPostsInput, PhotoPostsMaker } from '@gitroom/nestjs-libraries/ours/photo-posts/makers/photo.posts.maker';
import { WrittenPost } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';

const LINES = [
  'A photo from one of our jobs. What do you think?',
  'Another one we were pleased with.',
  'We took this one to show you how it turned out.',
];

export class DemoPhotoPostsMaker implements PhotoPostsMaker {
  readonly name = 'demo' as const;

  async write({ photos, platforms }: PhotoPostsInput): ReturnType<PhotoPostsMaker['write']> {
    const names = photos.map((_, i) => String(i + 1)).filter((_, i) => photos[i]);
    return {
      raw: {
        photos: names.map((photo) => ({
          photo, shows: 'a demo photo', people: 'none' as const, private: 'none' as const, use: 'post' as const, question: '',
        })),
        posts: names.map((photo, i) => ({
          photos: [photo],
          texts: platforms.map((platform) => ({ platform, text: `Demo post: ${LINES[i % LINES.length]}` })),
        })),
      },
      usages: [],
    };
  }

  async check({ photos }: PhotoPostsInput, posts: WrittenPost[]): ReturnType<PhotoPostsMaker['check']> {
    const checked: CheckedPosts = {
      texts: posts.flatMap((p) => Object.entries(p.texts).map(([platform, text]) => ({ key: p.key, platform, ok: true, text }))),
      photos: photos.map((_, i) => ({ photo: String(i + 1), people: 'none' as const, private: 'none' as const })),
    };
    return { checked, usages: [] };
  }
}
