// OURS: Discord channel named after the owner's server, with our brand in its
// messages. Discord needs no review for posting: the owner adds our bot to
// their server through Discord's own screen, then picks a channel per post.
// Upstream names every connected server after our Discord application (so an
// owner's channel list would show "Kanosena" with our bot's picture, however
// many servers they connect) and one of its error messages names Postiz.
// This names the channel after the server, with the server's icon, and puts
// our brand in the messages the owner sees. (Upstream's repository writes the
// name only when a channel is first created, so a reconnect of an existing
// channel updates its picture but keeps its name.) Connect, channels, posting and
// refresh are upstream's DiscordProvider, unchanged. Names suggested after
// an @ always come from the connected server. Registered in place of
// upstream's provider by one marked line in integrations/integration.manager.ts.
import { DiscordProvider } from '@gitroom/nestjs-libraries/integrations/social/discord.provider';
import { rebrandText } from '@gitroom/nestjs-libraries/ours/brand/brand';
import type { MentionNames } from '@gitroom/nestjs-libraries/ours/channels/mention.names';

export class OursDiscordProvider extends DiscordProvider implements MentionNames {
  freshMentions = true;

  override async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    const auth = await super.authenticate(params);
    const server = await this.serverDetails(auth.id);
    if (!server?.name) {
      return auth;
    }

    return {
      ...auth,
      name: server.name,
      // No icon: '' so the app shows its default picture, not our bot's.
      picture: server.icon
        ? `https://cdn.discordapp.com/icons/${server.id}/${server.icon}.png`
        : '',
    };
  }

  // Same bot token upstream uses to list the server's channels. A failure
  // keeps upstream's name and picture rather than failing the connect.
  private async serverDetails(
    id: string
  ): Promise<{ id: string; name?: string; icon?: string | null } | undefined> {
    try {
      const response = await fetch(`https://discord.com/api/guilds/${id}`, {
        headers: {
          Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN_ID}`,
        },
      });
      return response.ok ? await response.json() : undefined;
    } catch {
      return undefined;
    }
  }

  // Upstream's messages are shown to the owner: keep our brand in them.
  override handleErrors(body: string) {
    const handled = super.handleErrors(body);
    return handled ? { ...handled, value: rebrandText(handled.value) } : handled;
  }
}
