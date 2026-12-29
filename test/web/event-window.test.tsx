/**
 * Event dates (for judges): the address, time zones, counting and the summary line, and that they
 * are a view only: they never change the AI likelihood and are never sent anywhere.
 */
import { fireEvent, screen, within } from '@testing-library/preact';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TimelineMarker } from '../../src/engine/timeline';
import type { Report } from '../../src/engine/types';
import {
  countEvent,
  eventSummary,
  momentToWall,
  readEventQuery,
  resolveEvent,
  unreadHistory,
  withEvent,
  type EventQuery,
  type EventWindow,
  type Unread,
} from '../../src/web/report/event-window';
import { settingsQuery } from '../../src/web/scan-settings';
import { likelihoodCard, openTab, renderReady, reportReady, sampleReport } from './helpers';

const q = (from: string, to = '', tz: string | null = null): EventQuery => ({ from, to, tz });

/** The window as ISO text, or the error's field. */
function moments(query: EventQuery, viewer = 'UTC') {
  const r = resolveEvent(query, viewer);
  if (r.status !== 'ok') return r.status === 'error' ? `error: ${String(r.field)}` : r.status;
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString().slice(0, 16));
  return [iso(r.window.start), iso(r.window.end)];
}
function windowOf(query: EventQuery, viewer = 'UTC'): EventWindow {
  const r = resolveEvent(query, viewer);
  if (r.status !== 'ok') throw new Error(r.status);
  return r.window;
}

const mark = (date: string, type: 'commit' | 'pr' = 'commit', counted = true): TimelineMarker => ({
  kind: 'proof',
  date,
  url: `https://github.com/example-org/widget/commit/${date}`,
  label: `Commit of ${date}`,
  confirmed: { type, tools: [{ tool: 'Claude' }], author: 'octo-example', counted },
});
const ALL_READ: Unread = { commits: false, prs: false, oldest: null };
const summary = (dates: string[], timeline: TimelineMarker[], w: EventWindow, unread = ALL_READ) =>
  eventSummary(countEvent({ commitDates: dates, timeline }, w), w, unread);

afterEach(() => {
  vi.restoreAllMocks();
  delete (navigator as { clipboard?: unknown }).clipboard;
});

describe('the address', () => {
  it('reads and writes the dates and their zone, and keeps every other parameter', () => {
    const e = q('2026-03-01T09:00', '2026-03-02T18:00', 'Europe/Paris');
    const search = withEvent('?depth=deep&code=1', e);
    expect(search).toBe('?depth=deep&code=1&from=2026-03-01T09:00&to=2026-03-02T18:00&tz=Europe/Paris');
    expect(readEventQuery(search)).toEqual(e);
    expect(withEvent(search, q(''))).toBe('?depth=deep&code=1');
    expect(readEventQuery(withEvent('', q('2026-03-01T09:00', '', 'Etc/GMT+5'))).tz).toBe('Etc/GMT+5');
  });

  it('changing the scan settings keeps the dates', () => {
    const search = '?from=2026-03-01T09:00&tz=Europe/Paris&depth=max';
    expect(settingsQuery({ depth: 'standard', code: true }, search)).toBe('?from=2026-03-01T09:00&tz=Europe/Paris&code=1');
  });

  it.each([
    ['not a date', q('soon')],
    ['a day that does not exist', q('2026-02-30T09:00')],
    ['an hour that does not exist', q('2026-02-20T25:00')],
    ['a date without a time', q('2026-02-20')],
    ['a year of the first century', q('0026-02-20T09:00')],
  ])('%s gives a message and no window', (_name, query) => {
    expect(moments(query)).toBe('error: from');
    expect(moments({ ...query, from: '2026-01-01T00:00', to: query.from })).toBe('error: to');
  });

  it('an end before or at the start, and an unknown zone, are errors: never swapped, never guessed', () => {
    expect(moments(q('2026-03-02T09:00', '2026-03-01T09:00'))).toBe('error: to');
    expect(moments(q('2026-03-02T09:00', '2026-03-02T09:00'))).toBe('error: to');
    expect(moments(q('2026-03-01T09:00', '', 'Mars/Base'))).toBe('error: null');
    expect(moments(q(''))).toBe('none');
  });
});

describe('time zones', () => {
  it('a link with a zone means the same moment to every viewer', () => {
    const e = q('2026-03-01T09:00', '2026-03-02T18:00', 'Asia/Tokyo');
    for (const viewer of ['UTC', 'America/New_York', 'Asia/Tokyo', 'Pacific/Auckland']) {
      expect(moments(e, viewer)).toEqual(['2026-03-01T00:00', '2026-03-02T09:00']);
    }
  });

  it("a link without a zone is read in the viewer's own", () => {
    expect(moments(q('2026-03-01T09:00'), 'America/New_York')).toEqual(['2026-03-01T14:00', null]);
    expect(moments(q('2026-03-01T09:00'), 'Asia/Kolkata')).toEqual(['2026-03-01T03:30', null]);
  });

  it('uses the offset of each date: winter and summer time differ', () => {
    expect(moments(q('2026-03-28T09:00', '2026-03-30T09:00', 'Europe/Paris'))).toEqual(['2026-03-28T08:00', '2026-03-30T07:00']);
  });

  it('a time the clocks skip moves on by the skipped hour, and says so', () => {
    const r = resolveEvent(q('2026-03-29T02:30', '', 'Europe/Paris'), 'UTC');
    expect(moments(q('2026-03-29T02:30', '', 'Europe/Paris'))).toEqual(['2026-03-29T01:30', null]);
    expect(r.status === 'ok' && r.notes).toEqual(['The clocks go forward that day and skip the event start time. We use 29 Mar 2026, 03:30.']);
  });

  it('a time that happens twice: the start takes the first, the end the last, and says so', () => {
    expect(moments(q('2026-10-25T02:30', '', 'Europe/Paris'))).toEqual(['2026-10-25T00:30', null]);
    expect(moments(q('', '2026-10-25T02:30', 'Europe/Paris'))).toEqual([null, '2026-10-25T01:30']);
    const r = resolveEvent(q('', '2026-10-25T02:30', 'Europe/Paris'), 'UTC');
    expect(r.status === 'ok' && r.notes[0]).toContain('happens twice');
  });

  it("shows a moment on the viewer's clock", () => {
    expect(momentToWall(Date.UTC(2026, 2, 1, 0, 30), 'America/New_York')).toBe('2026-02-28T19:30');
    expect(momentToWall(Date.UTC(2026, 2, 1, 0, 30), 'Asia/Tokyo')).toBe('2026-03-01T09:30');
  });
});

describe('counting', () => {
  const dates = ['2026-02-28T23:30:00Z', '2026-03-01T00:30:00Z', '2026-03-01T14:30:00Z', '2026-03-03T00:00:00Z'];

  it('counts the same clock times differently in different zones', () => {
    const e = q('2026-03-01T00:00', '2026-03-02T00:00');
    const split = (viewer: string) => countEvent({ commitDates: dates, timeline: [] }, windowOf(e, viewer)).commits;
    expect(split('UTC')).toEqual({ before: 1, during: 2, after: 1 });
    // Midnight in Tokyo is 15:00 UTC the day before.
    expect(split('Asia/Tokyo')).toEqual({ before: 0, during: 3, after: 1 });
    // Midnight in New York is 05:00 UTC.
    expect(split('America/New_York')).toEqual({ before: 2, during: 1, after: 1 });
  });

  it('the start and the end belong to the event; dates it cannot read are not counted', () => {
    const w = { start: Date.UTC(2026, 2, 1), end: Date.UTC(2026, 2, 2) };
    expect(countEvent({ commitDates: ['2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z', '2026-03-02T00:00:01Z', 'x'], timeline: [] }, w).commits).toEqual({ before: 0, during: 2, after: 1 });
  });

  it('counts a pull request and its own squash commit once', () => {
    const w = { start: Date.UTC(2026, 2, 1), end: Date.UTC(2026, 2, 2) };
    const timeline = [mark('2026-03-01T10:00:00Z'), mark('2026-03-01T10:00:00Z', 'pr', false), mark('2026-03-05T10:00:00Z', 'pr')];
    const c = countEvent({ commitDates: [], timeline }, w);
    expect(c.aiCommits).toEqual({ before: 0, during: 1, after: 0 });
    expect(c.aiPrs).toEqual({ before: 0, during: 0, after: 1 });
  });
});

describe('the summary line', () => {
  const w = { start: Date.UTC(2026, 2, 1), end: Date.UTC(2026, 2, 3) };
  const before = ['2026-02-01T00:00:00Z', '2026-02-02T00:00:00Z', '2026-02-03T00:00:00Z'];
  const during = ['2026-03-01T10:00:00Z', '2026-03-02T10:00:00Z'];

  it('reads as the owner wrote it', () => {
    expect(summary([...before, ...during], during.map((d) => mark(d)), w)).toBe('3 commits before the event started · 2 AI-confirmed commits, both during the event');
  });

  it('splits confirmed items inside and outside the event', () => {
    const marks = [mark(during[0] ?? ''), mark(before[0] ?? ''), mark('2026-03-09T00:00:00Z', 'pr')];
    expect(summary([...before, ...during, '2026-03-08T00:00:00Z'], marks, w)).toBe(
      '3 commits before the event started · 1 commit after it ended · 2 AI-confirmed commits and 1 AI-confirmed pull request: 1 during the event, 1 before it started, 1 after it ended',
    );
  });

  it('works with one end only', () => {
    expect(summary([...before, ...during], [mark(during[0] ?? '')], { ...w, end: null })).toBe('3 commits before the event started · 1 AI-confirmed commit, after the event started');
    expect(summary(before, [], { ...w, start: null })).toBe('No commits after the event ended · No AI-confirmed commits or pull requests found');
  });

  it('says "at least" when older history was not read, and never "no commits before"', () => {
    const unread: Unread = { commits: true, prs: false, oldest: before[0] ?? null };
    expect(summary([...before, ...during], [], w, unread)).toBe('At least 3 commits before the event started · No AI-confirmed commits or pull requests found in the history we read');
    expect(summary(during, [], w, { ...unread, oldest: during[0] ?? null })).toContain('Commits before the event started: not known');
    // The event ended before the oldest commit read: unread commits may be after it too.
    const early = { start: Date.UTC(2025, 0, 1), end: Date.UTC(2025, 0, 2) };
    expect(summary(during, [], early, { ...unread, oldest: during[0] ?? null })).toContain('At least 2 commits after it ended');
  });

  it('knows from the report whether older history was left out', () => {
    const report = sampleReport();
    expect(unreadHistory(report)).toMatchObject({ commits: false, prs: false });
    report.headline.commits.total = 900;
    expect(unreadHistory(report).commits).toBe(true);
    report.source.limits.warnings = ['prs_unavailable'];
    expect(unreadHistory(report).prs).toBe(true);
  });
});

/* ---------- on the report page ---------- */

const ZONE = new Intl.DateTimeFormat().resolvedOptions().timeZone;
/** The sample report with commit dates and marks, as analyze() adds them. */
function report(): Report {
  const r = sampleReport();
  r.commitDates = ['2026-11-30T18:00:00Z', '2026-11-10T12:00:00Z', '2026-10-01T09:00:00Z'];
  r.timeline = [mark('2026-11-10T12:00:00Z')];
  return r;
}
const open = async (search: string, r = report()) => {
  history.replaceState(null, '', `/example-org/widget${search}`);
  const utils = renderReady(r);
  await reportReady();
  return utils;
};
const SET = '?from=2026-11-01T00:00&to=2026-11-20T00:00&tz=UTC';
const LINE = '1 commit before the event started · 1 commit after it ended · 1 AI-confirmed commit, during the event';
const line = () => document.querySelector('.event__summary');

describe('ReportPage: event dates', () => {
  it('are off at first: nothing shaded, no summary, the plain share link', async () => {
    await open('');
    expect(line()).toBeEmptyDOMElement();
    expect(document.querySelector('.chart-event')).toBeNull();
    expect(location.search).toBe('');
  });

  it('a shared link shows the summary line and shades the timeline', async () => {
    await open(`${SET}&depth=standard`);
    expect(line()).toHaveTextContent(LINE);
    expect(line()).toHaveAttribute('role', 'status');
    expect(document.querySelectorAll('rect.chart-event')).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: 'See it on the timeline' }));
    expect(screen.getByRole('tab', { name: 'Patterns' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Timeline: commits over time' })).toHaveFocus();
    // The tab in the address does not push the dates out of it.
    expect(readEventQuery(location.search)).toEqual(q('2026-11-01T00:00', '2026-11-20T00:00', 'UTC'));
  });

  it('never change the AI likelihood, its reasons or the declared numbers', async () => {
    const plain = report();
    const { unmount } = await open('', plain);
    const card = likelihoodCard().textContent;
    unmount();
    const r = report();
    await open(SET, r);
    expect(likelihoodCard().textContent).toBe(card);
    expect(r.estimate.percent).toBe(plain.estimate.percent);
    expect(r).toEqual(report());
  });

  it('are never sent to the server', async () => {
    const { fetchImpl } = await open(SET);
    for (const url of fetchImpl.calls) expect(url).not.toMatch(/from|2026-11|tz=/);
  });

  it('can be set and cleared with the form, and are kept in the address with the zone', async () => {
    await open('?depth=deep');
    fireEvent.input(screen.getByLabelText('Event start'), { target: { value: '2026-11-01T00:00' } });
    fireEvent.input(screen.getByLabelText('Event end'), { target: { value: '2026-11-20T00:00' } });
    expect(line()).toBeEmptyDOMElement();
    fireEvent.submit(screen.getByLabelText('Event start').closest('form')!);
    expect(readEventQuery(location.search)).toEqual(q('2026-11-01T00:00', '2026-11-20T00:00', ZONE));
    expect(new URLSearchParams(location.search).get('depth')).toBe('deep');
    expect(line()).toHaveTextContent(LINE);
    fireEvent.click(screen.getByText('Clear dates'));
    expect(location.search).toBe('?depth=deep');
    expect(line()).toBeEmptyDOMElement();
  });

  it('a link without a zone gets the viewer’s zone added, and says so', async () => {
    await open('?from=2026-11-01T00:00');
    expect(readEventQuery(location.search)).toEqual(q('2026-11-01T00:00', '', ZONE));
    expect(document.querySelector('.event__result')).toHaveTextContent('The link did not name a time zone, so we read them in yours.');
  });

  it('an end before the start gets a clear message and no window', async () => {
    await open('?from=2026-11-20T00:00&to=2026-11-01T00:00');
    expect(screen.getByRole('alert')).toHaveTextContent('The event end must be after the start.');
    expect(screen.getByLabelText('Event end')).toHaveAttribute('aria-invalid', 'true');
    expect(line()).toBeEmptyDOMElement();
    expect(document.querySelector('.chart-event')).toBeNull();
  });

  it('broken text in the address does not break the page', async () => {
    await open('?from=%3Cb%3Ehi&to=2026-11-01T00:00&tz=Nowhere');
    expect(screen.getByRole('alert')).toHaveTextContent('time zone we do not know');
    expect(document.body).not.toHaveTextContent('<b>hi');
  });

  it('says when older commits were not read', async () => {
    const r = report();
    r.headline.commits = { ...r.headline.commits, total: 900, truncated: true };
    await open(SET, r);
    expect(line()).toHaveTextContent('At least 1 commit before the event started');
    expect(document.querySelector('.event__result')).toHaveTextContent('The scan read commits back to 1 Oct 2026.');
  });

  it('go into the "Share report" link', async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await open(SET);
    fireEvent.click(screen.getByRole('button', { name: 'Share report' }));
    await screen.findByText('Link copied');
    expect(writeText).toHaveBeenCalledWith(`https://merovi.example/example-org/widget${SET}`);
  });

  it('have no accessibility problems, with dates set and with an error', async () => {
    for (const search of [SET, '?from=nope']) {
      const { container, unmount } = await open(search);
      const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      unmount();
    }
  });

  it('are in the timeline tab too, next to the marks', async () => {
    await open(SET);
    openTab('Patterns');
    expect(within(screen.getByRole('region', { name: 'AI (confirmed): 1 mark' })).getByRole('listitem')).toHaveTextContent('during the event');
  });
});
