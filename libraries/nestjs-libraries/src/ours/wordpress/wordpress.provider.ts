// OURS: WordPress channel with a connect form an owner can follow safely.
// WordPress needs no developer app or review: the owner signs in with their
// username and an application password, which they can revoke on its own at any
// time. Upstream's form labels that field "Password", which invites an owner
// to type the one they sign in with (WordPress refuses it, with an error about
// security plug-ins). This asks for the application password by name and says
// where to make one. Upstream also names the channel after the WordPress user,
// so an owner sees "admin"; we name it after the site. And upstream accepts an
// http:// address, which would send the password unencrypted; we ask for
// https://. We also stop a post whose attached pictures or comments upstream
// would leave out. Everything else (login, articles, cover picture, categories
// and tags) is upstream's WordpressProvider, unchanged. Registered in place of
// upstream's provider by one marked line in integrations/integration.manager.ts.
import { ValidityMedia } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { WordpressProvider } from '@gitroom/nestjs-libraries/integrations/social/wordpress.provider';

export class OursWordpressProvider extends WordpressProvider {
  toolTip =
    'Connect with a WordPress application password, not the password you sign in with. Create one in WordPress under Users, Profile, Application Passwords.';

  // Same keys and checks as upstream, so upstream's login code reads them
  // unchanged. Only the wording the owner sees is ours.
  override async customFields() {
    const fields = await super.customFields();
    const wording: Record<string, { label: string; hint: string }> = {
      domain: {
        label: 'Website address',
        hint: 'Your WordPress site, for example https://yourbusiness.co.uk.',
      },
      username: {
        label: 'WordPress username',
        hint: 'The name you sign in to WordPress with. It needs to be allowed to publish posts.',
      },
      password: {
        label: 'Application password',
        hint: 'In WordPress, go to Users, Profile, Application Passwords, and add one for us. You can revoke it there at any time to stop us posting.',
      },
    };
    return fields.map((field) => ({
      ...field,
      ...wording[field.key],
    })) as typeof fields;
  }

  // Upstream sends only the words and the cover picture, so anything attached
  // to the post was shown in the preview and then left out of the article
  // without a word (seen on a real WordPress site, 23/12/2026). Comments were
  // dropped the same way: upstream has nothing that sends them.
  override async checkValidity(
    posts: Array<ValidityMedia[]>
  ): Promise<string | true> {
    if (posts.length > 1) {
      return 'Comments aren’t published with an article. On this channel’s tab (choose Edit content if you see it), remove them';
    }
    return posts.some((media) => media?.length)
      ? 'Attached pictures and videos aren’t published in an article. On this channel’s tab (choose Edit content if you see it), remove them and place pictures among the words'
      : true;
  }

  override async authenticate(params: {
    code: string;
    codeVerifier: string;
    refresh?: string;
  }) {
    const { domain }: { domain: string } = JSON.parse(
      Buffer.from(params.code, 'base64').toString()
    );
    // Self-hosters on a private network (DISABLE_SSRF_PROTECTION) may use http
    if (
      !/^https:\/\//i.test(domain.trim()) &&
      process.env.DISABLE_SSRF_PROTECTION !== 'true'
    ) {
      return 'The website address needs to start with https://, so your password is never sent unencrypted.';
    }

    const auth = await super.authenticate(params);
    if (typeof auth === 'string') {
      return auth;
    }
    return {
      ...auth,
      name: domain.trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''),
    };
  }
}
