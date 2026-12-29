/**
 * The proof rule (round 3): one confirmed AI signature or declaration anywhere the scan reads -> 99%,
 * basis "confirmed", and a plain headline. Hints (config files, agent branches, tier C) never confirm.
 * Everything runs through analyze(), with the shipped detectors and the shipped model.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/engine/analyze';
import { buildRecord } from '../../src/engine/record';
import type { CommitNode, GitActor, PullRequestNode, ScanData } from '../../src/engine/types';
import sampleScan from '../fixtures/sample-scan.json';

const CLAUDE = 'Co-Authored-By: Claude <noreply@anthropic.com>';
const SAM: GitActor = { name: 'Sam Doe', email: 'sam@example.com', user: { login: 'samdoe' } };

/** Commit i of a slow, plain history, i days after 5 January 2024. */
function commit(i: number, message = `Tweak ${String(i)}`, author: GitActor = SAM): CommitNode {
  const iso = new Date(Date.UTC(2024, 0, 5, 9) + i * 86_400_000).toISOString().replace('.000', '');
  return { sha: i.toString(16).padStart(40, '0'), message, authoredDate: iso, committedDate: iso, author, committer: author, parents: { totalCount: 1 } };
}

function pr(n: number, body = 'Small fix', extra: Partial<PullRequestNode> = {}): PullRequestNode {
  return {
    prId: `PR_${String(n)}`,
    number: n,
    title: `Change ${String(n)}`,
    body,
    createdAt: '2024-02-05T09:00:00Z',
    mergedAt: '2024-02-05T10:00:00Z',
    headRefName: `feature-${String(n)}`,
    author: { __typename: 'User', login: 'samdoe' },
    mergeCommit: null,
    ...extra,
  };
}

/** `n` plain commits, newest first like GitHub; `change` swaps in special ones by index. */
function history(n: number, change: Record<number, CommitNode> = {}): CommitNode[] {
  return Array.from({ length: n }, (_, i) => change[i] ?? commit(i)).reverse();
}

function scanOf(commits: CommitNode[], prs: PullRequestNode[] = [], extra: Partial<ScanData> = {}): ScanData {
  const base = structuredClone(sampleScan) as ScanData;
  return {
    ...base,
    rootFiles: [],
    githubDir: [],
    rootCommit: null,
    commits,
    prs,
    prCommits: [],
    repo: { ...base.repo, totalCommits: commits.length, totalMergedPrs: prs.length },
    ...extra,
  };
}

function expectConfirmed(scan: ScanData, headline: string, howMuch: string): void {
  const e = analyze(scan).estimate;
  expect(e.basis).toBe('confirmed');
  expect(e.percent).toBe(99);
  expect(e.chance).toBeLessThan(1);
  expect(e.confirmed?.headline).toBe(headline);
  expect(e.confirmed?.howMuch).toBe(howMuch);
  // Nothing else moved it, and it is no "too little history" case.
  expect(e.reasons.map((r) => r.id)).toEqual(['confirmed']);
  expect(e.thin).toBeNull();
}

function expectNotConfirmed(scan: ScanData): void {
  const e = analyze(scan).estimate;
  expect(e.basis).toBe('patterns');
  expect(e.confirmed).toBeNull();
  expect(e.percent).toBeLessThan(99);
  expect(e.reasons.map((r) => `${r.id} ${r.text}`).join('\n')).not.toMatch(/confirmed/i);
}

describe('one confirmed item settles it', () => {
  it('500 commits, 1 with a Claude signature: 99%, and "how much" stays apart', () => {
    const scan = scanOf(history(500, { 250: commit(250, `Add search\n\n${CLAUDE}`) }));
    expectConfirmed(scan, 'AI use confirmed: we found a Claude signature on 1 commit.', '1 of 500 commits has an AI signature.');
    expect(analyze(scan).evidence.map((e) => e.subject)).toEqual([{ type: 'commit', sha: commit(250).sha, title: 'Add search' }]);
  });

  it('a tiny repo with one signed commit: 99%, not "too little history"', () => {
    expectConfirmed(
      scanOf(history(3, { 1: commit(1, `Add search\n\n${CLAUDE}`) })),
      'AI use confirmed: we found a Claude signature on 1 commit.',
      '1 of 3 commits has an AI signature.',
    );
  });

  it('one ticked "AI was used" box, or one "Assisted-by:" line, is enough', () => {
    const scan = scanOf(history(40), [pr(1, 'Fix the parser.\n\n- [x] AI assistance was used'), pr(2)]);
    expectConfirmed(scan, 'AI use confirmed: 1 pull request says AI was used.', '1 of 2 merged pull requests has an AI declaration.');
    const assisted = scanOf(history(40, { 7: commit(7, 'Fix the parser\n\nAssisted-by: Claude') }));
    expect(analyze(assisted).evidence.map((e) => e.kind)).toEqual(['disclosure']);
    expectConfirmed(assisted, 'AI use confirmed: 1 commit says AI was used.', '1 of 40 commits has an AI declaration.');
  });

  it('a pull request opened by an AI bot account', () => {
    const e = analyze(scanOf(history(40), [pr(1, 'Small fix', { author: { __typename: 'Bot', login: 'devin-ai-integration' } }), pr(2)])).estimate;
    expect(e.percent).toBe(99);
    expect(e.confirmed?.headline).toBe('AI use confirmed: we found a Devin signature on 1 pull request.');
  });

  it('names the tools, most used first, and counts commits and pull requests', () => {
    const scan = scanOf(
      history(1200, {
        10: commit(10, `One\n\n${CLAUDE}`),
        11: commit(11, `Two\n\n${CLAUDE}`),
        12: commit(12, 'Three\n\nCo-authored-by: Cursor <cursoragent@cursor.com>'),
      }),
      [pr(1, 'Small fix\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)'), pr(2)],
    );
    expectConfirmed(
      scan,
      'AI use confirmed: AI signatures on 3 commits and 1 pull request (Claude, Cursor).',
      '3 of 1,200 commits and 1 of 2 merged pull requests have an AI signature.',
    );
  });

  it('says "signatures and declarations" when both kinds are found, on different items', () => {
    expectConfirmed(
      scanOf(history(40, { 3: commit(3, `One\n\n${CLAUDE}`) }), [pr(1, '- [x] AI assistance was used')]),
      'AI use confirmed: AI signatures and declarations on 1 commit and 1 pull request (Claude).',
      '1 of 40 commits and 1 of 1 merged pull requests have an AI signature or declaration.',
    );
  });

  it('a signature that only a deeper scan reached confirms too', () => {
    // 700 commits read; the signed one is the oldest, far outside the newest 500 the patterns read.
    const deep = scanOf(history(700, { 0: commit(0, `Start\n\n${CLAUDE}`) }));
    expectConfirmed(deep, 'AI use confirmed: we found a Claude signature on 1 commit.', '1 of 700 commits has an AI signature.');
    expectNotConfirmed({ ...deep, commits: deep.commits.slice(0, 500) });
  });

  it('says "built with" for an app builder that signed most commits, not for one commit in a long history', () => {
    const LOVABLE = 'X-Lovable-Edit-ID: edt-0a1b2c3d-1111-2222-3333-444455556666';
    const signed = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, commit(i, `Changes\n\n${LOVABLE}`)]));
    expectConfirmed(scanOf(history(40, signed(30))), 'AI use confirmed: built with Lovable. AI signatures on 30 commits.', '30 of 40 commits have an AI signature.');
    expectConfirmed(scanOf(history(40, signed(1))), 'AI use confirmed: we found a Lovable signature on 1 commit.', '1 of 40 commits has an AI signature.');
  });

  it('is stored in the scan record without a shape change', () => {
    const record = buildRecord(analyze(scanOf(history(40, { 3: commit(3, `One\n\n${CLAUDE}`) }))), 'standard');
    expect(record?.estimate).toMatchObject({ likelihood: 99, basis: 'confirmed', thin: false, reasons: ['+confirmed'] });
    expect(record?.estimate.measured.commits).toBe(40);
  });
});

describe('what never confirms', () => {
  it('nothing at all', () => {
    expectNotConfirmed(scanOf(history(40), [pr(1)]));
  });

  it('only a CLAUDE.md', () => {
    const scan = scanOf(history(40), [], { rootFiles: [{ name: 'CLAUDE.md', type: 'blob' }] });
    expect(analyze(scan).repoEvidence).toHaveLength(1);
    expectNotConfirmed(scan);
  });

  it('only claude/ branches, even on every pull request', () => {
    expectNotConfirmed(scanOf(history(40), Array.from({ length: 10 }, (_, i) => pr(i + 1, 'Small fix', { headRefName: `claude/change-${String(i)}` }))));
  });

  it('only a tier C agent', () => {
    const scan = scanOf(history(40, { 5: commit(5, 'Refactor', { name: 'Isaac', email: 'no-reply@databricks.com', user: null }) }));
    expect(analyze(scan).unverified).toHaveLength(1);
    expectNotConfirmed(scan);
  });

  it('a person called Claude Smith, or one with an @anthropic.com address', () => {
    const smith: GitActor = { name: 'Claude Smith', email: 'claude.smith@example.com', user: { login: 'claudesmith' } };
    const employee: GitActor = { name: 'Alex Roe', email: 'aroe@anthropic.com', user: { login: 'aroe' } };
    expectNotConfirmed(scanOf(history(40, { 4: commit(4, 'Add search', smith), 5: commit(5, 'Add filters\n\nCo-authored-by: Claude Smith <claude.smith@example.com>', employee) })));
  });

  it('a ticked "I did not use AI" box, an unticked box, or text in an HTML comment', () => {
    expectNotConfirmed(
      scanOf(history(40), [
        pr(1, 'Fix.\n\n- [x] I did not use AI'),
        pr(2, 'Fix.\n\n- [ ] AI assistance was used'),
        pr(3, 'Fix.\n\n<!-- - [x] AI assistance was used -->'),
      ]),
    );
  });
});
