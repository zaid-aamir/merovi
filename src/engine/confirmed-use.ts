/**
 * Confirmed AI use in plain words: WHETHER (the headline, e.g. "AI use confirmed: we found a Claude
 * signature on 1 commit.") and, apart from it, HOW MUCH ("1 of 500 commits has an AI signature."),
 * so a 99% likelihood never reads as "99% of the code is AI". Which items count: ./confirmed.
 * Pure: ES lib only.
 */
import { isConfirmed } from './confirmed';
import { DECLARED_TOOL, type Evidence, type Headline } from './types';

export interface ConfirmedUse {
  /**
   * Commits and pull requests with proof: the same numbers as Report.headline and `howMuch`. With one
   * single find, only the place it is on ("1 commit"), not also the pull request that commit came in.
   */
  commits: number;
  prs: number;
  /** Tools named by a signature, most items first. A declaration alone names no tool. */
  tools: string[];
  /** "AI use confirmed: AI signatures on 12 commits and 3 pull requests (Claude, Copilot)." */
  headline: string;
  /** "12 of 500 commits and 3 of 200 merged pull requests have an AI signature." Same numbers as Report.headline. */
  howMuch: string;
}

/** Tools listed by name in the headline; the rest are "and N more". */
const MAX_TOOLS = 4;

/** AI app builders, as detectors.ts names them. */
const BUILDERS: ReadonlySet<string> = new Set(['Lovable', 'Bolt', 'v0', 'Replit']);
/** "Built with Lovable" needs the builder's own signature on at least this share of the commits read. */
const BUILT_WITH_SHARE = 0.5;

const num = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const count = (n: number, one: string) => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
const article = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a');

/** The commit or pull request an item sits on. A PR's own branch commits count as that PR. */
function placeOf(e: Pick<Evidence, 'subject' | 'url'>): string {
  if (e.subject.type === 'commit') return `commit ${e.subject.sha}`;
  if (e.subject.type === 'pr') return `pr ${String(e.subject.number)}`;
  return e.url;
}

function toolList(tools: readonly string[]): string {
  if (tools.length === 0) return '';
  const more = tools.length - MAX_TOOLS;
  return ` (${tools.slice(0, MAX_TOOLS).join(', ')}${more > 0 ? ` and ${String(more)} more` : ''})`;
}

/** The headline sentence. `builder`: the app builder that signed most of the commits, if one did. */
function headlineText(u: Pick<ConfirmedUse, 'commits' | 'prs' | 'tools'>, signed: boolean, declared: boolean, builder: string | undefined): string {
  const where = [u.commits > 0 ? count(u.commits, 'commit') : '', u.prs > 0 ? count(u.prs, 'pull request') : ''].filter(Boolean).join(' and ');
  const items = u.commits + u.prs;
  const tool = u.tools[0];
  if (builder !== undefined) return `AI use confirmed: built with ${builder}. AI signatures${declared ? ' and declarations' : ''} on ${where}${u.tools.length > 1 ? toolList(u.tools) : ''}.`;
  if (!signed) return `AI use confirmed: ${where} ${items === 1 ? 'says' : 'say'} AI was used.`;
  if (declared) return `AI use confirmed: AI signatures and declarations on ${where}${toolList(u.tools)}.`;
  if (items === 1 && u.tools.length === 1 && tool !== undefined) return `AI use confirmed: we found ${article(tool)} ${tool} signature on ${where}.`;
  return `AI use confirmed: AI signatures on ${where}${toolList(u.tools)}.`;
}

function howMuchText(headline: { commits: Headline; prs: Headline }): string {
  const rows = [
    { h: headline.commits, noun: 'commits' },
    { h: headline.prs, noun: 'merged pull requests' },
  ].filter(({ h }) => h.declared > 0 && h.sampleSize > 0);
  if (rows.length === 0) return '';
  const signed = rows.some(({ h }) => h.byTier.A > 0);
  const declared = rows.some(({ h }) => h.byTier.B > 0);
  const what = signed && declared ? 'an AI signature or declaration' : declared ? 'an AI declaration' : 'an AI signature';
  const one = rows.length === 1 && rows[0]?.h.declared === 1;
  return `${rows.map(({ h, noun }) => `${num(h.declared)} of ${num(h.sampleSize)} ${noun}`).join(' and ')} ${one ? 'has' : 'have'} ${what}.`;
}

/** What is confirmed in a report's evidence, or null when nothing is. */
export function confirmedUse(evidence: readonly Evidence[], headline: { commits: Headline; prs: Headline }): ConfirmedUse | null {
  const items = evidence.filter(isConfirmed);
  if (items.length === 0) return null;
  const places = new Set(items.map(placeOf));
  const tools = new Map<string, Set<string>>();
  for (const e of items) {
    if (e.tier !== 'A' || e.tool === DECLARED_TOOL) continue;
    const place = placeOf(e);
    const at = tools.get(e.tool);
    if (at) at.add(place);
    else tools.set(e.tool, new Set([place]));
  }
  // Declarations get a mention only for places without a signature of their own.
  const signedPlaces = new Set(items.filter((e) => e.tier === 'A').map(placeOf));
  const single = places.size === 1 ? items[0]?.subject.type : undefined;
  const use = {
    commits: single ? Number(single === 'commit') : headline.commits.declared,
    prs: single ? Number(single === 'pr') : headline.prs.declared,
    tools: [...tools].sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1)).map(([tool]) => tool),
  };
  // One builder commit in a long history is not "built with": the builder must have signed most commits.
  const builderCommits = (tool: string) => new Set(items.filter((e) => e.tier === 'A' && e.tool === tool && e.counts.commit !== null).map((e) => e.counts.commit)).size;
  const builder = use.tools.find((t) => BUILDERS.has(t) && builderCommits(t) > 0 && builderCommits(t) >= BUILT_WITH_SHARE * headline.commits.sampleSize);
  return {
    ...use,
    headline: headlineText(use, signedPlaces.size > 0, items.some((e) => !signedPlaces.has(placeOf(e))), builder),
    howMuch: howMuchText(headline),
  };
}
