// OURS: the kinds of website an approved blog post can go to (B2), each a
// channel the owner connects. Adding one means one entry here: its channel
// provider does the publishing. Squarespace and GoDaddy have no safe way in,
// so their owners copy the post.
export interface BlogSite {
  // the channel's provider (Integration.providerIdentifier)
  identifier: string;
  label: string;
  // the channel's own settings for this post; draft: saved there, not published
  settings: (title: string, draft: boolean) => Record<string, unknown>;
}

export const BLOG_SITES: BlogSite[] = [
  {
    identifier: 'wordpress',
    label: 'WordPress',
    // "posts" is WordPress's own name for blog posts, on every site
    settings: (title, draft) => ({ title, type: 'posts', status: draft ? 'draft' : 'publish' }),
  },
];

export const blogSiteFor = (identifier: string) => BLOG_SITES.find((s) => s.identifier === identifier);
