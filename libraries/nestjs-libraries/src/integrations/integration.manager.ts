import 'reflect-metadata';

import { Injectable } from '@nestjs/common';
import { XProvider } from '@gitroom/nestjs-libraries/integrations/social/x.provider';
import { SocialProvider } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { LinkedinProvider } from '@gitroom/nestjs-libraries/integrations/social/linkedin.provider';
import { RedditProvider } from '@gitroom/nestjs-libraries/integrations/social/reddit.provider';
import { DevToProvider } from '@gitroom/nestjs-libraries/integrations/social/dev.to.provider';
import { HashnodeProvider } from '@gitroom/nestjs-libraries/integrations/social/hashnode.provider';
import { MediumProvider } from '@gitroom/nestjs-libraries/integrations/social/medium.provider';
import { FacebookProvider } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import { InstagramProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.provider';
import { YoutubeProvider } from '@gitroom/nestjs-libraries/integrations/social/youtube.provider';
import { TiktokProvider } from '@gitroom/nestjs-libraries/integrations/social/tiktok.provider';
import { TiktokBusinessProvider } from '@gitroom/nestjs-libraries/integrations/social/tiktok.business.provider';
import { PinterestProvider } from '@gitroom/nestjs-libraries/integrations/social/pinterest.provider';
import { DribbbleProvider } from '@gitroom/nestjs-libraries/integrations/social/dribbble.provider';
import { LinkedinPageProvider } from '@gitroom/nestjs-libraries/integrations/social/linkedin.page.provider';
import { ThreadsProvider } from '@gitroom/nestjs-libraries/integrations/social/threads.provider';
import { DiscordProvider } from '@gitroom/nestjs-libraries/integrations/social/discord.provider';
import { SlackProvider } from '@gitroom/nestjs-libraries/integrations/social/slack.provider';
import { MastodonProvider } from '@gitroom/nestjs-libraries/integrations/social/mastodon.provider';
import { BlueskyProvider } from '@gitroom/nestjs-libraries/integrations/social/bluesky.provider';
import { LemmyProvider } from '@gitroom/nestjs-libraries/integrations/social/lemmy.provider';
import { InstagramStandaloneProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.standalone.provider';
import { FarcasterProvider } from '@gitroom/nestjs-libraries/integrations/social/farcaster.provider';
import { TelegramProvider } from '@gitroom/nestjs-libraries/integrations/social/telegram.provider';
import { NostrProvider } from '@gitroom/nestjs-libraries/integrations/social/nostr.provider';
import { VkProvider } from '@gitroom/nestjs-libraries/integrations/social/vk.provider';
import { WordpressProvider } from '@gitroom/nestjs-libraries/integrations/social/wordpress.provider';
import { ListmonkProvider } from '@gitroom/nestjs-libraries/integrations/social/listmonk.provider';
import { GmbProvider } from '@gitroom/nestjs-libraries/integrations/social/gmb.provider';
import { KickProvider } from '@gitroom/nestjs-libraries/integrations/social/kick.provider';
import { TwitchProvider } from '@gitroom/nestjs-libraries/integrations/social/twitch.provider';
import { SocialAbstract } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { AutomationActionParams } from '@gitroom/nestjs-libraries/integrations/automation.decorator';
import { MoltbookProvider } from '@gitroom/nestjs-libraries/integrations/social/moltbook.provider';
import { SkoolProvider } from '@gitroom/nestjs-libraries/integrations/social/skool.provider';
import { WhopProvider } from '@gitroom/nestjs-libraries/integrations/social/whop.provider';
import { MeweProvider } from '@gitroom/nestjs-libraries/integrations/social/mewe.provider';
import { TumblrProvider } from '@gitroom/nestjs-libraries/integrations/social/tumblr.provider';
import { OursYoutubeProvider } from '@gitroom/nestjs-libraries/ours/youtube/youtube.provider'; // OURS (2026-12-09): YouTube with only the scopes we use
import { OursBlueskyProvider } from '@gitroom/nestjs-libraries/ours/bluesky/bluesky.provider'; // OURS (2026-12-09): Bluesky connect form asks for an app password
import { oursSocialProviders } from '@gitroom/nestjs-libraries/ours/ours.social.providers'; // OURS (2026-11-15): our extra providers (Sandbox)
import { OursLinkedinPageProvider } from '@gitroom/nestjs-libraries/ours/linkedin/linkedin.page.provider'; // OURS (2026-11-19): LinkedIn Page without OpenID Connect
import { OursTiktokProvider } from '@gitroom/nestjs-libraries/ours/tiktok/tiktok.provider'; // OURS (2026-12-09): TikTok with fewer scopes and TikTok's posting rules
import { OursDiscordProvider } from '@gitroom/nestjs-libraries/ours/discord/discord.provider'; // OURS (2026-12-11): Discord channel named after the owner's server
import { OursWordpressProvider } from '@gitroom/nestjs-libraries/ours/wordpress/wordpress.provider'; // OURS (2026-12-21): WordPress connect form asks for an application password
import { OursDevToProvider } from '@gitroom/nestjs-libraries/ours/devto/dev.to.provider'; // OURS (2026-12-21): DEV connect form says where to get the key
import { OursFacebookProvider } from '@gitroom/nestjs-libraries/ours/facebook/facebook.provider'; // OURS (2026-12-27): Facebook with views, comments and shares per post
import { OursListmonkProvider } from '@gitroom/nestjs-libraries/ours/listmonk/listmonk.provider'; // OURS (2026-12-21): Listmonk connects with a limited API user
import { OursTelegramProvider } from '@gitroom/nestjs-libraries/ours/telegram/telegram.provider'; // OURS (2026-12-26): Telegram connect for a bot that customers share
import { OursXProvider } from '@gitroom/nestjs-libraries/ours/x/x.provider'; // OURS (2026-12-26): X with a monthly number of posts and no links

export const socialIntegrationList: Array<SocialAbstract & SocialProvider> = [
  new OursXProvider(), // OURS (2026-12-26): was new XProvider(); X charges us for each post, so a workspace has a number a month and none with a link
  new LinkedinProvider(),
  new OursLinkedinPageProvider(), // OURS (2026-11-19): was new LinkedinPageProvider(); our app has only the Community Management API, so no openid/profile scopes
  new RedditProvider(),
  new InstagramProvider(),
  new InstagramStandaloneProvider(),
  new OursFacebookProvider(), // OURS (2026-12-27): was new FacebookProvider(); adds a post's views, comments and shares to its numbers while OURS_POST_RESULTS is on
  new ThreadsProvider(),
  new OursYoutubeProvider(), // OURS (2026-12-09): was new YoutubeProvider(); asks Google only for the three scopes we use (verification)
  new GmbProvider(),
  new OursTiktokProvider(), // OURS (2026-12-09): was new TiktokProvider(); 3 scopes, creator info, "Only me" until TikTok's audit
  new TiktokBusinessProvider(),
  new PinterestProvider(),
  new DribbbleProvider(),
  new OursDiscordProvider(), // OURS (2026-12-11): was new DiscordProvider(); names the channel after the owner's server, not our app, and keeps our brand in its messages
  new SlackProvider(),
  new KickProvider(),
  new TwitchProvider(),
  new MastodonProvider(),
  new OursBlueskyProvider(), // OURS (2026-12-09): was new BlueskyProvider(); connect form asks for an app password, not the main password
  new LemmyProvider(),
  new FarcasterProvider(),
  new OursTelegramProvider(), // OURS (2026-12-26): was new TelegramProvider(); our own connect step for a bot that customers share
  new NostrProvider(),
  new VkProvider(),
  new MediumProvider(),
  new OursDevToProvider(), // OURS (2026-12-21): was new DevToProvider(); connect form says where to get the key
  new HashnodeProvider(),
  new OursWordpressProvider(), // OURS (2026-12-21): was new WordpressProvider(); connect form asks for an application password, not the main password
  new OursListmonkProvider(), // OURS (2026-12-21): was new ListmonkProvider(); connects without the permission to read the server's settings, and with an address ending in "/"
  new MoltbookProvider(),
  new WhopProvider(),
  new SkoolProvider(),
  new MeweProvider(),
  new TumblrProvider(),
  ...oursSocialProviders(), // OURS (2026-11-15): our extra providers (Sandbox), env-gated
  // new MastodonCustomProvider(),
];

@Injectable()
export class IntegrationManager {
  // Both are env-driven so cloud and self-hosted instances can differ:
  // HIDDEN_PROVIDERS ("tiktok,x") hides providers from the add-channel screen,
  // MIGRATE_PROVIDERS ("tiktok:tiktok-business") routes a reconnect of the old
  // provider through the new provider's OAuth and migrates the channel in
  // place, keeping its id, scheduled posts and settings.
  isHiddenProvider(identifier: string) {
    return (process.env.HIDDEN_PROVIDERS || '')
      .split(',')
      .map((p) => p.trim())
      .includes(identifier);
  }

  // Note: a target provider that implements `reConnect` is not supported - the
  // connect callback would run reConnect with the old app-scoped id before the
  // migration is attempted.
  getMigrationTarget(identifier: string): string | undefined {
    const [, target] =
      (process.env.MIGRATE_PROVIDERS || '')
        .split(',')
        .map((p) => p.trim().split(':'))
        .find(([from, to]) => from === identifier && !!to) || [];

    return target &&
      target !== identifier &&
      this.getAllowedSocialsIntegrations().includes(target)
      ? target
      : undefined;
  }

  // Reverse lookup of MIGRATE_PROVIDERS: the providers whose channels a fresh
  // connect of `identifier` should adopt instead of creating a duplicate.
  getMigrationSources(identifier: string): string[] {
    return (process.env.MIGRATE_PROVIDERS || '')
      .split(',')
      .map((p) => p.trim().split(':'))
      .filter(
        ([from, to]) =>
          to === identifier &&
          !!from &&
          from !== identifier &&
          this.getAllowedSocialsIntegrations().includes(from)
      )
      .map(([from]) => from);
  }

  async getAllIntegrations() {
    return {
      social: await Promise.all(
        socialIntegrationList
          .filter((p) => !this.isHiddenProvider(p.identifier))
          .map(async (p) => ({
            name: p.name,
            identifier: p.identifier,
            toolTip: p.toolTip,
            editor: p.editor,
            isExternal: !!p.externalUrl,
            isWeb3: !!p.isWeb3,
            isChromeExtension: !!p.isChromeExtension,
            analyticsDays: p.analyticsDays?.() || [],
            ...(p.extensionCookies
              ? { extensionCookies: p.extensionCookies }
              : {}),
            ...(p.customFields ? { customFields: await p.customFields() } : {}),
          }))
      ),
      article: [] as any[],
    };
  }

  getAllTools(): {
    [key: string]: {
      description: string;
      dataSchema: any;
      methodName: string;
    }[];
  } {
    return socialIntegrationList.reduce(
      (all, current) => ({
        ...all,
        [current.identifier]:
          Reflect.getMetadata('custom:tool', current.constructor.prototype) ||
          [],
      }),
      {}
    );
  }

  // POST /integrations/function runs a provider method by name with the
  // channel's token as its first argument, so only @Tool methods and the ones
  // marked @DashboardFunction may be run that way.
  isDashboardCallable(provider: SocialProvider, methodName: string) {
    if (typeof (provider as any)[methodName] !== 'function') {
      return false;
    }

    const isTool = this.getAllTools()[provider.identifier]?.some(
      (p) => p.methodName === methodName
    );

    return (
      isTool ||
      !!Reflect.getMetadata(
        'custom:dashboard_function',
        provider.constructor.prototype,
        methodName
      )
    );
  }

  getAllRulesDescription(): {
    [key: string]: string;
  } {
    return socialIntegrationList.reduce(
      (all, current) => ({
        ...all,
        [current.identifier]:
          Reflect.getMetadata(
            'custom:rules:description',
            current.constructor
          ) || '',
      }),
      {}
    );
  }

  getAllPlugs() {
    return socialIntegrationList
      .map((p) => {
        return {
          name: p.name,
          identifier: p.identifier,
          plugs: (
            Reflect.getMetadata('custom:plug', p.constructor.prototype) || []
          )
            .filter((f: any) => !f.disabled)
            .map((p: any) => ({
              ...p,
              fields: p.fields.map((c: any) => ({
                ...c,
                validation: c?.validation?.toString(),
              })),
            })),
        };
      })
      .filter((f) => f.plugs.length);
  }

  // The providers that can run automations and the actions each one has
  getAllAutomations(): {
    name: string;
    identifier: string;
    actions: (AutomationActionParams & { methodName: string })[];
  }[] {
    return socialIntegrationList
      .filter(
        (p) => !!p.automationEvents && !this.isHiddenProvider(p.identifier)
      )
      .map((p) => ({
        name: p.name,
        identifier: p.identifier,
        actions:
          Reflect.getMetadata('custom:automation', p.constructor.prototype) ||
          [],
      }))
      .filter((p) => p.actions.length);
  }

  getInternalPlugs(providerName: string) {
    const p = socialIntegrationList.find((p) => p.identifier === providerName)!;
    return {
      internalPlugs:
        (
          Reflect.getMetadata(
            'custom:internal_plug',
            p.constructor.prototype
          ) || []
        ).filter((f: any) => !f.disabled) || [],
    };
  }

  getAllowedSocialsIntegrations() {
    return socialIntegrationList.map((p) => p.identifier);
  }

  // Providers that connect with a plain redirect to the platform - nothing to
  // type or install first - so following a link is enough (the same ones the
  // invite links of the add-channel screen offer)
  getLinkableSocialsIntegrations() {
    return socialIntegrationList
      .filter(
        (p) =>
          !this.isHiddenProvider(p.identifier) &&
          !p.externalUrl &&
          !p.customFields &&
          !p.isWeb3 &&
          !p.isChromeExtension
      )
      .map((p) => p.identifier);
  }
  getSocialIntegration(integration: string): SocialProvider {
    return socialIntegrationList.find((i) => i.identifier === integration)!;
  }
}
