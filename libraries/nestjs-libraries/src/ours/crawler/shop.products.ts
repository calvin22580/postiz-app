// OURS: the products of a shop on Shopify, from the list each of those shops
// publishes itself (/products.json). That is one request instead of one for
// every product, which such shops often turn readers away from (HTTP 429).
// Only used when reading a whole site (WebsiteCrawler.crawlSite).
const MAX_PRODUCTS = 100;
// as many as Shopify lets a product have
const MAX_VARIANTS = 2048;
// the end of a product's address, and as long as Shopify lets it be
const HANDLE = /^[\p{L}\p{N}_-]{1,255}$/u;
export const SHOP_PRODUCTS = `/products.json?limit=${MAX_PRODUCTS}`;

interface ListedProduct {
  title?: unknown;
  handle?: unknown;
  body_html?: unknown;
  variants?: { price?: unknown }[];
}

const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// Every listed product as a small page of its own, by its path. The list
// doesn't say what money its prices are in, so without a currency they are
// left out. Untrusted like any other page, so it is cleaned like one.
export const productPages = (json: string, currency?: string) => {
  const pages = new Map<string, string>();
  let products: ListedProduct[] = [];
  try {
    const listed = JSON.parse(json)?.products;
    if (Array.isArray(listed)) products = listed.slice(0, MAX_PRODUCTS);
  } catch {
    // not a list after all: its pages are read one by one
  }
  const money = (amount: number) =>
    new Intl.NumberFormat(process.env.NEXT_PUBLIC_DEFAULT_LOCALE || 'en-GB', { style: 'currency', currency }).format(amount);
  for (const p of products) {
    if (typeof p?.title !== 'string' || typeof p.handle !== 'string' || !HANDLE.test(p.handle)) continue;
    // a price of 0 is mostly one that isn't filled in, so it's never said
    const prices = (Array.isArray(p.variants) ? p.variants.slice(0, MAX_VARIANTS) : []).map((v) => Number(v?.price)).filter((n) => n > 0);
    const [least, most] = [Math.min(...prices), Math.max(...prices)];
    const price = !currency || !prices.length ? '' : least === most ? money(least) : `${money(least)} to ${money(most)}`;
    const title = escaped(p.title);
    pages.set(
      // as it stands in an address
      encodeURI(`/products/${p.handle}`).toLowerCase(),
      `<title>${title}</title><h1>${title}</h1><p>${price}</p>${typeof p.body_html === 'string' ? p.body_html : ''}`
    );
  }
  return pages;
};
