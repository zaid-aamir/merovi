/**
 * The event window (for judges): an optional start and end that shade the timeline and split the
 * commits and the confirmed AI use into before, during and after. It is a view only: nothing here
 * reads or changes the estimate, nothing is sent to the server or put in the scan record.
 *
 * The address carries it: ?from=2026-03-01T09:00&to=2026-03-02T18:00&tz=Europe/Paris
 *   from, to   wall-clock times; either may be missing (an open end)
 *   tz         the IANA time zone those times are in. Without it a link would mean another moment to
 *              a judge in another country. A link without tz is read in the viewer's own zone, and
 *              the page then adds the zone to the address, so the next person gets the same moment.
 * On the page, times are always shown in the viewer's zone, and that zone is named.
 *
 * Pure (the zone rules come from Intl). Types only from the engine: this is in the main bundle.
 */
import type { Report } from '../../engine/types';
import { plural } from './format';

/** The three address parameters as text; '' = not set, tz null = not given. */
export interface EventQuery {
  from: string;
  to: string;
  tz: string | null;
}

/** Moments in ms since 1970. Both ends belong to the event. null = open on that side (never both). */
export interface EventWindow {
  start: number | null;
  end: number | null;
}

export type ResolvedEvent =
  | { status: 'none' }
  | { status: 'error'; field: 'from' | 'to' | null; message: string }
  | { status: 'ok'; window: EventWindow; zone: string; notes: string[] };

const DAY_MS = 86_400_000;

/* ---------- the address ---------- */

export const NO_EVENT: EventQuery = { from: '', to: '', tz: null };

export function readEventQuery(search: string): EventQuery {
  const q = new URLSearchParams(search);
  return { from: (q.get('from') ?? '').trim(), to: (q.get('to') ?? '').trim(), tz: q.get('tz')?.trim() || null };
}

/** `search` with the event dates set (or taken out), every other parameter kept. "" or "?…". */
export function withEvent(search: string, e: EventQuery): string {
  const q = new URLSearchParams(search);
  const any = e.from !== '' || e.to !== '';
  for (const [k, v] of [['from', e.from], ['to', e.to], ['tz', any ? (e.tz ?? '') : '']] as const) {
    if (v === '') q.delete(k);
    else q.set(k, v);
  }
  // ":" and "/" are allowed in a query: keep the dates and the zone readable.
  const out = q.toString().replace(/%3A/g, ':').replace(/%2F/g, '/');
  return out === '' ? '' : `?${out}`;
}

/* ---------- time zones ---------- */

const formatters = new Map<string, Intl.DateTimeFormat>();

/** A formatter that reads the wall clock of a zone. Throws a RangeError for a zone it does not know. */
function clock(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(zone, f);
  }
  return f;
}

export function isZone(zone: string): boolean {
  try {
    clock(zone);
    return true;
  } catch {
    return false;
  }
}

/** The viewer's own zone, or UTC when the browser does not say. */
export function viewerZone(): string {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && isZone(zone) ? zone : 'UTC';
}

/** The wall clock of `zone` at `ms`, written as if it were UTC. */
function wallAt(ms: number, zone: string): number {
  const p: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const { type, value } of clock(zone).formatToParts(ms)) p[type] = Number(value);
  return Date.UTC(p.year ?? 1970, (p.month ?? 1) - 1, p.day ?? 1, p.hour ?? 0, p.minute ?? 0, p.second ?? 0);
}

const offsetAt = (ms: number, zone: string) => wallAt(ms, zone) - Math.floor(ms / 1000) * 1000;

/** "2026-03-01T09:00" as if it were UTC, or null when it is not a real date and time. */
function parseWall(text: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::00(?:\.0+)?)?$/.exec(text);
  if (!m) return null;
  const ms = Date.parse(`${text.slice(0, 16)}:00Z`);
  // Date.parse may roll 30 February over to March: the text must come back unchanged.
  if (Number.isNaN(ms) || ms < 0 || new Date(ms).toISOString().slice(0, 16) !== text.slice(0, 16)) return null;
  return ms;
}

/**
 * The moment a wall-clock time names in a zone. When the clocks change, a time can happen twice
 * (then `twice`: the start takes the first, the end the last, so the event is never cut short) or
 * not at all (then `skipped`: it moves on by the hour that was skipped, 02:30 -> 03:30).
 */
export function wallToMoment(wall: number, zone: string, end: 'start' | 'end'): { ms: number; clock: 'normal' | 'twice' | 'skipped' } {
  const before = offsetAt(wall - DAY_MS, zone);
  const after = offsetAt(wall + DAY_MS, zone);
  const real = [wall - before, wall - after].filter((ms) => wallAt(ms, zone) === wall);
  if (real.length === 0) return { ms: wall - before, clock: 'skipped' };
  const first = Math.min(...real);
  const last = Math.max(...real);
  return { ms: end === 'start' ? first : last, clock: first === last ? 'normal' : 'twice' };
}

/** A moment as an <input type="datetime-local"> value in a zone. */
export function momentToWall(ms: number, zone: string): string {
  return new Date(wallAt(ms, zone)).toISOString().slice(0, 16);
}

/** "1 Mar 2026, 09:00" in a zone. */
export function formatMoment(ms: number, zone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hourCycle: 'h23',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ms);
}

/** "America/New York". */
export const zoneName = (zone: string) => zone.replace(/_/g, ' ');

/** "1 Mar 2026, 09:00 to 2 Mar 2026, 18:00", "from …" or "up to …". */
export function windowText(w: EventWindow, zone: string): string {
  if (w.start !== null && w.end !== null) return `${formatMoment(w.start, zone)} to ${formatMoment(w.end, zone)}`;
  if (w.start !== null) return `from ${formatMoment(w.start, zone)}`;
  return w.end === null ? '' : `up to ${formatMoment(w.end, zone)}`;
}

/** Work out what the address (or the form) says. One bad part means no window: half would mislead. */
export function resolveEvent(q: EventQuery, viewer: string): ResolvedEvent {
  if (q.from === '' && q.to === '') return { status: 'none' };
  const zone = q.tz ?? viewer;
  if (!isZone(zone)) {
    return { status: 'error', field: null, message: 'This link names a time zone we do not know, so its event dates are not used. Please set them again.' };
  }
  const notes: string[] = [];
  const ends: EventWindow = { start: null, end: null };
  for (const [field, side] of [['from', 'start'], ['to', 'end']] as const) {
    const text = q[field];
    if (text === '') continue;
    const wall = parseWall(text);
    if (wall === null) {
      return { status: 'error', field, message: `The event ${side} is not a date and time we can read, so no event dates are used. Please set it again.` };
    }
    const at = wallToMoment(wall, zone, side);
    ends[side] = at.ms;
    if (at.clock === 'twice') {
      notes.push(`The clocks go back that day, so the event ${side} time happens twice. We use the ${side === 'start' ? 'first' : 'second'} one.`);
    } else if (at.clock === 'skipped') {
      notes.push(`The clocks go forward that day and skip the event ${side} time. We use ${formatMoment(at.ms, zone)}.`);
    }
  }
  if (ends.start !== null && ends.end !== null && ends.end <= ends.start) {
    return { status: 'error', field: 'to', message: 'The event end must be after the start. Please change one of them.' };
  }
  return { status: 'ok', window: ends, zone, notes };
}

/* ---------- counting ---------- */

export type EventPlace = 'before' | 'during' | 'after';
export type Split = Record<EventPlace, number>;

/** Where a moment falls. The start and the end themselves are part of the event. */
export function placeOf(ms: number, w: EventWindow): EventPlace {
  if (w.start !== null && ms < w.start) return 'before';
  if (w.end !== null && ms > w.end) return 'after';
  return 'during';
}

/** What the time inside the window is called: an event with one open end has no "during". */
export function duringWords(w: EventWindow): string {
  return w.end === null ? 'after the event started' : w.start === null ? 'before the event ended' : 'during the event';
}

export interface EventCounts {
  /** Every commit read, by commit date. */
  commits: Split;
  /**
   * Confirmed AI use, each piece of work once. A commit counts at its commit date. A pull request
   * counts at its merge date, and only when none of its work on the default branch (its squash or
   * merge commit, or its own commits) is an AI-confirmed commit already (ConfirmedMark.counted).
   */
  aiCommits: Split;
  aiPrs: Split;
}

export function countEvent(report: Pick<Report, 'commitDates' | 'timeline'>, w: EventWindow): EventCounts {
  const out: EventCounts = {
    commits: { before: 0, during: 0, after: 0 },
    aiCommits: { before: 0, during: 0, after: 0 },
    aiPrs: { before: 0, during: 0, after: 0 },
  };
  const add = (split: Split, iso: string) => {
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) split[placeOf(ms, w)]++;
  };
  for (const d of report.commitDates ?? []) add(out.commits, d);
  for (const m of report.timeline ?? []) {
    if (m.confirmed?.counted) add(m.confirmed.type === 'commit' ? out.aiCommits : out.aiPrs, m.date);
  }
  return out;
}

/** What the scan did not read. Unread history is older history, so counts are then minimums. */
export interface Unread {
  commits: boolean;
  prs: boolean;
  /** Date of the oldest commit read (ISO). */
  oldest: string | null;
}

export function unreadHistory(report: Pick<Report, 'headline' | 'source'>): Unread {
  const { commits, prs } = report.headline;
  const { hit, warnings } = report.source.limits;
  const has = (code: string) => warnings.includes(code);
  return {
    commits: commits.truncated || hit.commits || has('commits_partial') || (commits.total !== null && commits.total > commits.sampleSize),
    prs:
      prs.truncated || hit.prs || has('prs_unavailable') || has('pr_commits_partial') || (prs.total !== null && prs.total > prs.sampleSize),
    oldest: commits.span.oldest,
  };
}

/* ---------- the summary line ---------- */

const AI = 'AI-confirmed';

function aiText(c: EventCounts, w: EventWindow, unread: Unread): string {
  const total = (s: Split) => s.before + s.during + s.after;
  const commits = total(c.aiCommits);
  const prs = total(c.aiPrs);
  const n = commits + prs;
  const read = unread.commits || unread.prs ? ' in the history we read' : '';
  if (n === 0) return `No ${AI} commits or pull requests found${read}`;
  const things = [commits > 0 ? plural(commits, `${AI} commit`) : '', prs > 0 ? plural(prs, `${AI} pull request`) : ''].filter((x) => x !== '');
  const words: Record<EventPlace, string> = { before: 'before it started', during: duringWords(w), after: 'after it ended' };
  const places = (['during', 'before', 'after'] as const)
    .map((p) => ({ p, n: c.aiCommits[p] + c.aiPrs[p] }))
    .filter((x) => x.n > 0);
  const what = things.join(' and ') + read;
  const only = places.length === 1 ? places[0] : undefined;
  if (only) return `${what}, ${n === 1 ? '' : n === 2 ? 'both ' : 'all '}${words[only.p]}`;
  return `${what}: ${places.map((x) => `${String(x.n)} ${words[x.p]}`).join(', ')}`;
}

/**
 * The one summary line: "3 commits before the event started · 2 AI-confirmed commits, both during
 * the event". Commits after the end are named when there are any (or when only an end is set).
 */
export function eventSummary(c: EventCounts, w: EventWindow, unread: Unread): string {
  const parts: string[] = [];
  const some = (n: number, atLeast: boolean) => (n === 0 ? 'No commits' : `${atLeast ? 'At least ' : ''}${plural(n, 'commit')}`);
  if (w.start !== null) {
    parts.push(
      unread.commits && c.commits.before === 0
        ? 'Commits before the event started: not known, the scan did not read back that far'
        : `${some(c.commits.before, unread.commits)} before the event started`,
    );
  }
  if (w.end !== null && (c.commits.after > 0 || w.start === null)) {
    // Unread commits are older than the oldest one read: they can only be "after" when that one is.
    const oldest = unread.oldest === null ? NaN : Date.parse(unread.oldest);
    parts.push(`${some(c.commits.after, unread.commits && !(oldest <= w.end))} after ${w.start === null ? 'the event' : 'it'} ended`);
  }
  parts.push(aiText(c, w, unread));
  return parts.join(' · ');
}
