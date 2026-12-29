/**
 * `npx tsx scripts/estimate/round3.ts`: round 3. Can the no-signature number answer "was AI used at
 * all?" instead of "was it built with heavy AI help?" (owner's question, December 2026).
 *
 * Same data as repo-level.ts: the per-repo item scores of `DUMP=1 PU=0.3 train.ts` (every signature,
 * declaration and agent branch masked; out of fold for training repos; split by owner). Only the repo
 * label changes: 1 = the repo has ANY confirmed AI proof (declared share above 0), 0 = none found.
 *
 * Two facts about the data decide how this is judged:
 *  - The "ai" repos were FOUND by searching for signatures, so their share says nothing about the
 *    wild. Calibration is fitted and read on repos picked without looking for AI ("modern", plus the
 *    pre-2021 ones). The "ai" repos may still help training (POOLS).
 *  - Label 0 on a recent repo is "unknown", not "no AI". Pre-2021 repos are the only sure negatives.
 *    And the site shows this number ONLY on repos without a signature, so the masked test is not enough:
 *    gate 4 looks inside those repos, where an AI config file, agent branch or unverified agent is a
 *    hint (never a feature) that AI was used.
 *
 * Every choice uses training repos out of fold. Test repos are scored once (TEST=1), against GATES that
 * were written down after a first look at training repos and before that run. If any gate fails the site keeps its round 2 model (fallback).
 * Never writes src/engine. OUT=<file> saves the numbers.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURE_IDS, LOW_PROOF, MODEL, patternChance, type Features, type ProofSummary } from '../../src/engine/index';
import { auc, loadRepoRows, logistic, vec, type RepoRow, type Sample } from './repo-level';

const DIR = process.env.ITEMSCORES_DIR ?? '.cache/estimate/itemscores-pu';

/** Fixed before the test repos were scored. */
export const GATES = {
  /** Ranking: repos with proof (hidden) against repos without. */
  auc: 0.75,
  /** Calibration: mean gap over the bands (weighted by repos), and the largest gap in a band of 10+ repos. */
  meanGap: 0.1,
  bandGap: 0.15,
  /** Pre-2021 repos above 50%, training (out of fold) and test repos each. */
  oldFlagged: 0.05,
  /** Unsigned recent repos: ranking of those with an AI hint above those without. 0.5 is a coin flip. */
  hintAuc: 0.65,
} as const;

interface Row {
  r: RepoRow;
  source: 'human' | 'ai' | 'modern' | 'check';
  y: 0 | 1;
  hint: boolean;
}

function loadRows(): Row[] {
  const facts = new Map<string, { source: Row['source']; hint: boolean }>();
  for (const f of readdirSync(DIR)) {
    if (!f.endsWith('.json') || f.startsWith('_')) continue;
    const d = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { name: string; source: Row['source']; proof: ProofSummary };
    facts.set(d.name, { source: d.source, hint: d.proof.configFiles.length > 0 || d.proof.unverified > 0 || d.proof.branchCount > 0 });
  }
  return loadRepoRows(DIR).map((r) => {
    const f = facts.get(r.name);
    return { r, source: f?.source ?? 'modern', y: r.declared > 0 ? 1 : 0, hint: f?.hint ?? false };
  });
}

const mean = (xs: number[]) => (xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN);
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const pct = (x: number) => (Number.isFinite(x) ? `${String(Math.round(x * 100))}%` : '–');
const f3 = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : '–');
/** Repos picked without searching for AI signatures: the only honest mix for calibration. */
const natural = (x: Row) => x.source !== 'ai';

/* ---------------------------------------------------------------- model */

interface Config {
  name: string;
  ids: string[];
  pool: 'natural' | 'all';
  /** Weight of one pre-2021 repo (the sure negatives). */
  oldWeight: number;
  lambda: number;
}

interface Fit {
  ids: string[];
  mean: number[];
  std: number[];
  beta: number[];
  intercept: number;
}

function fit(rows: Row[], cfg: Config): Fit {
  const used = cfg.pool === 'natural' ? rows.filter(natural) : rows;
  const means: number[] = [];
  const stds: number[] = [];
  for (const id of cfg.ids) {
    const v = used.map((x) => x.r.values[id]).filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
    const m = v.length > 0 ? mean(v) : 0;
    const sd = v.length > 1 ? Math.sqrt(mean(v.map((x) => (x - m) ** 2))) : 0;
    means.push(m);
    stds.push(sd > 1e-9 ? sd : 1);
  }
  const samples: Sample[] = used.map((x) => ({ x: vec(x.r, cfg.ids, means, stds), y: x.y, w: x.source === 'human' ? cfg.oldWeight : 1 }));
  const { beta, intercept } = logistic(samples, cfg.ids.length, cfg.lambda);
  return { ids: cfg.ids, mean: means, std: stds, beta, intercept };
}

const raw = (f: Fit, x: Row) => f.intercept + vec(x.r, f.ids, f.mean, f.std).reduce((s, v, i) => s + v * (f.beta[i] ?? 0), 0);

function outOfFold(train: Row[], cfg: Config): Map<Row, number> {
  const out = new Map<Row, number>();
  for (let k = 0; k < 5; k++) {
    const m = fit(
      train.filter((x) => x.r.fold !== k),
      cfg,
    );
    for (const x of train) if (x.r.fold === k) out.set(x, raw(m, x));
  }
  return out;
}

interface Scale {
  a: number;
  b: number;
}

/** Calibration (Platt): likelihood = sigmoid(a * raw + b), fitted on the natural mix out of fold. */
function fitScale(scores: Map<Row, number>): Scale {
  const s = [...scores].filter(([x]) => natural(x)).map(([x, z]) => ({ x: [z], y: x.y, w: 1 }));
  const { beta, intercept } = logistic(s, 1, 1e-6);
  return { a: beta[0] ?? 1, b: intercept };
}

/* ---------------------------------------------------------------- measures */

interface Band {
  lo: number;
  hi: number;
  n: number;
  said: number;
  had: number;
}

interface Result {
  repos: { signed: number; unsigned: number; old: number };
  auc: number;
  /** Signed vs unsigned among recent repos only: no help from "looks like an old project". */
  aucRecent: number;
  /** The same for repos where under 5% carries proof: "a little AI" against "none found". */
  aucLight: number;
  bands: Band[];
  meanGap: number;
  bandGap: number;
  oldFlagged: number;
  unsignedFlagged: number;
  hintAuc: number;
  hintSizeAuc: number;
  hints: { with: number; without: number };
  logLoss: number;
}

const BANDS = [0, 0.3, 0.5, 0.7, 0.9, 1.0001];

function measure(p: Map<Row, number>): Result {
  const all = [...p].filter(([x]) => natural(x));
  const of = (keep: (x: Row) => boolean) => all.filter(([x]) => keep(x)).map(([, v]) => v);
  const recent = (x: Row) => x.source !== 'human';
  const none = of((x) => recent(x) && x.y === 0);
  const old = of((x) => !recent(x));
  const bands: Band[] = [];
  for (let i = 0; i + 1 < BANDS.length; i++) {
    const lo = BANDS[i] ?? 0;
    const hi = BANDS[i + 1] ?? 1;
    const xs = all.filter(([, v]) => v >= lo && v < hi);
    bands.push({ lo, hi: Math.min(1, hi), n: xs.length, said: mean(xs.map(([, v]) => v)), had: mean(xs.map(([x]) => x.y)) });
  }
  const filled = bands.filter((b) => b.n > 0);
  const gap = (b: Band) => Math.abs(b.said - b.had);
  const over = (xs: number[]) => mean(xs.map((v) => (v > 0.5 ? 1 : 0)));
  const size = (keep: (x: Row) => boolean) => all.filter(([x]) => keep(x)).map(([x]) => x.r.n + x.r.m);
  const withHint = (x: Row) => recent(x) && x.y === 0 && x.hint;
  const noHint = (x: Row) => recent(x) && x.y === 0 && !x.hint;
  return {
    repos: { signed: of((x) => x.y === 1).length, unsigned: none.length, old: old.length },
    auc: auc(of((x) => x.y === 1), of((x) => x.y === 0)),
    aucRecent: auc(of((x) => x.y === 1), none),
    aucLight: auc(of((x) => x.y === 1 && x.r.declared < LOW_PROOF.share), none),
    bands,
    meanGap: filled.reduce((s, b) => s + gap(b) * b.n, 0) / Math.max(1, all.length),
    bandGap: Math.max(0, ...bands.filter((b) => b.n >= 10).map(gap)),
    oldFlagged: over(old),
    unsignedFlagged: over(none),
    hintAuc: auc(of(withHint), of(noHint)),
    hintSizeAuc: auc(size(withHint), size(noHint)),
    hints: { with: of(withHint).length, without: of(noHint).length },
    logLoss: mean(all.map(([x, v]) => -Math.log(Math.max(1e-6, x.y === 1 ? v : 1 - v)))),
  };
}

function gatesFailed(r: Result): string[] {
  const out: string[] = [];
  if (!(r.auc >= GATES.auc)) out.push(`ranking ${f3(r.auc)} is under ${String(GATES.auc)}`);
  if (!(r.meanGap <= GATES.meanGap)) out.push(`the average calibration gap ${pct(r.meanGap)} is over ${pct(GATES.meanGap)}`);
  if (!(r.bandGap <= GATES.bandGap)) out.push(`the largest band gap ${pct(r.bandGap)} is over ${pct(GATES.bandGap)}`);
  if (!(r.oldFlagged <= GATES.oldFlagged)) out.push(`${pct(r.oldFlagged)} of pre-2021 repos are above 50% (limit ${pct(GATES.oldFlagged)})`);
  if (!(r.hintAuc >= GATES.hintAuc)) out.push(`among unsigned recent repos it ranks those with an AI hint at ${f3(r.hintAuc)} (needed ${String(GATES.hintAuc)})`);
  return out;
}

function print(name: string, r: Result): void {
  console.log(`\n## ${name}: ${String(r.repos.signed)} with proof, ${String(r.repos.unsigned)} recent without, ${String(r.repos.old)} pre-2021`);
  console.log(`AUC ${f3(r.auc)} | recent only ${f3(r.aucRecent)} | light use (<5%) vs none ${f3(r.aucLight)} | log loss ${f3(r.logLoss)}`);
  console.log(`pre-2021 above 50%: ${pct(r.oldFlagged)} | unsigned recent above 50%: ${pct(r.unsignedFlagged)}`);
  console.log(`unsigned recent repos, hint (${String(r.hints.with)}) vs no hint (${String(r.hints.without)}): AUC ${f3(r.hintAuc)}; repo size alone ${f3(r.hintSizeAuc)}`);
  for (const b of r.bands) console.log(`  ${pct(b.lo)}–${pct(b.hi)} | ${String(b.n)} | said ${pct(b.said)} | had proof ${pct(b.had)}`);
  console.log(`calibration gap: mean ${pct(r.meanGap)}, largest band ${pct(r.bandGap)}`);
  const failed = gatesFailed(r);
  console.log(failed.length === 0 ? 'gates: all passed' : `gates FAILED: ${failed.join('; ')}`);
}

/* ---------------------------------------------------------------- main */

function main(): void {
  const rows = loadRows();
  const train = rows.filter((x) => x.r.split === 'train');
  const test = rows.filter((x) => x.r.split === 'test');
  const shipped = FEATURE_IDS.filter((id) => (MODEL.features[id]?.weight ?? 0) !== 0) as string[];
  const sets: Record<string, string[]> = {
    shipped,
    all: FEATURE_IDS.filter((id) => !id.startsWith('code')) as string[],
    text: ['aiShare', 'textCommits', 'textPrs', 'cOver85', 'pP75'],
  };
  const tried: Array<{ cfg: Config; scores: Map<Row, number>; scale: Scale; r: Result }> = [];
  for (const [set, ids] of Object.entries(sets)) {
    for (const pool of ['natural', 'all'] as const) {
      for (const oldWeight of [1, 3, 6]) {
        for (const lambda of [0.01, 0.03, 0.1, 0.3]) {
          const cfg: Config = { name: `${set} signals / ${pool} repos / pre-2021 x${String(oldWeight)} / λ ${String(lambda)}`, ids, pool, oldWeight, lambda };
          const scores = outOfFold(train, cfg);
          const scale = fitScale(scores);
          const p = new Map([...scores].map(([x, z]) => [x, sigmoid(scale.a * z + scale.b)] as const));
          tried.push({ cfg, scores, scale, r: measure(p) });
        }
      }
    }
  }
  // Choice (training repos only): settings that keep pre-2021 repos under the limit first, then log loss.
  const over = (x: (typeof tried)[number]) => Math.max(0, x.r.oldFlagged - GATES.oldFlagged);
  tried.sort((a, b) => over(a) - over(b) || a.r.logLoss - b.r.logLoss);
  console.log('settings (training repos, out of fold) | AUC | recent | light | log loss | pre-2021 >50% | gap | hint AUC');
  for (const t of tried.slice(0, 10)) console.log(`${t.cfg.name} | ${f3(t.r.auc)} | ${f3(t.r.aucRecent)} | ${f3(t.r.aucLight)} | ${f3(t.r.logLoss)} | ${pct(t.r.oldFlagged)} | ${pct(t.r.meanGap)} | ${f3(t.r.hintAuc)}`);
  const best = tried[0];
  if (!best) return;
  console.log(`chosen: ${best.cfg.name}`);
  print('Training repos, out of fold', best.r);

  // For comparison: the round 2 model the site ships, whose question is "heavy AI help".
  const heavy = (list: Row[]) => new Map(list.map((x) => [x, patternChance({ ...x.r.features, values: { ...x.r.features.values, ...(x.r.values as Features['values']) } }, MODEL).chance] as const));
  if (process.env.TEST !== '1') {
    console.log('\n(test repos not scored: TEST=1 scores the chosen settings once)');
    return;
  }
  const final = fit(train, best.cfg);
  const testResult = measure(new Map(test.map((x) => [x, sigmoid(best.scale.a * raw(final, x) + best.scale.b)] as const)));
  print('TEST repos', testResult);
  const failed = { train: gatesFailed(best.r), test: gatesFailed(testResult) };
  const path = failed.train.length + failed.test.length === 0 ? 'retrained' : 'fallback';
  console.log(`\nPath: ${path}`);

  // The 69% cap, re-checked: what the shipped model says about repos without any proof.
  const unsigned = rows.filter((x) => natural(x) && x.y === 0);
  const h = heavy(unsigned);
  const cap = (keep: (x: Row) => boolean) => {
    const xs = [...h].filter(([x]) => keep(x)).map(([, v]) => v);
    return { repos: xs.length, over50: xs.filter((v) => v > 0.5).length, over69: xs.filter((v) => v > LOW_PROOF.chance).length };
  };
  const capCheck = { recentTrain: cap((x) => x.source !== 'human' && x.r.split === 'train'), recentTest: cap((x) => x.source !== 'human' && x.r.split === 'test'), old: cap((x) => x.source === 'human') };
  console.log('shipped model on repos without proof (patterns only, no cap):', JSON.stringify(capCheck));
  if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ path, gates: GATES, chosen: { ...best.cfg, ids: undefined, signals: best.cfg.ids.length }, scale: best.scale, train: best.r, test: testResult, failed, capCheck }, null, 1));
}

if (process.argv[1]?.endsWith('round3.ts')) main();
