// OURS: a stand-in for a WordPress site's API, on localhost, for browser
// tests: signing in with an application password, and adding and listing
// posts. Set E2E_WORDPRESS_URL, E2E_WORDPRESS_USER and E2E_WORDPRESS_PASSWORD
// to run the same test against a throwaway WordPress instead, never a real site.
import http from 'node:http';
import { AddressInfo } from 'node:net';

export interface SitePost {
  id: number;
  status: string;
  link: string;
  title: { rendered: string };
  content: { rendered: string };
}

export const startTestWordpress = async () => {
  const url = process.env.E2E_WORDPRESS_URL;
  const username = process.env.E2E_WORDPRESS_USER || 'owner';
  const password = process.env.E2E_WORDPRESS_PASSWORD || 'abcd efgh ijkl mnop';
  const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  const site = (at: string, close: () => Promise<void>) => ({
    url: at,
    username,
    password,
    close,
    // every post on the site with this title, drafts included
    posts: async (title: string) => {
      const res = await fetch(`${at}/wp-json/wp/v2/posts?status=any&per_page=100`, { headers: { authorization } });
      return ((await res.json()) as SitePost[]).filter((p) => p.title.rendered === title);
    },
  });
  if (url) return site(url.replace(/\/$/, ''), async () => undefined);

  const posts: SitePost[] = [];
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url || '/', 'http://x');
    const json = (status: number, body: unknown) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.headers.authorization !== authorization) return json(401, { code: 'rest_not_logged_in', message: 'You are not currently logged in.' });
    if (pathname === '/wp-json/wp/v2/users/me') return json(200, { id: 1, name: 'owner', avatar_urls: {} });
    if (pathname === '/wp-json/wp/v2/types') return json(200, { post: { name: 'Posts', rest_base: 'posts' }, page: { name: 'Pages', rest_base: 'pages' } });
    if (pathname === '/wp-json/wp/v2/posts' && req.method === 'GET') return json(200, posts);
    if (pathname === '/wp-json/wp/v2/posts' && req.method === 'POST') {
      let text = '';
      for await (const chunk of req) text += chunk;
      const body = JSON.parse(text);
      const id = posts.length + 1;
      const post = {
        id,
        status: body.status,
        link: body.status === 'publish' ? `${address}/${body.slug}/` : `${address}/?p=${id}`,
        title: { rendered: body.title },
        content: { rendered: body.content },
      };
      posts.push(post);
      return json(201, post);
    }
    return json(404, { code: 'rest_no_route', message: 'No route was found.' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return site(address, () => new Promise<void>((resolve) => server.close(() => resolve())));
};
