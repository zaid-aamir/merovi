/**
 * The AI model a signature names ("Co-Authored-By: Claude Opus 4.5 <…>", "Assisted-by: Codex:gpt-5.2-codex",
 * a Git AI note's "claude-opus-5-6"), normalised for display. Only known model families are read, so
 * no other text of a signature (a person's name, a path) can reach the report.
 *
 * Real examples these forms come from:
 *  - https://github.com/jpe-ansible/ansible-collection-platform/commit/629f0022d9ee49fb82af5496bebad824d756dabf  "Claude:claude-opus-5-6"
 *  - https://github.com/torvalds/linux/commit/7d05700d2b8e1dfd1f8f89269bc399011c4d3bf7  "Gemini:gemini-4-neon"
 *  - https://github.com/daltoniam/switchboard/commit/7187ec5d4302a92af998e44506c581c6273967e9  "GPT-6.2 Sol", "Crush:gpt-6.2-sol"
 *  - https://github.com/tusharneje-07/archboard/commit/1e743bbc4556a095755be6018e67d76cc2c595e0  "gemini-cli gemini-2.0-flash"
 *  - https://github.com/eclipse-oniro-mirrors/communication_dsoftbus/commit/af9188a329e869738a0339541cddaa008b5f7fa3  "opencode (glm-5.3)"
 *
 * Pure: ES lib only.
 */

/** Separator inside a model name or id: "Opus 4.5", "opus-4-5", "opus_4.5". */
const S = '[ \\t_-]+';
/** A version like 4, 4.5 or 4-5; a date after it ("-20250514") is not part of it. */
const VERSION = '(\\d{1,2})(?:[._-](\\d{1,2}))?(?!\\d)';
const CLAUDE_FAMILY = '(opus|sonnet|haiku|fable)';
const START = '(?<![A-Za-z0-9])';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const ver = (major: string | undefined, minor: string | undefined) => `${major ?? ''}${minor === undefined ? '' : `.${minor}`}`;
const words = (s: string | undefined) =>
  (s ?? '')
    .split(/[ \t_-]+/)
    .filter((w) => w !== '')
    .map((w) => ` ${cap(w)}`)
    .join('');

type Rule = readonly [re: RegExp, name: (m: RegExpExecArray) => string];

const RULES: readonly Rule[] = [
  // "Claude Opus 4.5", "claude-opus-4-5-20251101", "Claude Opus" (no version given).
  [new RegExp(`${START}claude${S}${CLAUDE_FAMILY}(?:${S}${VERSION})?(?![A-Za-z])`, 'i'), (m) => `Claude ${cap(m[1] ?? '')}${m[2] ? ` ${ver(m[2], m[3])}` : ''}`],
  // Older order: "Claude 3.7 Sonnet", "claude-3-5-sonnet-20241022".
  [new RegExp(`${START}claude${S}${VERSION}${S}${CLAUDE_FAMILY}(?![A-Za-z])`, 'i'), (m) => `Claude ${cap(m[3] ?? '')} ${ver(m[1], m[2])}`],
  [
    new RegExp(`${START}gpt[ \\t_-]?(\\d{1,2}(?:\\.\\d{1,2})?o?)(?![0-9])((?:${S}(?:codex|mini|nano|pro|max|turbo|spark|sol|astra)(?![A-Za-z]))*)`, 'i'),
    (m) => `GPT-${(m[1] ?? '').toLowerCase()}${words(m[2])}`,
  ],
  [
    new RegExp(`${START}gemini${S}(\\d{1,2}(?:\\.\\d{1,2})?)(?![0-9])((?:${S}(?:pro|flash|ultra|lite|neon|hydrogen)(?![A-Za-z]))*)`, 'i'),
    (m) => `Gemini ${m[1] ?? ''}${words(m[2])}`,
  ],
  [new RegExp(`${START}grok${S}(code${S}fast${S})?(\\d{1,2}(?:\\.\\d{1,2})?)(?![0-9])`, 'i'), (m) => `Grok ${m[1] ? 'Code Fast ' : ''}${m[2] ?? ''}`],
  [new RegExp(`${START}glm[ \\t_-]?(\\d{1,2}(?:\\.\\d{1,2})?)(?![0-9])`, 'i'), (m) => `GLM-${m[1] ?? ''}`],
  [new RegExp(`${START}deepseek${S}([vr]\\d{1,2}(?:\\.\\d{1,2})?)(?![0-9])`, 'i'), (m) => `DeepSeek ${(m[1] ?? '').toUpperCase()}`],
  [new RegExp(`${START}kimi${S}(k\\d{1,2}(?:\\.\\d{1,2})?)(?![0-9])`, 'i'), (m) => `Kimi ${(m[1] ?? '').toUpperCase()}`],
  [
    new RegExp(`${START}qwen[ \\t_-]?(\\d{1,2}(?:\\.\\d{1,2})?)(?![0-9])((?:${S}(?:coder|max|plus)(?![A-Za-z]))*)`, 'i'),
    (m) => `Qwen${m[1] ?? ''}${words(m[2])}`,
  ],
];

/** "Opus 5.5" without "Claude" right before it: read only when the text names Claude somewhere. */
const BARE_CLAUDE: Rule = [new RegExp(`${START}${CLAUDE_FAMILY}${S}${VERSION}(?![A-Za-z])`, 'i'), (m) => `Claude ${cap(m[1] ?? '')} ${ver(m[2], m[3])}`];

/** The first AI model named in `text`, normalised ("Claude Opus 4.5"), or undefined. */
export function modelIn(text: string): string | undefined {
  let best: { at: number; name: string } | undefined;
  for (const [re, name] of /claude/i.test(text) ? [...RULES, BARE_CLAUDE] : RULES) {
    const m = re.exec(text);
    if (m && (best === undefined || m.index < best.at)) best = { at: m.index, name: name(m) };
  }
  return best?.name;
}
