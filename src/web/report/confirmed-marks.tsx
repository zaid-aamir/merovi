/**
 * The "AI (confirmed)" marks of the timeline in words: which tool (and model), who, when, and the
 * link to GitHub. The chart groups marks by bar, so this list is where every single one can be
 * read, by eye, keyboard or screen reader. It draws a few rows at a time: a long history can hold
 * thousands.
 */
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ConfirmedMark, TimelineMarker } from '../../engine/timeline';
import { DECLARED_TOOL } from '../../engine/types';
import { duringWords, formatMoment, placeOf, type EventWindow } from './event-window';
import { formatDate, formatNumber } from './format';

/** The owner's words for a mark. */
export const CONFIRMED_LABEL = 'AI (confirmed)';

const FIRST_ROWS = 5;
const MORE_ROWS = 100;

/** The event dates as the timeline needs them: the moments, the viewer's zone and the words. */
export interface ShownEvent {
  window: EventWindow;
  zone: string;
  text: string;
}

export type Confirmed = TimelineMarker & { confirmed: ConfirmedMark };
export const isConfirmedMarker = (m: TimelineMarker): m is Confirmed => m.confirmed !== undefined;

/** "Claude Opus 4.5, Cursor (GPT-5)"; "tool not named" for a declaration that names none. */
export function toolsText(mark: ConfirmedMark): string {
  return mark.tools
    .map(({ tool, model }) => {
      if (model === undefined) return tool === DECLARED_TOOL ? 'tool not named' : tool;
      return tool === DECLARED_TOOL || model.toLowerCase().startsWith(tool.toLowerCase()) ? model : `${tool} (${model})`;
    })
    .join(', ');
}

/** "Claude Opus 4.5 · by octocat · 3 Nov 2026" (with the time, in the viewer's zone, when event dates are set). */
export function markDetails(m: Confirmed, event: ShownEvent | null): string {
  const ms = Date.parse(m.date);
  const when = event && !Number.isNaN(ms) ? formatMoment(ms, event.zone) : formatDate(m.date);
  return [toolsText(m.confirmed), m.confirmed.author ? `by ${m.confirmed.author}` : 'author not known', when].join(' · ');
}

/** " · during the event" for a row, or "" without event dates. */
function placeText(m: Confirmed, event: ShownEvent | null): string {
  const ms = Date.parse(m.date);
  if (!event || Number.isNaN(ms)) return '';
  const place = placeOf(ms, event.window);
  return ` · ${place === 'during' ? duringWords(event.window) : `${place} the event`}`;
}

export interface ConfirmedListProps {
  /** Oldest first, as the engine makes them. */
  marks: readonly Confirmed[];
  event: ShownEvent | null;
  /** The bar picked on the chart: only its marks are listed. `n` changes on every pick. */
  picked: { marks: readonly Confirmed[]; label: string; n: number } | null;
  onShowAll: () => void;
}

export function ConfirmedList({ marks, event, picked, onShowAll }: ConfirmedListProps) {
  const [rows, setRows] = useState(FIRST_ROWS);
  const title = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** Index of the first row "Show more" adds: the keyboard goes on from there. */
  const firstNew = useRef(0);
  const pick = picked?.n ?? 0;
  // A bar was picked on the chart: go to its marks.
  useLayoutEffect(() => {
    if (pick === 0) return;
    setRows(FIRST_ROWS);
    title.current?.focus();
  }, [pick]);
  useLayoutEffect(() => {
    if (firstNew.current === 0) return;
    list.current?.children[firstNew.current]?.querySelector('a')?.focus();
    firstNew.current = 0;
  }, [rows]);

  const all = picked ? picked.marks : marks;
  if (all.length === 0) return null;
  const shown = [...all].reverse().slice(0, rows);
  const left = all.length - shown.length;
  return (
    <section class="confirmed" aria-labelledby="confirmed-title">
      <h4 id="confirmed-title" class="confirmed__title" ref={title} tabIndex={-1}>
        {CONFIRMED_LABEL}: {formatNumber(all.length)} {all.length === 1 ? 'mark' : 'marks'}
        {picked ? `, ${picked.label}` : ''}
      </h4>
      <ul class="confirmed__list" ref={list}>
        {shown.map((m) => (
          <li key={m.url} class="confirmed__item">
            <span class="chart-mark__dot chart-mark--proof" aria-hidden="true" />
            <span>
              <a href={m.url} rel="noopener noreferrer">
                {m.label}
              </a>
              <span class="confirmed__meta nums">
                {CONFIRMED_LABEL} · {markDetails(m, event)}
                {placeText(m, event)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {(left > 0 || picked) && (
        <div class="confirmed__more">
          {left > 0 && (
            <button
              type="button"
              class="btn btn--quiet btn--small"
              onClick={() => {
                firstNew.current = shown.length;
                setRows((r) => r + MORE_ROWS);
              }}
            >
              Show {formatNumber(Math.min(left, MORE_ROWS))} more
            </button>
          )}
          {picked && (
            <button
              type="button"
              class="btn btn--quiet btn--small"
              onClick={() => {
                // This button goes away: keep the keyboard at the list.
                title.current?.focus();
                onShowAll();
              }}
            >
              Show the marks of every date
            </button>
          )}
        </div>
      )}
    </section>
  );
}
