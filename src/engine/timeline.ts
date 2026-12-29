/**
 * The evidence timeline (round 2): markers drawn on the commits-over-time chart, each a link to
 * GitHub. Kinds:
 *   proof           "AI (confirmed)": a commit or pull request with confirmed AI use (./confirmed),
 *                   one marker each, with its tools, author and date (blush: "a credit was found")
 *   lead            one of "Where to look" (reads most like an agent, no signature)
 *   config-added    an AI tool config file was added
 *   config-removed  an AI tool config file was deleted
 *   change-point    where the commit messages start to read more like an agent's (from the
 *                   text-model scores; dashed: an estimate, not a record)
 * Pure. Every confirmed commit and pull request gets its marker, however many there are: the chart
 * groups them by bar (src/web/report/chart.tsx).
 */
import { isConfirmed } from './confirmed';
import { clip, redactEmails } from './detectors';
import { commitUrl, prUrl } from './github-urls';
import type { Leads, LeadCommit } from './leads';
import type { RepoRef } from './repo';
import { DECLARED_TOOL, type Actor, type Evidence, type GitActor, type GitHubUrl, type ScanData } from './types';

export type MarkerKind = 'proof' | 'lead' | 'config-added' | 'config-removed' | 'change-point';

export interface TimelineMarker {
  kind: MarkerKind;
  /** ISO date the marker sits at. */
  date: string;
  url: GitHubUrl;
  /** Plain words for the link ("Commit 1a2b3c4: Add login form"). */
  label: string;
  /** Set on every 'proof' marker analyze() makes, and only there. */
  confirmed?: ConfirmedMark;
}

/** An AI tool a confirmed item names (DECLARED_TOOL when a person declared AI use without naming one). */
export interface MarkTool {
  tool: string;
  model?: string;
}

/** What an "AI (confirmed)" marker says about its commit or pull request. */
export interface ConfirmedMark {
  type: 'commit' | 'pr';
  tools: MarkTool[];
  /**
   * Who made it: the GitHub login, else the commit's author name; null when GitHub does not say.
   * Never an email address. The only place in a Report that names people: it stays in the browser
   * and is not part of the anonymous scan record (./record).
   */
  author: string | null;
  /**
   * False for a pull request whose work is already marked on the default branch: its squash or
   * merge commit, or one of its own commits, has confirmed AI use itself. Both markers are drawn,
   * but counting both would count the same work twice, so counts skip this one.
   */
  counted: boolean;
}

export interface ChangePoint {
  date: string;
  sha: string;
  /** Mean text-model score of the commits before and after. */
  before: number;
  after: number;
}

/** Fewest commits on each side of a change point, and the smallest rise that counts. */
export const CHANGE_POINT = { minSide: 15, minRise: 0.15 } as const;

/**
 * The split of the dated commits (oldest first) where the mean score rises most, if it rises by
 * CHANGE_POINT.minRise or more with at least minSide commits on each side. Pure.
 */
export function changePoint(scored: readonly LeadCommit[]): ChangePoint | null {
  const xs = scored.filter((c) => c.date !== '').sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const n = xs.length;
  if (n < CHANGE_POINT.minSide * 2) return null;
  const total = xs.reduce((s, c) => s + c.score, 0);
  let left = 0;
  let best: ChangePoint | null = null;
  let bestRise = CHANGE_POINT.minRise;
  for (let k = 1; k < n; k++) {
    left += xs[k - 1]?.score ?? 0;
    if (k < CHANGE_POINT.minSide || n - k < CHANGE_POINT.minSide) continue;
    const before = left / k;
    const after = (total - left) / (n - k);
    if (after - before >= bestRise) {
      bestRise = after - before;
      const c = xs[k];
      if (c) best = { date: c.date, sha: c.sha, before, after };
    }
  }
  return best;
}

const short = (sha: string) => sha.slice(0, 7);

const AUTHOR_MAX = 60;

/** The GitHub login of a commit's author, else the name in the commit (emails removed). */
function commitAuthor(a: GitActor | null | undefined): string | null {
  if (a?.user?.login) return a.user.login;
  const name = redactEmails(a?.name ?? '').replace(/<?\[email\]>?/g, '').trim();
  return name === '' ? null : clip(name, AUTHOR_MAX);
}

/** A bot is shown as GitHub shows it ("claude[bot]"), so it cannot be mistaken for a person. */
function prAuthor(a: Actor | null | undefined): string | null {
  if (!a?.login) return null;
  return a.__typename === 'Bot' && !a.login.endsWith('[bot]') ? `${a.login}[bot]` : a.login;
}

/** The tools of one item's evidence, each once: named tools first, and a model where one is named. */
function markTools(items: readonly Evidence[]): MarkTool[] {
  const named = items.filter((e) => e.tool !== DECLARED_TOOL || e.model !== undefined);
  const out: MarkTool[] = [];
  for (const e of named.length > 0 ? named : items.slice(0, 1)) {
    // "Claude" says nothing more once "Claude, Opus 4.5" is there.
    if (e.model === undefined && named.some((x) => x.tool === e.tool && x.model !== undefined)) continue;
    if (out.some((t) => t.tool === e.tool && t.model === e.model)) continue;
    out.push(e.model === undefined ? { tool: e.tool } : { tool: e.tool, model: e.model });
  }
  return out;
}

type MarkScan = Pick<ScanData, 'repo' | 'commits' | 'prs'>;

/**
 * One "AI (confirmed)" marker per commit and per pull request with confirmed AI use, from the
 * evidence list alone (never from the estimate). A commit sits at its commit date, a pull request
 * at its merge date.
 */
export function confirmedMarkers(scan: MarkScan, evidence: readonly Evidence[]): TimelineMarker[] {
  const ref: RepoRef = { owner: scan.repo.owner, name: scan.repo.name };
  const groups = new Map<string, Evidence[]>();
  /** PRs whose work on the default branch is marked through a commit (see ConfirmedMark.counted). */
  const markedByCommit = new Set<number>();
  for (const e of evidence) {
    if (!isConfirmed(e) || e.subject.type === 'file') continue;
    if (e.subject.type === 'commit' && e.counts.pr !== null) markedByCommit.add(e.counts.pr);
    const key = e.subject.type === 'commit' ? `c${e.subject.sha}` : `p${String(e.subject.number)}`;
    const had = groups.get(key);
    if (had) had.push(e);
    else groups.set(key, [e]);
  }

  const commitAuthors = new Map<string, GitActor | null>();
  const prAuthors = new Map<number, Actor | null>();
  for (const pr of scan.prs ?? []) {
    if (!pr) continue;
    prAuthors.set(pr.number, pr.author);
    if (pr.mergeCommit) commitAuthors.set(pr.mergeCommit.sha, pr.mergeCommit.author);
  }
  for (const c of scan.commits ?? []) if (c) commitAuthors.set(c.sha, c.author);

  const out: TimelineMarker[] = [];
  for (const items of groups.values()) {
    const first = items[0];
    if (!first?.date || first.subject.type === 'file') continue;
    const s = first.subject;
    const tools = markTools(items);
    out.push(
      s.type === 'commit'
        ? {
            kind: 'proof',
            date: first.date,
            url: commitUrl(ref, s.sha),
            label: `Commit ${short(s.sha)}: ${s.title}`,
            confirmed: { type: 'commit', tools, author: commitAuthor(commitAuthors.get(s.sha)), counted: true },
          }
        : {
            kind: 'proof',
            date: first.date,
            url: prUrl(ref, s.number),
            label: `Pull request #${String(s.number)}: ${s.title}`,
            confirmed: { type: 'pr', tools, author: prAuthor(prAuthors.get(s.number)), counted: !markedByCommit.has(s.number) },
          },
    );
  }
  return out;
}

export function buildTimeline(
  scan: MarkScan & Pick<ScanData, 'configHistory'>,
  evidence: readonly Evidence[],
  leads: Leads,
  cp: ChangePoint | null,
): TimelineMarker[] {
  const ref: RepoRef = { owner: scan.repo.owner, name: scan.repo.name };
  const out: TimelineMarker[] = confirmedMarkers(scan, evidence);
  for (const l of [...leads.commits, ...leads.prs]) {
    if (!l.date) continue;
    const what = l.kind === 'commit' ? `Commit ${short(l.id)}` : `Pull request #${l.id}`;
    out.push({ kind: 'lead', date: l.date, url: l.url, label: `${what}: ${l.title} (reads like an AI agent's, no signature)` });
  }
  for (const h of scan.configHistory ?? []) {
    out.push({ kind: 'config-added', date: h.date, url: commitUrl(ref, h.sha), label: `${h.path} added (AI tool config)` });
    if (h.removed) out.push({ kind: 'config-removed', date: h.removed.date, url: commitUrl(ref, h.removed.sha), label: `${h.path} deleted (AI tool config)` });
  }
  if (cp) {
    out.push({
      kind: 'change-point',
      date: cp.date,
      url: commitUrl(ref, cp.sha),
      label: `From commit ${short(cp.sha)} on, messages read more like an AI agent's (average score ${String(Math.round(cp.before * 100))}% before, ${String(Math.round(cp.after * 100))}% after)`,
    });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
