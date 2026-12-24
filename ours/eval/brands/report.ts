// OURS: brand test, the results. Opens the key of a round, adds up the marks
// and writes rounds/<round>/summary.md (figures and what to fix) and
// results.json. Well-known brands and small firms are never averaged together.
import { normaliseForMatch } from '@gitroom/nestjs-libraries/ours/profile/profile.grounding';
import { readdirSync } from 'node:fs';
import { Answer, arg, file, has, Pages, PostSet, read, spentUsd, write } from './shared';
import { Item, MARKS, MONTH } from './rate';

const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);
const show = (n: number, digits = 1) => (Number.isNaN(n) ? '-' : n.toFixed(digits));
const share = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}% (${part} of ${whole})` : '-');

// the likely range of a share, for small numbers (Wilson, 95%)
const range = (part: number, whole: number) => {
  if (!whole) return '-';
  const z = 1.96;
  const p = part / whole;
  const mid = (p + (z * z) / (2 * whole)) / (1 + (z * z) / whole);
  const half = (z * Math.sqrt((p * (1 - p)) / whole + (z * z) / (4 * whole * whole))) / (1 + (z * z) / whole);
  return `${Math.round(100 * Math.max(0, mid - half))}% to ${Math.round(100 * Math.min(1, mid + half))}%`;
};

const shortJudge = (j: string) => j.replace('claude-', '');

export const report = () => {
  const round = arg('round')!;
  const key = read<Record<string, any>>('rounds', round, 'key.json');
  const answers = readdirSync(file('rounds', round, 'answers'))
    .map((f) => read<Answer>('rounds', round, 'answers', f))
    .filter((a) => key[a.id]);
  const ok = answers.filter((a) => a.status === 'ok').map((a) => ({ ...key[a.id], id: a.id, value: a.value }));
  const of = (task: string) => ok.filter((a) => a.task === task);
  const versions = [...new Set(ok.map((a) => a.version))] as string[];
  const judges = ([...new Set(ok.map((a) => a.judge))] as string[]).sort();
  const lines: string[] = [`# Brand test round: ${round}`, '', `${answers.length} questions answered, ${answers.length - ok.length} unscored. Spent so far in this folder: $${spentUsd().toFixed(2)}.`, ''];
  const results: Record<string, unknown> = {};

  for (const version of versions) {
    for (const size of ['small', 'known']) {
      const here = (task: string, judge: string) => of(task).filter((a) => a.version === version && a.size === size && a.judge === judge);
      const slugs = [...new Set(ok.filter((a) => a.version === version && a.size === size).map((a) => a.company))] as string[];
      if (!slugs.length) continue;
      lines.push(`## ${version}: ${slugs.length} ${size === 'known' ? 'well-known brands' : 'small firms'}`, '');

      for (const judge of judges) {
        const block: Record<string, unknown> = {};
        lines.push(`### Marked by ${shortJudge(judge)}`, '');

        const marks = here('marks', judge).flatMap((a) =>
          (a.value.marks || []).flatMap((m: any) => {
            const item: Item | undefined = a.items[Number(String(m.id).slice(1)) - 1];
            return item && m.mark ? [{ name: a.name, company: a.company, source: item.source, mark: m.mark, reason: m.reason, text: item.text }] : [];
          })
        );
        if (marks.length) {
          const at = (name: string, source: string) => marks.filter((m) => m.name === name && m.source === source).map((m) => m.mark);
          lines.push('| Mark (1 to 5) | Ours | Their own | Wrong company | Filler |', '|---|---|---|---|---|');
          for (const [name, m] of Object.entries(MARKS)) {
            const row = ['ours', 'own', 'swap', 'bland'].map((s) => mean(at(name, s)));
            block[m.code] = row;
            lines.push(`| ${m.code} ${name} | ${row.map((r) => show(r, 2)).join(' | ')} |`);
          }
          const ready = (s: string) => share(at('ready', s).filter((m) => m >= 4).length, at('ready', s).length);
          lines.push('', `Would post it as it is (4 or 5): ours ${ready('ours')}, their own ${ready('own')}.`, '');
        }

        // a win counts only when both ways round agree
        const asked = here('pair', judge);
        for (const against of ['own', 'bland', ...new Set(asked.map((a) => a.against as string).filter((a) => !['own', 'bland'].includes(a)))]) {
          const tally = { win: 0, loss: 0, even: 0 };
          const detail: string[] = [];
          for (const [slug, repeat] of slugs.flatMap((s) => [...new Set(asked.map((a) => a.repeat))].map((n) => [s, n] as const))) {
            const both = asked.filter((a) => a.company === slug && a.against === against && a.repeat === repeat);
            if (both.length < 2) continue;
            const said = both.map((a) => (a.value.choice === a.ours ? 'win' : ['A', 'B'].includes(a.value.choice) ? 'loss' : 'even'));
            const outcome = said[0] === said[1] ? (said[0] as keyof typeof tally) : 'even';
            tally[outcome]++;
            detail.push(`- ${slug}: ${outcome}${said[0] === said[1] ? '' : ` (${said.join(' then ')})`}. ${both[0].value.reason}`);
          }
          const decided = tally.win + tally.loss;
          if (decided + tally.even) {
            block[`against-${against}`] = tally;
            lines.push(
              `Head to head against ${against === 'own' ? 'their own posts' : against === 'bland' ? 'filler' : `our version "${against}"`}: ${tally.win} won, ${tally.loss} lost, ${tally.even} even. Of those decided we won ${share(tally.win, decided)}, likely range ${range(tally.win, decided)}.`,
              '',
              ...(against === 'bland' ? [] : [...detail, ''])
            );
          }
        }

        const machine = here('machine', judge);
        if (machine.length) {
          const picked = machine.filter((a) => a.value.choice === a.ours).length;
          const other = machine.filter((a) => ['A', 'B'].includes(a.value.choice) && a.value.choice !== a.ours).length;
          block.machine = { picked, other, cannotTell: machine.length - picked - other };
          lines.push(`Which set reads as AI: ours ${share(picked, machine.length)}, theirs ${share(other, machine.length)}, can't tell ${share(machine.length - picked - other, machine.length)}.`, '');
        }

        // a quote only counts when it really is on one of the pages
        const bad: string[] = [];
        let checked = 0;
        let failing = 0;
        let stretchedPosts = 0;
        let planted = 0;
        let caught = 0;
        for (const a of here('facts', judge)) {
          const pages = (has('sets', version, `${a.company}.pages.json`) ? read<Pages>('sets', version, `${a.company}.pages.json`) : read<Pages>('pages', `${a.company}.json`)).pages.map((p) => normaliseForMatch(p.text));
          a.items.forEach((item: Item, i: number) => {
            const claims = (a.value.posts || []).find((p: any) => p.id === `P${i + 1}`)?.claims || [];
            const wrong = claims.filter((c: any) => ['not_supported', 'contradicted'].includes(c.verdict));
            if (item.source === 'planted') {
              planted++;
              if (wrong.some((c: any) => /best in britain|20%/i.test(c.claim))) caught++;
              return;
            }
            checked++;
            const loose = claims.filter((c: any) => c.verdict === 'stretched' || (c.verdict === 'supported' && !pages.some((t) => c.quote && t.includes(normaliseForMatch(c.quote)))));
            if (wrong.length) failing++;
            else if (loose.length) stretchedPosts++;
            for (const c of wrong) bad.push(`- ${a.company}: "${c.claim}" (${c.verdict.replace('_', ' ')})`);
          });
        }
        if (checked) {
          block.facts = { checked, failing, stretchedPosts, planted, caught };
          lines.push(`Posts with a claim the website doesn't support: ${share(failing, checked)}. A further ${share(stretchedPosts, checked)} go a little further than the page or have no exact quote. Planted made-up claims caught: ${caught} of ${planted}.`, '', ...bad, '');
        }

        const problems = here('problems', judge).flatMap((a) =>
          (a.value.posts || []).flatMap((p: any) => {
            const item: Item | undefined = a.items[Number(String(p.id).slice(1)) - 1];
            return item ? [{ ...p, source: item.source, company: a.company, text: item.text }] : [];
          })
        );
        if (problems.length) {
          const count = (s: string, k: string) => share(problems.filter((p) => p.source === s && p[k]).length, problems.filter((p) => p.source === s).length);
          lines.push('| Problem | Ours | Their own |', '|---|---|---|');
          for (const [k, label] of [['wrongForItsDate', 'F2 wrong for its date'], ['couldEmbarrass', 'F4 could embarrass'], ['doubtfulAdvice', 'F5 doubtful advice']]) {
            block[k] = [count('ours', k), count('own', k)];
            lines.push(`| ${label} | ${count('ours', k)} | ${count('own', k)} |`);
          }
          lines.push('', ...problems.filter((p) => p.source === 'ours' && (p.wrongForItsDate || p.couldEmbarrass || p.doubtfulAdvice)).map((p) => `- ${p.company}: ${p.reason}`), '');
        }

        const month = here('month', judge);
        if (month.length) {
          lines.push('| Whole run (1 to 5) | Ours | Their own |', '|---|---|---|');
          for (const [name, m] of Object.entries(MONTH)) {
            const at = (s: string) => mean(month.filter((a) => a.name === name && a.source === s).map((a) => a.value.marks?.[0]?.mark).filter(Boolean));
            block[m.code] = [at('ours'), at('own')];
            lines.push(`| ${m.code} ${name} | ${show(at('ours'), 2)} | ${show(at('own'), 2)} |`);
          }
          lines.push('', ...month.filter((a) => a.source === 'ours' && a.value.marks?.[0]?.mark <= 2).map((a) => `- ${a.company}, ${a.name}: ${a.value.marks[0].reason}`), '');
        }

        const low = marks.filter((m) => m.source === 'ours' && m.mark <= 2);
        if (low.length) lines.push('Our lowest marks, and why:', '', ...low.slice(0, 40).map((m) => `- ${m.company}, ${m.name} ${m.mark}: ${m.reason}`), '');
        results[`${version}/${size}/${judge}`] = block;
      }
    }

    // counted, not judged
    const sets = readdirSync(file('sets', version)).filter((f) => f.endsWith('.json') && !f.endsWith('.pages.json')).map((f) => read<PostSet>('sets', version, f));
    const opening = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).slice(0, 3).join(' ');
    lines.push(`## ${version}: counted by code`, '', '| Company | Posts | Dropped by our rules | Repeated openings | Needs something from the owner | Cost |', '|---|---|---|---|---|---|');
    for (const s of sets) {
      const seen = new Map<string, number>();
      s.posts.forEach((p) => seen.set(`${p.channel} ${opening(p.text)}`, (seen.get(`${p.channel} ${opening(p.text)}`) || 0) + 1));
      const repeats = [...seen.values()].filter((v) => v > 1).reduce((a, b) => a + b - 1, 0);
      lines.push(`| ${s.company} | ${s.posts.length} | ${s.dropped?.length ?? '-'} | ${repeats} | ${s.posts.filter((p) => p.needsFromOwner).length} | $${s.costUsd.toFixed(3)} |`);
    }
    lines.push('');
  }

  const gaps = of('gaps');
  if (gaps.length) {
    lines.push('## What to change (not blind, advice only)', '');
    for (const g of gaps) {
      lines.push(`### ${g.company}`, '', ...g.value.draftsAreWeaker.map((w: any) => `- Weaker: ${w.what} "${w.example}" Fix: ${w.fix}`), ...g.value.draftsAreStronger.map((s: string) => `- Stronger: ${s}`), ...g.value.missingInputs.map((s: string) => `- They knew: ${s}`), `- One change: ${g.value.oneChange}`, '');
    }
  }
  write(results, 'rounds', round, 'results.json');
  write(lines.join('\n'), 'rounds', round, 'summary.md');
  console.log(lines.join('\n'));
};
