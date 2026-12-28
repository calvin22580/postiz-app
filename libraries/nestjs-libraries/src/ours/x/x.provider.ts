// OURS: X, where every request is charged to us (docs.x.com, pricing). A
// workspace has a number of posts and replies a month, and none with a link:
// send.rules.ts holds a post to both as it goes out, and the calendar says so
// when it is scheduled (charged.posts.service.ts). Left out, because they would
// cost us outside both limits: looking up an account while an @name is typed
// (the name can still be typed in full), reposts from the owner's other X
// accounts, reposts and replies once a post has enough likes, and long
// articles, which have no published price. Connecting (one look-up), uploads
// and how a post is sent are upstream's XProvider, unchanged. Registered in
// place of upstream's by one marked line in integrations/integration.manager.ts.
// @ts-ignore
import twitter from 'twitter-text';
import { BadBody } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { Rules } from '@gitroom/nestjs-libraries/chat/rules.description.decorator';
import { stripHtmlValidation } from '@gitroom/helpers/utils/strip.html.validation';
import { XProvider } from '@gitroom/nestjs-libraries/integrations/social/x.provider';
import type { SendRules } from '@gitroom/nestjs-libraries/ours/publishing/send.rules';
import { X_POSTS_A_MONTH } from './x.posts';

export const X_LINK_MESSAGE =
  'Links in X posts aren’t available yet, because X charges extra for them. Take the link out to schedule this post.';
export const X_ARTICLE_MESSAGE =
  'X articles aren’t available in Kanosena yet. Change this to an ordinary post to schedule it.';

// Endings in the `tlds` list that twitter-text 3.1.0 doesn't know are read as
// one that it does. Left out: three that aren't written in Latin letters. The
// mark some Windows files start with hides a link from it.
const known = (text: string) => text.replace(/\uFEFF/g, ' ').replace(/\.(?:amazon|kids|music|spa)(?![\w@-])/gi, '.com');

@Rules(
  [
    'X can have maximum 4 pictures, or maximum one video, it can also be without attachments.',
    'Never put a link or a web address in the post or its replies: X posts with links cannot be scheduled.',
    'Long-form articles are not available: leave post_type as post.',
    `Every business has ${X_POSTS_A_MONTH} X posts a month, and each reply in a thread counts as one.`,
  ].join(' ')
)
export class OursXProvider extends XProvider {
  override sending: SendRules = {
    ...this.sending,
    monthly: X_POSTS_A_MONTH,
    // X's own reading of what is a link: "kanosena.com" is one, with or
    // without https://, and an email address isn't. Its list of endings is
    // older than a few, and a full address, or one with www., is always one.
    refuses: (text) =>
      /(https?:\/\/|(?<![\w@])www\.)\S/i.test(text) || twitter.extractUrls(known(text)).length
        ? X_LINK_MESSAGE : undefined,
    wording: ({ body }) => (body && JSON.parse(String(body)).text) || '',
  };

  // The words too, so a list of posts says so before anything is saved, and
  // the editor opens the channel it is about.
  override async checkValidity(
    posts: { path: string }[][], settings: any, _additionalSettings?: any[], value: { content?: string }[] = []
  ) {
    if (settings?.post_type === 'article') return X_ARTICLE_MESSAGE;
    const refused = value.map(({ content }) =>
      this.sending.refuses?.(stripHtmlValidation('normal', content || '', true))).find(Boolean);
    return refused || super.checkValidity(posts, settings);
  }

  // One that was scheduled, or was being prepared, before articles were left out.
  override async postPending(...args: Parameters<XProvider['postPending']>) {
    this.refuseArticle(args[2][0]?.settings);
    return super.postPending(...args);
  }

  override async finalizePost(...args: Parameters<XProvider['finalizePost']>) {
    this.refuseArticle(args[1]?.settings);
    return super.finalizePost(...args);
  }

  private refuseArticle(settings: any) {
    if (settings?.post_type === 'article') {
      throw new BadBody(this.identifier, '{}', '{}', X_ARTICLE_MESSAGE);
    }
  }

  // For a post that went out before these were left out: nothing more to do.
  override async autoRepostPost() {
    return true;
  }

  override async autoPlugPost() {
    return true;
  }

  override async mention(): Promise<[]> {
    return [];
  }
}

// Upstream's decorators offer the reposts and replies from the class they are on.
Reflect.defineMetadata('custom:plug', [], OursXProvider.prototype);
Reflect.defineMetadata('custom:internal_plug', [], OursXProvider.prototype);
