/** Git AI notes: https://github.com/git-ai-project/git-ai/blob/main/specs/git_ai_standard_v3.0.0.md */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/engine/analyze';
import { readAiNote } from '../../src/engine/ai-notes';
import type { ScanData } from '../../src/engine/types';
import truncatedJson from '../fixtures/truncated-scan.json';

const base: ScanData = truncatedJson;
const agent = (tool: string, model: string) => ({ agent_id: { tool, id: 'x', model } });
const note = (lines: string[], meta: unknown) => `src/app.ts\n${lines.map((l) => `  ${l}`).join('\n')}\n---\n${JSON.stringify(meta)}`;

describe('readAiNote', () => {
  it('counts the lines of each AI session, with tool and model', () => {
    // Shape: https://github.com/shortdiv/caniuse-agents/blob/b550c41befcefe31ebd0e7f090b8563db383ddbb/b8f3b065bf20a015e1415a1eaa13771e6c1a2d6a
    const text = note(['s_a2fa1392001d74::t_fdef8fb715865e 9-12,20', 's_b1::t_2 1', 'h_55c03ed47cd416 46,61'], {
      sessions: { s_a2fa1392001d74: agent('claude', 'claude-opus-5-6'), s_b1: agent('codex', 'gpt-5.6-sol') },
      humans: { h_55c03ed47cd416: { author: 'Dev <dev@example.com>' } },
    });
    expect(readAiNote(text)).toEqual([
      { tool: 'Claude', lines: 5, model: 'Claude Opus 5.6' },
      { tool: 'Codex', lines: 1, model: 'GPT-5.6 Sol' },
    ]);
  });

  it('reads the older form, keyed by prompt', () => {
    expect(readAiNote(note(['0123456789abcdef 1-3'], { prompts: { '0123456789abcdef': agent('cursor', 'unknown') } }))).toEqual([{ tool: 'Cursor', lines: 3 }]);
  });

  it("says nothing for a human's lines, a session without lines, a test agent or a broken note", () => {
    const sessions = { s_a1: agent('claude', 'claude-opus-5-6'), s_b2: agent('mock_ai', 'unknown') };
    expect(readAiNote(note(['h_55c03ed47cd416 1-40'], { sessions }))).toEqual([]);
    expect(readAiNote(`---\n${JSON.stringify({ sessions })}`)).toEqual([]);
    expect(readAiNote(note(['s_b2::t_1 1-4'], { sessions }))).toEqual([]);
    expect(readAiNote('src/app.ts\n  s_a1::t_1 1-4\n---\n{not json')).toEqual([]);
    expect(readAiNote('a note somebody wrote by hand')).toEqual([]);
    expect(readAiNote(null)).toEqual([]);
  });
});

describe('analyze', () => {
  it('makes a note tier A evidence for its commit, linked to the note itself', () => {
    const c = base.commits[0];
    if (!c) throw new Error('fixture has no commits');
    const notesSha = 'e'.repeat(40);
    const path = `${c.sha.slice(0, 2)}/${c.sha.slice(2)}`;
    const report = analyze({
      ...base,
      repo: { ...base.repo, aiNotesRef: { sha: notesSha } },
      aiNotes: { shas: [c.sha], paths: [path], blobs: { b0: { text: note(['s_a1::t_1 1-26'], { sessions: { s_a1: agent('claude', 'claude-opus-5-6') } }) } } },
    });
    const found = report.evidence.filter((e) => e.kind === 'ai-note');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      tier: 'A',
      tool: 'Claude',
      model: 'Claude Opus 5.6',
      snippet: '26 lines written by Claude (Claude Opus 5.6)',
      url: `https://github.com/${base.repo.owner}/${base.repo.name}/blob/${notesSha}/${path}`,
    });
    expect(found[0]?.counts.commit).toBe(c.sha);
    expect(report.headline.commits.declared).toBeGreaterThanOrEqual(1);
  });
});
