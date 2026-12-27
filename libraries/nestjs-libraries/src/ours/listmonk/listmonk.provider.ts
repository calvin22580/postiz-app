// OURS: Listmonk channel that connects with a limited API user.
// Listmonk needs no developer app or review: the owner gives us the address of
// their own server and an API user they create there. Two things in upstream's
// provider stop that working (both seen on a real Listmonk server, 21/12/2026):
// - it checks the login by reading /api/settings, which needs the permission
//   to read the whole server's settings. An API user with only what posting
//   needs is told "Invalid credentials". We check the login by reading the
//   lists instead, which posting needs anyway, and name the channel after the
//   server's address.
// - it adds "/api/..." straight after the address the owner typed, so an
//   address ending in "/" fails on every call. We tidy the address first.
// Upstream also accepts an http:// address, which would send the token
// unencrypted; we ask for https://. And it leaves attached pictures and
// added posts out of the email; we stop the post and say so.
// The form also says which permissions to give. Everything else (campaign,
// lists, templates, statistics) is upstream's ListmonkProvider, unchanged.
// Registered in place of upstream's provider by one marked line in
// integrations/integration.manager.ts.
import dayjs from 'dayjs';
import { Integration } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { getSsrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { ListmonkDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/listmonk.dto';
import { ValidityMedia } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { ListmonkProvider } from '@gitroom/nestjs-libraries/integrations/social/listmonk.provider';
import { PostDetails } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

const tidyAddress = (url: string) => url.trim().replace(/\/+$/, '');

export class OursListmonkProvider extends ListmonkProvider {
  toolTip =
    'Sends email campaigns from your own Listmonk server to a list you choose.';

  // Same keys and checks as upstream, so upstream's posting code reads them
  // unchanged. Only the wording the owner sees is ours.
  override async customFields() {
    const fields = await super.customFields();
    const wording: Record<string, { label: string; hint: string }> = {
      url: {
        label: 'Listmonk address',
        hint: 'The address you open Listmonk at, for example https://news.yourbusiness.co.uk.',
      },
      username: {
        label: 'API username',
        hint: 'In Listmonk, go to Admin, Users, and add a user of type API. Its role needs to read lists and templates, and to read, manage and send campaigns.',
      },
      password: {
        label: 'API token',
        hint: 'Listmonk shows it once, when you save the API user. You can delete that user at any time to stop us posting.',
      },
    };
    return fields.map((field) => ({ ...field, ...wording[field.key] }));
  }

  // Upstream sends only the words, so anything attached to the post was shown
  // in the preview and then left out of the email without a word (seen on a
  // real Listmonk server, 23/12/2026). Posts added under the first were dropped
  // the same way: upstream has nothing that sends them.
  override async checkValidity(
    posts: Array<ValidityMedia[]>
  ): Promise<string | true> {
    if (posts.length > 1) {
      return 'Only the first post is sent as an email. On this channel’s tab (choose Edit content if you see it), remove the others';
    }
    return posts.some((media) => media?.length)
      ? 'Attached pictures and videos aren’t sent in an email. On this channel’s tab (choose Edit content if you see it), remove them and place pictures among the words'
      : true;
  }

  // `any`: upstream's return type allows only its own "Invalid credentials"
  override async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }): Promise<any> {
    const body: { url: string; username: string; password: string } =
      JSON.parse(Buffer.from(params.code, 'base64').toString());
    const url = tidyAddress(body.url);
    // Self-hosters on a private network (DISABLE_SSRF_PROTECTION) may use http
    if (
      !/^https:\/\//i.test(url) &&
      process.env.DISABLE_SSRF_PROTECTION !== 'true'
    ) {
      return 'The Listmonk address needs to start with https://, so your API token is never sent unencrypted.';
    }
    const basic = Buffer.from(`${body.username}:${body.password}`).toString(
      'base64'
    );

    try {
      const response = await fetch(`${url}/api/lists?per_page=1`, {
        headers: {
          Accept: 'application/json',
          Authorization: `Basic ${basic}`,
        },
        // @ts-ignore - undici-only option; blocks SSRF to internal IPs
        dispatcher: getSsrfSafeDispatcher(),
      });

      if (response.status === 401 || response.status === 403) {
        return 'Listmonk refused the login. Check the API username and token, and that its role can read lists.';
      }

      // Another website answers with a page, not JSON
      const { data } = (await response.json().catch(() => null)) || {};
      if (!response.ok || !Array.isArray(data?.results)) {
        return 'This address did not answer like a Listmonk server. Check the Listmonk address.';
      }

      const { host } = new URL(url);
      return {
        refreshToken: basic,
        expiresIn: dayjs().add(100, 'years').unix() - dayjs().unix(),
        accessToken: basic,
        id: Buffer.from(url).toString('base64'),
        name: host,
        picture: '',
        username: host,
      };
    } catch (err) {
      // Not the whole error: it can repeat a password typed in the address
      console.log('Listmonk login check failed:', (err as any)?.cause?.code);
      return 'Could not reach your Listmonk server. Check the Listmonk address and that the server is publicly accessible.';
    }
  }

  override async list(
    token: string,
    data: any,
    internalId: string,
    integration: Integration
  ) {
    return super.list(token, data, internalId, this.tidied(integration));
  }

  override async templates(
    token: string,
    data: any,
    internalId: string,
    integration: Integration
  ) {
    return super.templates(token, data, internalId, this.tidied(integration));
  }

  override async post(
    id: string,
    accessToken: string,
    postDetails: PostDetails<ListmonkDto>[],
    integration: Integration
  ) {
    return super.post(id, accessToken, postDetails, this.tidied(integration));
  }

  override async postAnalytics(
    integrationId: string,
    accessToken: string,
    postId: string,
    date: number,
    integration?: Integration
  ) {
    return super.postAnalytics(
      integrationId,
      accessToken,
      postId,
      date,
      integration?.customInstanceDetails
        ? this.tidied(integration)
        : integration
    );
  }

  // The details are stored as the owner typed them, so the address is tidied
  // each time they are read.
  private tidied(integration: Integration): Integration {
    const body = JSON.parse(
      AuthService.fixedDecryption(integration.customInstanceDetails!)
    );
    return {
      ...integration,
      customInstanceDetails: AuthService.fixedEncryption(
        JSON.stringify({ ...body, url: tidyAddress(body.url) })
      ),
    };
  }
}
