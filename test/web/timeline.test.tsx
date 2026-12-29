/** The chart's "AI (confirmed)" marks: what they say, how many share a bar, and the shaded event. */
import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import type { TimelineMarker } from '../../src/engine/timeline';
import type { CommitSeries } from '../../src/engine/types';
import { CommitChart, eventSpan } from '../../src/web/report/chart';

const REPO_URL = 'https://github.com/example-org/widget';
/** Ten days from 1 March 2026, two commits a day. */
const series: CommitSeries = {
  interval: 'day',
  basis: 'committedDate',
  prCoverage: { kind: 'all' },
  buckets: Array.from({ length: 10 }, (_, i) => ({ start: `2026-03-${String(i + 1).padStart(2, '0')}`, total: 2, declared: 0 })),
};

const mark = (i: number, date: string, over: Partial<TimelineMarker> = {}): TimelineMarker => ({
  kind: 'proof',
  date,
  url: `${REPO_URL}/commit/${String(i)}`,
  label: `Commit ${String(i)}: Step ${String(i)}`,
  confirmed: { type: 'commit', tools: [{ tool: 'Claude', model: 'Claude Opus 4.5' }], author: 'octo-example', counted: true },
  ...over,
});
const config: TimelineMarker = { kind: 'config-added', date: '2026-03-02T10:00:00Z', url: `${REPO_URL}/commit/99`, label: 'CLAUDE.md added (AI tool config)' };
const utc = (day: number, hour = 0) => Date.UTC(2026, 2, day, hour);

describe('AI (confirmed) marks', () => {
  it('a mark says the tool and model, the author, the date, and links to GitHub', () => {
    render(<CommitChart series={series} markers={[mark(1, '2026-03-03T10:00:00Z'), config]} />);
    const onChart = within(screen.getByRole('list', { name: 'Timeline markers' }));
    const link = onChart.getByRole('link', { name: /^AI \(confirmed\)/ });
    expect(link).toHaveAttribute('href', `${REPO_URL}/commit/1`);
    expect(link).toHaveAccessibleName('AI (confirmed): Claude Opus 4.5 · by octo-example · 3 Mar 2026 · Commit 1: Step 1');

    const list = screen.getByRole('region', { name: 'AI (confirmed): 1 mark' });
    expect(list).toHaveTextContent('AI (confirmed) · Claude Opus 4.5 · by octo-example · 3 Mar 2026');
    expect(within(list).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([`${REPO_URL}/commit/1`]);
  });

  it('a config file is never called confirmed', () => {
    render(<CommitChart series={series} markers={[config]} />);
    expect(screen.queryByRole('region', { name: /AI \(confirmed\)/ })).toBeNull();
    expect(document.body).not.toHaveTextContent('AI (confirmed)');
  });

  it('has a legend, and says what an unmarked commit means, with or without marks', () => {
    const { rerender, container } = render(<CommitChart series={series} markers={[mark(1, '2026-03-03T10:00:00Z')]} />);
    expect(container.querySelector('.chart-legend')).toHaveTextContent('AI (confirmed)');
    const truth = "Unmarked commits have no AI signature. That doesn't mean a person wrote them: many AI tools leave no trace.";
    expect(container).toHaveTextContent(truth);
    rerender(<CommitChart series={series} markers={[]} />);
    expect(container).toHaveTextContent(truth);
  });

  it('names other tools with their model, and says when a tool or an author is not known', () => {
    const marks = [
      mark(1, '2026-03-03T10:00:00Z', { confirmed: { type: 'commit', tools: [{ tool: 'Cursor', model: 'GPT-5' }], author: null, counted: true } }),
      mark(2, '2026-03-04T10:00:00Z', { confirmed: { type: 'pr', tools: [{ tool: 'declared' }], author: 'octo-example', counted: true } }),
    ];
    render(<CommitChart series={series} markers={marks} />);
    const list = screen.getByRole('region', { name: 'AI (confirmed): 2 marks' });
    expect(list).toHaveTextContent('Cursor (GPT-5) · author not known · 3 Mar 2026');
    expect(list).toHaveTextContent('tool not named · by octo-example · 4 Mar 2026');
  });

  it('groups many marks of one day behind one button that lists them', () => {
    const marks = [mark(500, '2026-03-02T09:00:00Z'), ...Array.from({ length: 300 }, (_, i) => mark(i, '2026-03-05T10:00:00Z'))];
    render(<CommitChart series={series} markers={marks} />);
    const onChart = within(screen.getByRole('list', { name: 'Timeline markers' }));
    expect(onChart.getAllByRole('listitem')).toHaveLength(2);
    // Only a few rows are drawn, however many marks there are.
    expect(within(screen.getByRole('region', { name: 'AI (confirmed): 301 marks' })).getAllByRole('listitem')).toHaveLength(5);

    fireEvent.click(onChart.getByRole('button', { name: '300 AI (confirmed) marks, 5 Mar 2026: show them' }));
    const picked = screen.getByRole('region', { name: 'AI (confirmed): 300 marks, 5 Mar 2026' });
    expect(within(picked).getByRole('heading', { level: 4 })).toHaveFocus();
    fireEvent.click(within(picked).getByRole('button', { name: 'Show 100 more' }));
    expect(within(picked).getAllByRole('listitem')).toHaveLength(105);
    // The keyboard goes on at the first new row.
    expect(within(picked).getAllByRole('link')[5]).toHaveFocus();
    fireEvent.click(within(picked).getByRole('button', { name: 'Show the marks of every date' }));
    expect(screen.getByRole('region', { name: 'AI (confirmed): 301 marks' })).toBeInTheDocument();
  });
});

describe('the event on the timeline', () => {
  it('covers its own part of the bars, and stops at the edges', () => {
    expect(eventSpan(series, { start: utc(3), end: utc(4, 12) })).toEqual({ from: 2, to: 3.5, startLine: true, endLine: true });
    expect(eventSpan(series, { start: utc(9), end: null })).toEqual({ from: 8, to: 10, startLine: true, endLine: false });
    expect(eventSpan(series, { start: Date.UTC(2026, 0, 1), end: utc(2) })).toEqual({ from: 0, to: 1, startLine: false, endLine: true });
    expect(eventSpan(series, { start: utc(20), end: utc(21) })).toBeNull();
    expect(eventSpan(series, { start: Date.UTC(2025, 0, 1), end: Date.UTC(2025, 0, 2) })).toBeNull();
  });

  it('is shaded, described in words, and says which marks are inside', () => {
    const event = { window: { start: utc(3), end: utc(4, 12) }, zone: 'UTC', text: '3 Mar 2026, 00:00 to 4 Mar 2026, 12:00' };
    const { container } = render(<CommitChart series={series} markers={[mark(1, '2026-03-02T10:00:00Z'), mark(2, '2026-03-03T10:00:00Z')]} event={event} />);
    expect(container.querySelectorAll('rect.chart-event')).toHaveLength(1);
    expect(container.querySelectorAll('line.chart-event-edge')).toHaveLength(2);
    expect(container.querySelector('desc')).toHaveTextContent('The event dates are shaded: 3 Mar 2026, 00:00 to 4 Mar 2026, 12:00.');
    expect(container.querySelector('.chart-legend')).toHaveTextContent('Event dates: 3 Mar 2026, 00:00 to 4 Mar 2026, 12:00');
    const rows = within(screen.getByRole('region', { name: 'AI (confirmed): 2 marks' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('3 Mar 2026, 10:00 · during the event');
    expect(rows[1]).toHaveTextContent('2 Mar 2026, 10:00 · before the event');
  });

  it('says so when it lies outside the chart', () => {
    const event = { window: { start: utc(20), end: utc(21) }, zone: 'UTC', text: '20 Mar 2026, 00:00 to 21 Mar 2026, 00:00' };
    const { container } = render(<CommitChart series={series} event={event} />);
    expect(container.querySelector('rect.chart-event')).toBeNull();
    expect(container.querySelector('.chart-legend')).toHaveTextContent('(outside the dates on this timeline)');
  });
});
