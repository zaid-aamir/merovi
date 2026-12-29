/** The model a signature names (upgrade step 1): src/engine/model-names.ts and Evidence.model. */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/engine';
import { detectCommit, detectPrDescription } from '../../src/engine/detectors';
import { modelIn } from '../../src/engine/model-names';
import type { GitActor, ScanData } from '../../src/engine/types';
import sampleJson from '../fixtures/sample-scan.json';

const JANE: GitActor = { name: 'Jane', email: 'jane@x.org', user: null };
const commit = (message: string) => detectCommit({ message, author: JANE, committer: JANE });

describe('modelIn: normalised model names', () => {
  it.each([
    ['Claude Opus 4.5', 'Claude Opus 4.5'],
    ['claude-opus-4-5-20251101', 'Claude Opus 4.5'],
    ['claude-opus-4-20250514', 'Claude Opus 4'],
    ['Claude 3.7 Sonnet', 'Claude Sonnet 3.7'],
    ['claude-3-5-sonnet-20241022', 'Claude Sonnet 3.5'],
    ['Claude Fable 5 (1M context)', 'Claude Fable 5'],
    ['Claude Code, Opus 5.5', 'Claude Opus 5.5'],
    ['gpt-6.2-sol-fast', 'GPT-6.2 Sol'],
    ['GPT-5.2-Codex', 'GPT-5.2 Codex'],
    ['openai/gpt-4o', 'GPT-4o'],
    ['gemini-2.5-flash-lite', 'Gemini 2.5 Flash Lite'],
    ['glm-5.3', 'GLM-5.3'],
    ['qwen3-coder-plus', 'Qwen3 Coder Plus'],
    ['grok-code-fast-1', 'Grok Code Fast 1'],
  ])('%s -> %s', (text, want) => {
    expect(modelIn(text)).toBe(want);
  });

  it.each(['Claude', 'Claude Code', 'Claude Dupont 3', 'Gemini CLI', 'Opus 5', 'Sonnet 18', 'Cursor Agent'])('%s names no model', (text) => {
    expect(modelIn(text)).toBeUndefined();
  });
});

describe('the model on a hit', () => {
  it.each([
    // https://github.com/daltoniam/switchboard/commit/97a39dbfe1fcac5cbb5744c08765b00a81ce7de9 (an id as the name)
    ['Co-Authored-By: claude-opus-5-5 <noreply@anthropic.com>', 'Claude', 'Claude Opus 5.5'],
    ['Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>', 'Claude', 'Claude Opus 4.5'],
    // https://github.com/loveholidays/git-slack-bot/commit/43abb6c19ae09e1c5a0a7b1189083b9225fa902c ("Codex (GPT-5)")
    ['Co-authored-by: Codex (gpt-5.2-codex) <noreply@openai.com>', 'Codex', 'GPT-5.2 Codex'],
  ])('%s', (line, tool, model) => {
    const hit = commit(`fix\n\n${line}`).find((h) => h.tool === tool);
    expect(hit?.model).toBe(model);
  });

  it('a footer takes its model from its own line or a "Model:" line right below, never from the subject', () => {
    expect(detectPrDescription('Generated with [Claude Code] (Claude Sonnet 4.5)')[0]?.model).toBe('Claude Sonnet 4.5');
    expect(detectPrDescription('Generated with [Claude Code]\n\nModel: claude-opus-4-5')[0]?.model).toBe('Claude Opus 4.5');
    expect(detectPrDescription('Support claude-opus-4-5\n\nGenerated with [Claude Code]')[0]).not.toHaveProperty('model');
    expect(detectPrDescription('Written with Claude to support GPT-5')[0]).not.toHaveProperty('model');
    expect(commit('aider: add gpt-5 support')[0]).not.toHaveProperty('model');
  });

  it('of several co-author lines of one tool, one that names its model leads', () => {
    const hits = commit('x\n\nCo-authored-by: Claude <noreply@anthropic.com>\nCo-authored-by: Claude Opus 4.5 <noreply@anthropic.com>');
    expect(hits[0]?.model).toBe('Claude Opus 4.5');
  });

  it('reaches the report, and is absent when no model is named', () => {
    const base = sampleJson as ScanData;
    const [first, second, ...rest] = base.commits;
    if (!first || !second) throw new Error('fixture has commits');
    const scan: ScanData = {
      ...base,
      prs: [],
      prCommits: [],
      commits: [
        { ...first, message: 'a\n\nCo-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>' },
        { ...second, message: 'b\n\nCo-Authored-By: Claude <noreply@anthropic.com>' },
        ...rest,
      ],
    };
    const of = (sha: string) => analyze(scan).evidence.find((e) => e.counts.commit === sha && e.kind === 'co-author-trailer');
    expect(of(first.sha)?.model).toBe('Claude Opus 4.5');
    expect(of(second.sha)).toBeDefined();
    expect(of(second.sha)).not.toHaveProperty('model');
  });
});
