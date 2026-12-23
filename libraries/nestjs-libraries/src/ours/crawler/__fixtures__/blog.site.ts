// OURS: a made-up café with a blog, for tests of reading a whole site. Not a
// real company, and none of the people named exist.
export const BLOG_ORIGIN = 'https://slowcorner.example';

const page = (title: string, body: string, head = '') =>
  `<!doctype html><html><head><title>${title}</title>${head}</head><body>
  <nav><a href="/">Home</a> <a href="/about">About</a> <a href="/prices">Prices</a> <a href="/private-events">Private events</a> <a href="/blog">Blog</a></nav>
  <main>${body}</main>
  <footer><p>Slow Corner Coffee, open every day from 8am to 4pm.</p></footer></body></html>`;

const posted = (date: string, headline: string) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [{ '@type': 'WebSite' }, { '@type': 'BlogPosting', headline, datePublished: `${date}T08:00:00+00:00`, author: { name: 'Priya Example' } }],
  })}</script>`;

export const BLOG_SITE: Record<string, string> = {
  '/robots.txt': `User-agent: *\nDisallow: /private-events\n\nSitemap: ${BLOG_ORIGIN}/sitemap.xml\n`,
  '/sitemap.xml': `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>${BLOG_ORIGIN}/sitemap-posts.xml</loc></sitemap><sitemap><loc>https://elsewhere.example/sitemap.xml</loc></sitemap></sitemapindex>`,
  '/sitemap-posts.xml': `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${BLOG_ORIGIN}/blog/winter-menu</loc><lastmod>2026-10-01</lastmod></url>
  <url><loc>${BLOG_ORIGIN}/blog/slow-coffee</loc><lastmod>2026-11-21</lastmod></url>
  <url><loc>${BLOG_ORIGIN}/blog/first-year</loc><lastmod>2024-06-01</lastmod></url></urlset>`,
  '/': page(
    'Slow Corner Coffee | Coffee in Exampleford',
    `<h1>Coffee worth slowing down for</h1>
    <p>We're a small coffee shop in Exampleford. We roast our own beans twice a week, and we'd rather make you one good cup than three quick ones.</p>
    <p>Come in, sit down and stay as long as you like. There's always a quiet table by the window.</p>
    <section class="testimonials-slider"><p>Best flat white in town! Jo Example</p></section>`
  ),
  '/about': page(
    'About Slow Corner',
    `<h1>Our story</h1><p>We opened in 2021 because we couldn't find a coffee shop in Exampleford that didn't rush us out of the door. Everything we do still comes back to that.</p>
    <p>We buy beans from four small farms and we pay them directly. We also run <a href="/classes/latte-art">latte art classes</a> for beginners. Classes cost £40 each and run on the first Sunday of the month.</p>`
  ),
  '/prices': page('Prices', '<div id="app"></div>').replace(/<footer>.*<\/footer>/, ''),
  '/classes/latte-art': page(
    'Latte art classes',
    `<h1>Latte art for beginners</h1><p>Two hours, six people and a lot of milk. Classes cost £45 each and run on the first Sunday of the month. You'll leave with a rosetta you can be proud of.</p>
    <p>Everything's included, so just bring yourself. We've a few spare aprons too, and there's cake at the end.</p>`
  ),
  '/private-events': page('Private events', '<p>Not for readers like us.</p>'),
  '/blog': page(
    'The Slow Corner blog',
    `<h1>From the corner</h1><p>Notes on coffee, cake and taking your time. We write one whenever we've got something worth saying, which turns out to be about twice a month.</p>
    <ul><li><a href="/blog/slow-coffee">Slow coffee, explained</a></li><li><a href="/blog/winter-menu">The winter menu</a></li></ul>
    <p>Looking for something older? It's all still here, back to the week we opened.</p>`
  ),
  '/blog/slow-coffee': page(
    'Slow coffee, explained',
    `<article><h1>Slow coffee, explained</h1><p class="byline">By Priya Example</p>
    <p>Good coffee isn't complicated. It just doesn't like being hurried. We grind every bag to order. We weigh every dose. Then we wait.</p>
    <p>If you only change one thing at home, let the kettle sit for a minute after it boils. You'll taste the difference straight away.</p></article>
    <section id="comments"><p>Sam Example: Loved this, thank you!</p></section>`,
    posted('2026-11-20', 'Slow coffee, explained')
  ),
  '/blog/winter-menu': page(
    'The winter menu',
    `<h1>The winter menu is here</h1><p>It's cold. We've made soup. There's a new gingerbread latte too, and yes, you can have it with oat milk.</p>
    <p>We tried eleven versions before we were happy with it. The twelfth had less sugar and more ginger, and that was that.</p>`
  ),
  '/blog/first-year': page(
    'Our first year',
    `<h1>Our first year</h1><p>A year ago we unlocked the door for the first time and hoped somebody would come in. You did. Thank you.</p>
    <p>We've roasted a lot of beans since then, burned a few of them, and learned most of your names along the way.</p>`,
    posted('2022-05-04', 'Our first year')
  ),
};

// `change` replaces pages for one test; null takes a page away
export const blogFetch =
  (change: Record<string, string | null> = {}) =>
  async (url: string): Promise<Response> => {
    const u = new URL(url);
    const site: Record<string, string | null> = { ...BLOG_SITE, ...change };
    const body = u.origin === BLOG_ORIGIN ? site[u.pathname] : undefined;
    if (!body) return new Response('not found', { status: 404 });
    const type = u.pathname.endsWith('.txt') ? 'text/plain' : u.pathname.endsWith('.xml') ? 'application/xml' : 'text/html; charset=utf-8';
    return new Response(body, { status: 200, headers: { 'content-type': type } });
  };
