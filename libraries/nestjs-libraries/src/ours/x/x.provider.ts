// OURS: X, where every request is charged to us (docs.x.com, pricing). A
// workspace has a number of posts and replies a month, and none with a link:
// send.rules.ts holds a post to both as it goes out, and the calendar says so
// when it is scheduled (charged.posts.service.ts). What X charges for with
// neither limit is left out: looking up an account while an @name is typed
// (the name can still be typed in full), reposts from the owner's other X
// accounts, and long articles, which have no published price. Connecting, and
// how a post is sent, are upstream's XProvider, unchanged. Registered in place
// of upstream's by one marked line in integrations/integration.manager.ts.
// @ts-ignore
import twitter from 'twitter-text';
import { XProvider } from '@gitroom/nestjs-libraries/integrations/social/x.provider';
import type { SendRules } from '@gitroom/nestjs-libraries/ours/publishing/send.rules';
import { X_POSTS_A_MONTH } from './x.posts';

export const X_LINK_MESSAGE =
  'Links in X posts aren’t available yet, because X charges extra for them. Take the link out to schedule this post.';
export const X_ARTICLE_MESSAGE =
  'X articles aren’t available in Kanosena yet. Change this to an ordinary post to schedule it.';

export class OursXProvider extends XProvider {
  override sending: SendRules = {
    ...this.sending,
    monthly: X_POSTS_A_MONTH,
    // X's own reading of what is a link: "kanosena.com" is one, with or
    // without https://, and an email address isn't.
    refuses: (text) => (twitter.extractUrls(text).length ? X_LINK_MESSAGE : undefined),
    wording: ({ body }) => (body && JSON.parse(String(body)).text) || '',
  };

  override async checkValidity(posts: { path: string }[][], settings: any) {
    return settings?.post_type === 'article' ? X_ARTICLE_MESSAGE : super.checkValidity(posts, settings);
  }

  override async mention(): Promise<[]> {
    return [];
  }
}

// Upstream's decorator offers the reposts from the class it is on.
Reflect.defineMetadata('custom:internal_plug', [], OursXProvider.prototype);
