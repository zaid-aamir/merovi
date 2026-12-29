/**
 * `npx tsx scripts/estimate/guard-rails.ts`: the site's AI likelihood (proof included, as a report shows
 * it) for the big repos of the 50-repo check, from the item-score dumps (ITEMSCORES_DIR) and the
 * shipped model. The rails, from round 3 on (they were "kubernetes, node, angular, rust under 70%"
 * and "vscode, bun 70% or more", when the number meant "30% or more was built with AI"):
 *  - any confirmed AI use  -> exactly 99%, basis "confirmed"
 *  - nothing confirmed     -> basis "patterns", under 70%
 * Exits with 1 when a repo breaks its rail. Repos not in the dumps are skipped, and say so.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateFromParts, scoreDistribution, type Features, type ProofSummary } from '../../src/engine/index';

const DIR = process.env.ITEMSCORES_DIR ?? '.cache/estimate/itemscores';
const SHOW = [
  'kubernetes/kubernetes', 'nodejs/node', 'angular/angular', 'rust-lang/rust', 'microsoft/vscode', 'oven-sh/bun',
  'django/django', 'facebook/react', 'fastapi/fastapi', 'astral-sh/uv', 'sst/opencode',
];

for (const repo of SHOW) {
  const f = join(DIR, `${repo.replace('/', '__')}.json`);
  if (!existsSync(f)) {
    console.log(`${repo}: no dump`);
    continue;
  }
  const d = JSON.parse(readFileSync(f, 'utf8')) as { features: Features; proof: ProofSummary; commits: Array<[number, string, string]>; prs: Array<[number, string]>; declared: number };
  const dist = scoreDistribution(d.commits.map((c) => ({ score: c[0], date: c[1], author: c[2] })), d.prs.map((p) => ({ score: p[0], date: p[1] })));
  const features: Features = { ...d.features, values: { ...d.features.values, ...dist } };
  const e = estimateFromParts(features, d.proof);
  const ok = d.declared > 0 ? e.basis === 'confirmed' && e.percent === 99 : e.basis === 'patterns' && e.percent < 70;
  if (!ok) process.exitCode = 1;
  console.log(`${repo}: ${String(e.percent)}% ${ok ? 'OK' : 'FAIL'} (${e.basis}, proof on ${(d.declared * 100).toFixed(1)}%) | ${e.reasons.map((r) => `${r.direction === 'up' ? '+' : '-'}${r.text}`).join(' | ')}`);
}
