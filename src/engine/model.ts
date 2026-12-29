/**
 * The estimate's public constants and the shipped pattern model: the small part of the estimate
 * the pages need (labels, thresholds, the model's accuracy). Kept apart from estimate.ts so the
 * main bundle does not carry the whole engine, which loads only when a report is made
 * (src/web/report/text-model.ts). estimate.ts re-exports all of it.
 */
import model from './estimate-model.json';

/**
 * What "heavy AI help" means in the pattern model: 30% or more of the repo's commits or merged PRs carry
 * AI proof (the training label). Only the no-signature number is about it: one confirmed item gives 99%.
 */
export const ESTIMATE_SHARE = 0.3;

/**
 * Too little history: under this many commits the likelihood is still shown, with one short line
 * saying the history is thin (round 2: no "Can't tell" verdict any more).
 */
export const THIN = { minCommits: 30 } as const;

export const FEATURE_IDS = [
  'quickSuccession',
  'burstShare',
  'commitsPerDay',
  'hourSpread',
  'bodyShare',
  'bulletBodies',
  'bodyLines',
  'subjectLength',
  'subjectUniformity',
  'conventional',
  'agentWords',
  'imperativeTitles',
  'prTemplate',
  'prBullets',
  'prBodyLength',
  'bigCommits',
  'firstCommitSize',
  'singleDrop',
  'textCommits',
  'textPrs',
  'shiftText',
  'shiftLength',
  'shiftPace',
  'adoptionShift',
  'aiShare',
  'codeComments',
  'codeLineLength',
  'codeConditionals',
  'codeBroadCatch',
  'codeIdentLength',
  // Round 2: the distribution of the text model's item scores (src/engine/score-dist.ts).
  'cMedian',
  'cP75',
  'cP90',
  'cLogit',
  'cOver50',
  'cOver70',
  'cOver85',
  'cTopAuthor',
  'cAgentAuthors',
  'cTrend',
  'pMedian',
  'pP75',
  'pLogit',
  'pOver50',
  'pOver70',
  'pOver85',
  'pTrend',
] as const;

/** The code check's signals (null unless the visitor switched the code check on). */
export const CODE_FEATURES: readonly FeatureId[] = ['codeComments', 'codeLineLength', 'codeConditionals', 'codeBroadCatch', 'codeIdentLength'];

/**
 * The code check is offered only when the shipped model uses its signals. December 2026: it did
 * not help on held-out repos (76% with and without), so it ships switched off (train.ts CODE=0).
 */
export function codeCheckAvailable(m: EstimateModel = MODEL): boolean {
  return CODE_FEATURES.some((id) => ((m.features[id] as FeatureWeights | undefined)?.weight ?? 0) !== 0);
}

export type FeatureId = (typeof FEATURE_IDS)[number];

export interface FeatureWeights {
  mean: number;
  std: number;
  weight: number;
}

export interface EstimateModel {
  version: number;
  intercept: number;
  features: Record<FeatureId, FeatureWeights>;
  /** Held-out accuracy of the pattern model alone (signatures hidden); null before tuning. */
  accuracy: number | null;
  testRepos: number;
  trainRepos: number;
  /**
   * Cap likelihoods without any confirmed AI use at 69% (see LOW_PROOF): a repo must not look
   * near-certain on patterns alone. Re-checked in round 3 (docs/estimate-validation.md) and kept.
   */
  lowProofCap: boolean;
  /** Held-out accuracy by kind of repo (patterns alone); no longer shown (round 2). */
  accuracyByKind?: Partial<Record<'small' | 'team', { accuracy: number; repos: number }>>;
  /**
   * Turns the regression's raw log-odds into the AI likelihood (round 2): raw `t` is 50% (the site's
   * operating point, chosen on training repos), and each side has its own slope, fitted so the
   * likelihood matches how often repos at that level were AI-heavy (calibrated logit =
   * slope * (raw - t)). Missing = no calibration (raw log-odds).
   */
  calibration?: { t: number; lo: number; hi: number };
  /**
   * Held-out results at the 50% point (patterns alone, test repos never trained on): share of
   * AI-heavy repos caught and of modern human-made, mixed and pre-2021 repos flagged.
   */
  heldOut?: { aiCaught: number; modernFlagged: number; mixedFlagged: number; oldFlagged: number };
}

export const MODEL: EstimateModel = model;

/**
 * The low-proof cap (on while MODEL.lowProofCap is true): with no confirmed AI use, and under
 * `branchShare` of PRs from agent-named branches, the likelihood is held at `chance` at most.
 * `share` is a training label only: under it, a recent repo counts as "modern-low".
 */
export const LOW_PROOF = { share: 0.05, branchShare: 0.1, chance: 0.69 } as const;
