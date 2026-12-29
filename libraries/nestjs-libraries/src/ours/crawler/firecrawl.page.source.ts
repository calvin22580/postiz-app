// OURS: business learning. Opens a page through Firecrawl, which runs its
// JavaScript in a real browser first: for websites whose words only appear
// that way. One page at a time through the scrape endpoint
//   https://docs.firecrawl.dev/api-reference/endpoint/scrape
// (read 22/12/2026). Which pages to read, robots.txt and the cleaning stay
// ours, so we ask for the page as it is (rawHtml), not Firecrawl's own
// reading of it. Nothing is kept in Firecrawl's shared cache, and its
// proxies for getting past a site's defences are not used.
import { MAX_ADDRESS_CHARS } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';
import { CrawlError, MAX_BYTES, PageSource, REST_MS, SlowDownError } from '@gitroom/nestjs-libraries/ours/crawler/website.crawler';

const API = 'https://api.firecrawl.dev/v2/scrape';
const PAGE_TIMEOUT_MS = 30_000;
const TRIES = 3;
const MAX_WAIT_MS = 30_000;
// 1 credit a page, at the pay-as-you-go price of $2 for 1,000 credits
// (https://docs.firecrawl.dev/billing)
const USD_PER_PAGE = 0.002;
// the documented errors worth trying again
const RETRY = [408, 429, 500, 502, 503, 504];

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

interface ScrapeAnswer {
  success?: boolean;
  data?: {
    rawHtml?: string | null;
    metadata?: { url?: string; sourceURL?: string; statusCode?: number; error?: string | null };
  };
}

export class FirecrawlPageSource implements PageSource {
  readonly name = 'firecrawl' as const;
  private _pages = 0;

  constructor(
    private _apiKey: string,
    private _fetch: FetchLike = (url, init) => fetch(url, init),
    private _wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  ) {}

  costUsd() {
    return Math.round(this._pages * USD_PER_PAGE * 1e6) / 1e6;
  }

  async open(url: URL) {
    const res = await this.request(url);
    if (!res.ok) {
      // never the answer's own words: they may repeat what we sent
      throw new CrawlError(`Firecrawl answered HTTP ${res.status}`);
    }
    const { data } = (await res.json()) as ScrapeAnswer;
    const status = data?.metadata?.statusCode;
    // pages that answer 401, 403 or 429 aren't charged for
    if (data && ![401, 403, 429].includes(status || 0)) this._pages++;
    // for how long isn't passed on
    if (status === 429) throw new SlowDownError(REST_MS);
    if (status && status >= 400) throw new CrawlError(`HTTP ${status}`);
    if (!data?.rawHtml) throw new CrawlError('not a web page');
    const finalUrl = data.metadata?.url || data.metadata?.sourceURL || url.toString();
    if (finalUrl.length > MAX_ADDRESS_CHARS) throw new CrawlError('redirected to an address that is too long');
    return { finalUrl, html: data.rawHtml.slice(0, MAX_BYTES) };
  }

  private async request(url: URL) {
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await this._fetch(API, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this._apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: url.toString(),
            formats: ['rawHtml'],
            onlyMainContent: false,
            // fresh, and not shared with Firecrawl's other customers
            maxAge: 0,
            storeInCache: false,
            proxy: 'basic',
            parsers: [],
            timeout: PAGE_TIMEOUT_MS,
            location: { country: 'GB', languages: ['en-GB'] },
          }),
          signal: AbortSignal.timeout(PAGE_TIMEOUT_MS + 10_000),
        });
      } catch {
        throw new CrawlError('Firecrawl could not be reached');
      }
      if (!RETRY.includes(res.status) || attempt >= TRIES) return res;
      const asked = Number(res.headers.get('retry-after')) * 1000;
      await this._wait(Math.min(MAX_WAIT_MS, asked > 0 ? asked : 1000 * 2 ** attempt));
    }
  }
}

// Which pages go through Firecrawl: none (the default), the ones our own
// reader couldn't make sense of or found nothing on ("when-empty"), or all of
// them ("all"). Needs its own key.
export const firecrawlSource = (env: NodeJS.ProcessEnv = process.env) => {
  const mode = env.OURS_FIRECRAWL;
  const key = (env.OURS_FIRECRAWL_API_KEY || '').trim();
  if (!key || (mode !== 'all' && mode !== 'when-empty')) return null;
  return { source: new FirecrawlPageSource(key), sourceFor: mode === 'all' ? ('all' as const) : ('empty' as const) };
};
