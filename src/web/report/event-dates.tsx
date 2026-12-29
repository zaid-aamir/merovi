/**
 * "Event dates" (for hackathon and competition judges): an optional start and end, kept in the
 * address so a judge can share them. When set, one line says how many commits fall before and after
 * the event and where the confirmed AI use is, and the timeline shades the event. A view only: it
 * never changes the AI likelihood, and nothing about it is sent or stored.
 * The rules (address, time zones, counting, wording) live in event-window.ts.
 *
 * A native <details> with a plain form, like "Scan settings". The dates take effect on "Apply
 * dates", not on every key: a half-typed year is a real date to the browser.
 */
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import type { Report } from '../../engine/types';
import { Icon } from '../ui/icons';
import type { ShownEvent } from './confirmed-marks';
import {
  countEvent,
  eventSummary,
  momentToWall,
  NO_EVENT,
  readEventQuery,
  resolveEvent,
  unreadHistory,
  viewerZone,
  windowText,
  withEvent,
  zoneName,
  type EventQuery,
  type ResolvedEvent,
} from './event-window';
import { formatDate } from './format';
import { TIMELINE_ID, useRevealLink } from './reveal';

export interface EventDatesState {
  query: EventQuery;
  resolved: ResolvedEvent;
  /** The viewer's time zone. */
  zone: string;
  /** For the timeline: null when no (valid) dates are set. */
  shown: ShownEvent | null;
  /** For the "Share report" link: "" when no dates are set. */
  shareQuery: string;
  /** Set the dates from the form (wall-clock times in the viewer's zone; '' = open). */
  change: (from: string, to: string) => void;
}

/** Put the dates in the address, without a new history entry. */
function remember(q: EventQuery): void {
  try {
    history.replaceState(history.state, '', `${location.pathname}${withEvent(location.search, q)}${location.hash}`);
  } catch {
    // The address could not be changed: the dates still apply to this page.
  }
}

/** The history depth and code check this report used, so a shared link counts the same commits. */
function scanQuery(report: Report): string {
  const depth = report.source.depth?.name ?? 'standard';
  const q = new URLSearchParams();
  if (depth !== 'standard') q.set('depth', depth);
  if ((report.source.codeSamples ?? 0) > 0) q.set('code', '1');
  return q.toString();
}

export function useEventDates(report: Report): EventDatesState {
  const [zone] = useState(viewerZone);
  const [query, setQuery] = useState<EventQuery>(() => readEventQuery(location.search));
  const resolved = useMemo(() => resolveEvent(query, zone), [query, zone]);
  const ok = resolved.status === 'ok';

  // A link that names no time zone was read in the viewer's: say so in the address, so the next
  // person who gets this link sees the same moments. Before paint, so it cannot be copied without it.
  useLayoutEffect(() => {
    if (ok && query.tz === null) remember({ ...query, tz: zone });
  }, [ok, query, zone]);

  return {
    query,
    resolved,
    zone,
    shown: useMemo(
      () => (resolved.status === 'ok' ? { window: resolved.window, zone, text: windowText(resolved.window, zone) } : null),
      [resolved, zone],
    ),
    shareQuery: resolved.status === 'ok' ? withEvent(scanQuery(report), { ...query, tz: resolved.zone }) : '',
    change: (from, to) => {
      const next = from === '' && to === '' ? NO_EVENT : { from, to, tz: zone };
      setQuery(next);
      remember(next);
    },
  };
}

/** What the two fields show: the moments in the viewer's zone, or what was typed when it is wrong. */
function fieldValues({ query, resolved, zone }: EventDatesState): { from: string; to: string } {
  if (resolved.status === 'ok') {
    const { start, end } = resolved.window;
    return { from: start === null ? '' : momentToWall(start, zone), to: end === null ? '' : momentToWall(end, zone) };
  }
  // Times from another zone would be wrong here: leave the fields empty.
  return query.tz === null || query.tz === zone ? { from: query.from, to: query.to } : { from: '', to: '' };
}

export function EventDates({ report, event }: { report: Report; event: EventDatesState }) {
  const { query, resolved, zone, shown, change } = event;
  const [draft, setDraft] = useState(() => fieldValues(event));
  // A link with dates we cannot use opens the form, where the message is.
  const [startsOpen] = useState(() => resolved.status === 'error');
  const link = useRevealLink();
  const unread = useMemo(() => unreadHistory(report), [report]);
  const summary = useMemo(
    () => (shown ? eventSummary(countEvent(report, shown.window), shown.window, unread) : ''),
    [report, shown, unread],
  );
  const error = resolved.status === 'error' ? resolved : null;

  const field = (id: 'from' | 'to', label: string) => (
    <label class="event__field" for={`event-${id}`}>
      <span class="scan-settings__name">{label}</span>
      <input
        id={`event-${id}`}
        class="field"
        type="datetime-local"
        value={draft[id]}
        aria-describedby={error ? 'event-zone event-error' : 'event-zone'}
        aria-invalid={error && (error.field === id || error.field === null) ? 'true' : undefined}
        onInput={(e) => {
          const { value } = e.currentTarget;
          setDraft((d) => ({ ...d, [id]: value }));
        }}
      />
    </label>
  );

  return (
    <section class="event" aria-label="Event dates">
      <details class="scan-settings" open={startsOpen}>
        <summary class="scan-settings__summary">
          <Icon name="clock" size={16} />
          <span>
            Event dates: <span class="scan-settings__current">{shown ? shown.text : 'not set'}</span>
          </span>
        </summary>
        <form
          class="scan-settings__panel"
          onSubmit={(e) => {
            e.preventDefault();
            change(draft.from, draft.to);
          }}
        >
          <p class="scan-settings__note">
            Judging a hackathon or competition? Set when it ran to see which commits and which confirmed AI use fall
            before, during and after it.
          </p>
          <div class="event__fields">
            {field('from', 'Event start')}
            {field('to', 'Event end')}
          </div>
          <p id="event-zone" class="scan-settings__note">
            Times are in your time zone, {zoneName(zone)}. You can fill in just one of them.
          </p>
          {error && (
            <p id="event-error" class="form-error" role="alert">
              <Icon name="alert" size={16} />
              <span>{error.message}</span>
            </p>
          )}
          <div class="event__actions">
            <button type="submit" class="btn btn--small">
              Apply dates
            </button>
            <button
              type="button"
              class="btn btn--quiet btn--small"
              onClick={() => {
                setDraft({ from: '', to: '' });
                change('', '');
              }}
            >
              Clear dates
            </button>
          </div>
          <p class="scan-settings__note">
            This is only a view: it never changes the AI likelihood. The dates are kept in this page&apos;s address, so
            &quot;Share report&quot; shares them too.
          </p>
        </form>
      </details>

      <div class={shown ? 'note event__result' : undefined}>
        {/* Always in the page, so a screen reader hears the line when it appears or changes. */}
        <p class="event__summary" role="status">
          {summary === '' ? null : summary}
        </p>
        {shown && resolved.status === 'ok' && (
          <>
            <p class="event__detail">
              Event dates: {shown.text}, in your time zone ({zoneName(zone)}).
              {resolved.zone !== zone && ` The link gives them as ${windowText(resolved.window, resolved.zone)} in ${zoneName(resolved.zone)}.`}
              {query.tz === null && ' The link did not name a time zone, so we read them in yours.'}
              {resolved.notes.map((n) => ` ${n}`)}
            </p>
            {unread.commits && unread.oldest && (
              <p class="event__detail">
                The scan read commits back to {formatDate(unread.oldest)}. Older ones are not counted here; a deeper scan (Scan
                settings) reads more.
              </p>
            )}
            <p class="event__detail">
              Commits are placed by commit date, pull requests by merge date. Git dates can be changed, and a squash merge
              gets the date of the merge.
            </p>
            <a class="link" href={`#${TIMELINE_ID}`} onClick={link(TIMELINE_ID)}>
              See it on the timeline
            </a>
          </>
        )}
      </div>
    </section>
  );
}
