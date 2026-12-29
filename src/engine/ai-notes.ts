/**
 * Git AI notes (https://github.com/git-ai-project/git-ai): the Git AI tool writes one git note per commit
 * under refs/notes/ai, saying which lines an AI coding session wrote, with the tool and model.
 * Format: https://github.com/git-ai-project/git-ai/blob/main/specs/git_ai_standard_v3.0.0.md
 *
 *   src/app.ts
 *     s_a2fa1392001d74::t_fdef8fb715865e 9-12      <- an AI session's lines
 *     h_55c03ed47cd416 46,61                       <- a known human's lines
 *   ---
 *   { "sessions": { "s_a2fa1392001d74": { "agent_id": { "tool": "claude", "model": "claude-opus-5-6" } } }, … }
 *
 * Only lines that an AI session or prompt wrote are evidence. Most notes in the wild have no lines at
 * all, or only a human's (https://github.com/git-ai-project/self-hosted): those say nothing about AI.
 * Nothing else in a note (people's names, emails, messages) is read. Pure: ES lib only.
 */
import type { ScanData } from './types';
import { modelIn } from './model-names';

/** What one commit's note says about one tool. */
export interface AiNoteUse {
  tool: string;
  model?: string;
  /** Lines of the commit the tool's sessions wrote. */
  lines: number;
}

/** agent_id.tool -> the name used elsewhere in the report. Test agents ("mock_ai") are not listed. */
const TOOLS: ReadonlyArray<readonly [re: RegExp, tool: string]> = [
  [/^claude/, 'Claude'],
  [/^cursor/, 'Cursor'],
  [/copilot/, 'Copilot'],
  [/^codex/, 'Codex'],
  [/^gemini/, 'Gemini'],
  [/^opencode/, 'OpenCode'],
  [/^(?:droid|factory)/, 'Factory'],
  [/^windsurf/, 'Windsurf'],
  [/^amp$/, 'Amp'],
  [/^(?:junie|jetbrains)/, 'Junie'],
  [/^continue/, 'Continue'],
];
const OTHER_TOOL = 'AI agent';

/** "9-12", "538,540,547-549" -> how many lines. 0 for anything else. */
function countLines(ranges: string): number {
  let n = 0;
  for (const part of ranges.split(',')) {
    const m = /^(\d{1,7})(?:-(\d{1,7}))?$/.exec(part);
    if (!m) return 0;
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (to < from) return 0;
    n += to - from + 1;
  }
  return n;
}

type Agent = { agent_id?: { tool?: unknown; model?: unknown } | null } | null;

/** The AI tools that wrote lines of a commit, by its note, most lines first. [] when there are none. */
export function readAiNote(text: string | null | undefined): AiNoteUse[] {
  if (typeof text !== 'string') return [];
  const cut = /(?:^|\n)---\r?\n/.exec(text);
  if (!cut) return [];
  const byKey = new Map<string, number>();
  for (const line of text.slice(0, cut.index).split('\n')) {
    // "  <session>::<trace> <ranges>" or, before Git AI 1.4, "  <16 hex digits> <ranges>".
    const m = /^ {2}(s_[0-9a-f]+|[0-9a-f]{7,64})(?:::\S+)? (\S+)\s*$/.exec(line);
    if (m) byKey.set(m[1] ?? '', (byKey.get(m[1] ?? '') ?? 0) + countLines(m[2] ?? ''));
  }
  if (byKey.size === 0) return [];
  let meta: { sessions?: Record<string, Agent> | null; prompts?: Record<string, Agent> | null } | null;
  try {
    meta = JSON.parse(text.slice(cut.index + cut[0].length)) as typeof meta;
  } catch {
    return [];
  }
  const uses = new Map<string, AiNoteUse>();
  for (const [key, lines] of byKey) {
    const agent = (key.startsWith('s_') ? meta?.sessions : meta?.prompts)?.[key]?.agent_id;
    const name = typeof agent?.tool === 'string' ? agent.tool.toLowerCase() : '';
    if (lines === 0 || name === '' || /mock|^human|^test/.test(name)) continue;
    const tool = TOOLS.find(([re]) => re.test(name))?.[1] ?? OTHER_TOOL;
    const model = typeof agent?.model === 'string' ? modelIn(agent.model) : undefined;
    const had = uses.get(tool);
    if (!had) uses.set(tool, { tool, lines, ...(model === undefined ? {} : { model }) });
    else {
      had.lines += lines;
      if (had.model === undefined && model !== undefined) had.model = model;
    }
  }
  return [...uses.values()].sort((a, b) => b.lines - a.lines);
}

/** Commit sha -> what its Git AI note says and where the note is (only commits with AI-written lines). */
export function aiNotesBySha(scan: Pick<ScanData, 'aiNotes'>): Map<string, { uses: AiNoteUse[]; path: string }> {
  const out = new Map<string, { uses: AiNoteUse[]; path: string }>();
  scan.aiNotes?.shas.forEach((sha, i) => {
    const uses = readAiNote(scan.aiNotes?.blobs[`b${String(i)}`]?.text);
    if (uses.length > 0) out.set(sha, { uses, path: scan.aiNotes?.paths[i] ?? sha });
  });
  return out;
}
