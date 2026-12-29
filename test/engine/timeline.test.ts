/** The "AI (confirmed)" marks: only on confirmed items, one per commit or pull request. */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/engine/analyze';
import { isConfirmed } from '../../src/engine/confirmed';
import { buildRecord } from '../../src/engine/record';
import { buildTimeline, confirmedMarkers, type TimelineMarker } from '../../src/engine/timeline';
import type { CommitNode, Evidence, ScanData } from '../../src/engine/types';
import mergeStylesScan from '../fixtures/merge-styles-scan.json';
import sampleScan from '../fixtures/sample-scan.json';
import truncatedScan from '../fixtures/truncated-scan.json';

const scan = (): ScanData => structuredClone(sampleScan);
const FIXTURES: Array<[string, ScanData]> = [
  ['sample', sampleScan],
  ['merge styles', mergeStylesScan],
  ['truncated', truncatedScan],
];
const confirmed = (list: readonly TimelineMarker[] | undefined) => (list ?? []).filter((m) => m.confirmed !== undefined);

/** A plain human commit; tests put one signal on it. */
function commit(i: number, over: Partial<CommitNode> = {}): CommitNode {
  const actor = { name: 'Jo Person', email: 'jo@example.org', user: { login: 'jo-example' } };
  const date = `2026-11-0${String(i)}T10:00:00Z`;
  return { sha: String(i).repeat(40), message: 'Add a page', authoredDate: date, committedDate: date, author: actor, committer: actor, parents: { totalCount: 1 }, ...over };
}

/** The sample repo with these commits only: no pull requests and no config files. */
function repoWith(commits: CommitNode[]): ScanData {
  return { ...scan(), commits, prs: [], prCommits: [], rootFiles: [], githubDir: [], configHistory: [] };
}

describe('confirmed marks', () => {
  it.each(FIXTURES)('%s: exactly the commits and PRs with confirmed evidence, once each', (_name, json) => {
    const report = analyze(structuredClone(json));
    const want = new Set<string>();
    for (const e of report.evidence.filter(isConfirmed)) {
      if (e.subject.type === 'commit') want.add(`https://github.com/${report.repo.nameWithOwner}/commit/${e.subject.sha}`);
      if (e.subject.type === 'pr') want.add(`https://github.com/${report.repo.nameWithOwner}/pull/${String(e.subject.number)}`);
    }
    const marks = confirmed(report.timeline);
    expect(marks.map((m) => m.url).sort()).toEqual([...want].sort());
    for (const m of marks) expect(m.kind).toBe('proof');
    expect((report.timeline ?? []).filter((m) => m.kind === 'proof')).toHaveLength(marks.length);
  });

  it('config files, tier C agents, agent branches and people named after a tool get no mark', () => {
    const claude = { name: 'Claude Dupont', email: 'claude.dupont@example.net', user: { login: 'claude-dupont' } };
    const staff = { name: 'Ann Person', email: 'ann@anthropic.com', user: { login: 'ann-example' } };
    const s = repoWith([commit(1, { author: claude, committer: claude }), commit(2, { author: staff, committer: staff })]);
    s.rootFiles = [{ name: 'CLAUDE.md', type: 'blob' }];
    s.configHistory = [{ path: 'CLAUDE.md', sha: '3'.repeat(40), date: '2026-11-03T10:00:00Z' }];
    s.prs = [{ prId: 'PR_x', number: 7, title: 'Tidy up', body: '- [ ] AI assistance was used\n- [x] I did not use AI', createdAt: '2026-11-04T10:00:00Z', mergedAt: '2026-11-04T12:00:00Z', headRefName: 'claude/tidy-up', author: { __typename: 'User', login: 'claude' }, mergeCommit: null }];
    const report = analyze(s);
    expect(report.repoEvidence.length).toBeGreaterThan(0);
    expect(confirmed(report.timeline)).toEqual([]);

    const tierC: Evidence = {
      id: 'x', tier: 'C', tool: 'Isaac', kind: 'unverified-agent', source: 'commit', subject: { type: 'commit', sha: '1'.repeat(40), title: 'x' },
      snippet: 'x', url: 'https://github.com/a/b', counts: { commit: null, pr: null }, squashTrace: false, date: '2026-11-01T10:00:00Z',
    };
    expect(confirmedMarkers(s, [tierC])).toEqual([]);
  });

  it('a disclosure is a confirmed item too', () => {
    const report = analyze(repoWith([commit(1), commit(2, { message: 'Fix the parser\n\nAssisted-by: Codex' })]));
    expect(confirmed(report.timeline).map((m) => m.url)).toEqual([`https://github.com/example-org/widget/commit/${'2'.repeat(40)}`]);
  });

  it('says which tool and model, who and when, with each tool once', () => {
    const base: Evidence = {
      id: 'e1', tier: 'A', tool: 'Claude', kind: 'co-author-trailer', source: 'commit', subject: { type: 'commit', sha: '1'.repeat(40), title: 'Add a page' },
      snippet: 'noreply@anthropic.com', url: 'https://github.com/example-org/widget/commit/1', counts: { commit: '1'.repeat(40), pr: null }, squashTrace: false, date: '2026-11-01T10:00:00Z',
    };
    const marks = confirmedMarkers(repoWith([commit(1)]), [
      base,
      { ...base, id: 'e2', kind: 'generated-footer', model: 'Claude Opus 4.5' },
      { ...base, id: 'e3', tier: 'B', tool: 'declared', kind: 'declaration' },
    ]);
    expect(marks).toEqual([
      {
        kind: 'proof',
        date: '2026-11-01T10:00:00Z',
        url: `https://github.com/example-org/widget/commit/${'1'.repeat(40)}`,
        label: 'Commit 1111111: Add a page',
        confirmed: { type: 'commit', tools: [{ tool: 'Claude', model: 'Claude Opus 4.5' }], author: 'jo-example', counted: true },
      },
    ]);
  });

  it('names the author by login, else by name, never by email', () => {
    const signed = 'Add a page\n\nCo-authored-by: Claude <noreply@anthropic.com>';
    const who = (author: CommitNode['author']) => confirmed(analyze(repoWith([commit(1, { message: signed, author })])).timeline)[0]?.confirmed?.author;
    expect(who({ name: 'Jo Person', email: 'jo@example.org', user: { login: 'jo-example' } })).toBe('jo-example');
    expect(who({ name: 'Jo Person', email: 'jo@example.org', user: null })).toBe('Jo Person');
    expect(who({ name: 'jo@example.org', email: 'jo@example.org', user: null })).toBeNull();
    expect(who(null)).toBeNull();
  });

  it('a PR whose squash commit is marked itself is not counted a second time', () => {
    const marks = confirmed(analyze(scan()).timeline);
    const pr = (n: number) => marks.find((m) => m.url.endsWith(`/pull/${String(n)}`))?.confirmed;
    // PR 1: its squash commit kept the AI credit. PR 2: only the pull request says so.
    expect(pr(1)).toMatchObject({ type: 'pr', counted: false, author: 'devin-ai-integration[bot]' });
    expect(pr(2)).toMatchObject({ type: 'pr', counted: true });
    expect(marks.filter((m) => m.confirmed?.type === 'commit').every((m) => m.confirmed?.counted)).toBe(true);
  });

  it('marks every confirmed commit of a long history', () => {
    const commits = Array.from({ length: 300 }, (_, i) =>
      commit(1, { sha: i.toString(16).padStart(40, '0'), message: `Step ${String(i)}\n\nCo-authored-by: Claude <noreply@anthropic.com>` }),
    );
    expect(confirmed(analyze(repoWith(commits)).timeline)).toHaveLength(300);
  });

  it('the anonymous record holds no marks, authors or commit dates', () => {
    const report = analyze(scan());
    expect(report.commitDates).toEqual(scan().commits.map((c) => c.committedDate));
    const json = JSON.stringify(buildRecord(report, 'standard'));
    for (const m of confirmed(report.timeline)) {
      expect(json).not.toContain(m.url);
      if (m.confirmed?.author) expect(json).not.toContain(m.confirmed.author);
    }
    // (The repo's own creation date is in the record, and may equal its first commit's.)
    for (const d of report.commitDates ?? []) if (d !== report.repo.createdAt) expect(json).not.toContain(d);
  });

  it('comes oldest first together with the other markers', () => {
    const s = scan();
    const dates = buildTimeline(s, analyze(s).evidence, { commits: [], prs: [] }, null).map((m) => m.date);
    expect(dates).toEqual([...dates].sort());
  });
});
