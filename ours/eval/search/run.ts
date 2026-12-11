// OURS: "Searches that matter" (D1). A live check of the search data provider
// before the feature goes on: for each made-up business in a set, it builds
// the same searches the app would (serviceSeeds, localSearches) and asks the
// provider for their demand and for related ideas, exactly as
// SearchService.suggest does, then shows what an owner would be offered
// (chooseSuggestions) and what each call cost. With OURS_DATAFORSEO_LOGIN and
// OURS_DATAFORSEO_PASSWORD set it calls DataForSEO (a few cents a business);
// without them the free Simulated provider runs, which checks the plumbing.
//   ours/eval/search/run.sh --set sample
// Fails (exit 1) when a call errors, or when DataForSEO returns no figures
// at all, so a wrong request shape shows up here rather than on the live site.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyFields, ProfileClaim } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  chooseSuggestions,
  createSearchDataProvider,
  IDEAS_LIMIT,
  localSearches,
  serviceSeeds,
  townFrom,
} from '@gitroom/nestjs-libraries/ours/search/search.service';
import { searchMarket } from '@gitroom/nestjs-libraries/ours/search/search.config';
import { SearchDataCall, SearchDataError } from '@gitroom/nestjs-libraries/ours/search/providers/search.data.provider';

interface Business {
  id: string;
  services: string[];
  location: string;
}

const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const setName = arg('set', 'sample')!;

// run from the repo root (run.sh does)
const evalRoot = path.join(process.cwd(), 'ours/eval/search');
const { businesses }: { businesses: Business[] } = JSON.parse(
  readFileSync(path.join(evalRoot, 'sets', setName, 'businesses.json'), 'utf8')
);

const runDir = path.join(evalRoot, 'runs', `${new Date().toISOString().replace(/[:.]/g, '-')}-${setName}`);
mkdirSync(runDir, { recursive: true });

const claim = (value: string): ProfileClaim => ({ value, origin: 'website', sources: [] });

interface Row {
  business: string;
  status: 'ok' | 'error';
  searches: number;
  measured: number;
  ideas: number;
  offered: string[];
  costUsd: number;
  error?: string;
}

(async () => {
  const provider = createSearchDataProvider();
  const market = searchMarket();
  console.log(`Provider: ${provider.name}, market ${market.locationCode}/${market.languageCode}`);
  const rows: Row[] = [];
  for (const b of businesses) {
    const fields = emptyFields();
    fields.services = { claims: b.services.map(claim) };
    fields.location = { claims: [claim(b.location)] };
    const seeds = serviceSeeds(fields);
    const town = townFrom(fields);
    const searches = localSearches(seeds, town);
    const calls: SearchDataCall[] = [];
    try {
      const [local, ideas] = await Promise.all([
        provider.demand(searches, market),
        provider.ideas(seeds, market, IDEAS_LIMIT),
      ]);
      calls.push(...local.calls, ...ideas.calls);
      const offered = chooseSuggestions(local.rows, ideas.rows, town, new Set());
      console.log(`\n${b.id}: ${searches.length} searches, seeds ${JSON.stringify(seeds)}, town "${town}"`);
      console.table(local.rows.map((r) => ({ search: r.keyword, perMonth: r.searchVolume ?? 'too few' })));
      console.log(`Offered to the owner: ${offered.map((o) => `${o.keyword} (${o.searchVolume ?? 'too few'})`).join(', ')}`);
      rows.push({
        business: b.id,
        status: 'ok',
        searches: searches.length,
        measured: local.rows.filter((r) => r.searchVolume !== null).length,
        ideas: ideas.rows.length,
        offered: offered.map((o) => o.keyword),
        costUsd: calls.reduce((sum, c) => sum + c.costUsd, 0),
      });
    } catch (e) {
      if (e instanceof SearchDataError) calls.push(...e.calls);
      console.error(`\n${b.id}: ${(e as Error).message}`);
      rows.push({
        business: b.id,
        status: 'error',
        searches: searches.length,
        measured: 0,
        ideas: 0,
        offered: [],
        costUsd: calls.reduce((sum, c) => sum + c.costUsd, 0),
        error: (e as Error).message,
      });
    }
  }

  const total = rows.reduce((sum, r) => sum + r.costUsd, 0);
  writeFileSync(path.join(runDir, 'results.json'), JSON.stringify(rows, null, 2));
  writeFileSync(
    path.join(runDir, 'summary.md'),
    `# Search data check: ${setName}\n\nProvider: ${provider.name}. Market ${market.locationCode}/${market.languageCode}.\n\n` +
      `| Business | Status | Searches asked | With figures | Ideas | Offered | Cost (USD) |\n| --- | --- | --- | --- | --- | --- | --- |\n` +
      rows
        .map(
          (r) =>
            `| ${r.business} | ${r.status}${r.error ? `: ${r.error}` : ''} | ${r.searches} | ${r.measured} | ${r.ideas} | ${r.offered.length} | ${Math.round(r.costUsd * 10000) / 10000} |`
        )
        .join('\n') +
      `\n\nTotal cost: $${Math.round(total * 10000) / 10000}\n`
  );
  console.log(`\nTotal cost: $${Math.round(total * 10000) / 10000}. Results in ${path.relative(process.cwd(), runDir)}`);

  const failed = rows.some((r) => r.status === 'error');
  const empty = provider.name === 'dataforseo' && rows.every((r) => r.measured === 0 && r.ideas === 0);
  if (failed || empty) {
    console.error(failed ? 'A lookup failed.' : 'DataForSEO returned no figures for any business.');
    process.exit(1);
  }
})();
