/**
 * Detection rules: a TypeScript port of reference/detectors.py.
 *
 *  Tier A = a known AI tool's own signature (identity, trailer, footer, session link, bot author).
 *  Tier B = an explicit human declaration of AI use (ticked disclosure box, "Made with AI", ...).
 *  Tier C = a possible AI agent we cannot verify from public info. Reported, never counted.
 *  AI *review* bots (Bugbot, CodeRabbit, Greptile, Ellipsis, cubic) are not authorship: their
 *  blocks and lines are stripped from PR descriptions before matching.
 *
 * Python regex semantics are kept on purpose (the reference tests were written against them):
 *  - `^`/`$` under re.M mean "after/before \n" only (JS `m` also splits on \r, \u2028, ...).
 *  - `\Z` is the very end of the text (JS `$` without `m`).
 *  - `.` without re.S excludes only \n (JS `.` also excludes \r, \u2028, \u2029).
 *  - `\w`, `\b`, `\d`, `\s` are Unicode-aware in Python 3 (JS versions are ASCII or differ).
 *  - str.splitlines() splits on more than \n.
 * So no JS `m`/`s` flags are used; the helpers below spell those rules out.
 *
 * Porting changes (CLAUDE.md traps):
 *  - No whole-domain identities: Windsurf (`@windsurf.com|@codeium.com`) and Kiro (`@kiro.dev`)
 *    are dropped (humans work there). Only exact agent addresses are matched.
 *  - PR authors match only when GitHub says the account is a Bot (`__typename: "Bot"`); GraphQL
 *    gives bot logins without "[bot]" ("claude", "Copilot"), and a human can own those names.
 *  - Copilot's coding agent opens PRs as the Bot login "Copilot": matched Bot-only.
 *
 * Signatures added after the port name a public commit, PR or official page where the tool itself wrote
 * them, in a comment next to the pattern. No example, no pattern.
 *
 * Pure: ES lib only.
 */
import type { Actor, CommitNode, EvidenceKind, GitActor, PullRequestNode, Tier } from './types';
import { DECLARED_TOOL } from './types';
import { modelIn } from './model-names';

/* ------------------------------------------------------------------------------------------
 * Python-semantics building blocks (all patterns use the `u` flag)
 * ---------------------------------------------------------------------------------------- */

/** Python 3 `\w` (Unicode letters, digits, underscore). */
const W = '[\\p{L}\\p{N}_]';
/** Python `\b` in front of a word character. */
const B_ = `(?<!${W})`;
/** Python `\b` after a word character. */
const _B = `(?!${W})`;
/**
 * Word end that lets a Markdown underscore follow (`_made with AI_`). Deliberately looser than
 * the reference's `\b` (CLAUDE.md trap: italics break `\b`); used only by two declarations.
 */
const _BI = '(?![\\p{L}\\p{N}])';
/** Python 3 `\s` (str.isspace(): includes \x1c-\x1f and \x85, unlike JS; excludes \uFEFF). */
const SP = '[\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
/** Python `^` under re.M: start of text or right after "\n". */
const BOL = '(?<![^\\n])';
/** Python `\Z`: the very end of the text. */
const EOS = '(?![\\s\\S])';

/**
 * Python `^\s*LIT` under re.M, written so the backwards look only runs where LIT matched
 * (a leading `^\s*` tried at every position is quadratic on long blank runs in a PR body).
 * Same matches; the match text simply starts at LIT instead of at the line start.
 */
function atLineStartAfterSpace(lit: string): string {
  return `${lit}(?<=(?:^|\\n)${SP}*${lit})`;
}

const rx = (source: string, flags = 'iu') => new RegExp(source, flags);

/* ------------------------------------------------------------------------------------------
 * Tables
 * ---------------------------------------------------------------------------------------- */

/**
 * AI identities, matched against "Name <email>" strings, co-author lines and "<login>[bot]".
 * Deliberately narrow: no bare first names (Claude, Devin, Jules are also human names) and no
 * whole company domains (humans work at anthropic.com, cursor.com, openai.com, windsurf.com,
 * codeium.com, kiro.dev).
 */
const AI_IDENTITIES: ReadonlyArray<readonly [tool: string, re: RegExp]> = [
  ['Claude', rx(`noreply@anthropic\\.com|claude@anthropic\\.com|${B_}claude\\[bot\\]|${B_}209825114\\+claude\\[bot\\]`)],
  ['Copilot', rx(`\\+copilot@users\\.noreply\\.github\\.com|copilot-swe-agent|${B_}copilot@github\\.com`)],
  // Cursor became Grok Build on 30 Nov 2026. Its cloud agents still use the "cursor" bot, cursor/ branches
  // and this address (https://github.com/gclayburg/newsgwcbroker/pull/53, 29 Dec 2026); only the name
  // in the trailer changed, so that form is listed under Grok Build below.
  ['Cursor', rx(`(?<!grok build <)cursoragent@cursor\\.com|${B_}cursor\\[bot\\]`)],
  ['Devin', rx('devin-ai-integration')],
  // "Codex (GPT-5) <noreply@openai.com>": https://github.com/loveholidays/git-slack-bot/commit/43abb6c19ae09e1c5a0a7b1189083b9225fa902c
  ['Codex', rx(`${B_}codex(?: \\([^()<>\\n]{1,40}\\))? <noreply@openai\\.com>|codex@openai\\.com|chatgpt-codex-connector`)],
  // xAI's own CLI signs "Co-Authored-By: Grok 4.6 <noreply@x.ai>":
  //   https://github.com/hypothetical-money-machine/hype-comms/commit/dd4b60558a1698d6d655bed0cbe8dc1ed37fbe64
  // Cursor under its new name signs "Grok Build <cursoragent@cursor.com>":
  //   https://github.com/jusanherndon/Solitare/commit/b75719a1891203615222771f221d6cc94e827d1d
  ['Grok Build', rx('noreply@x\\.ai(?![\\p{L}\\p{N}_.-])|grok build <cursoragent@cursor\\.com')],
  // Gemini CLI: https://github.com/tusharneje-07/archboard/commit/1e743bbc4556a095755be6018e67d76cc2c595e0 (GitHub address),
  //   https://github.com/youshinh/syki/commit/2a97388866b5089900b41e011b5688a7aa72f40c (google.com address),
  //   https://github.com/google-gemini/gemini-cli/pull/26235 (pull request by its bot)
  ['Gemini', rx('gemini-code-assist\\[bot\\]|google-labs-jules|(?<![\\p{L}\\p{N}_.-])gemini-cli(?:\\[bot\\]|@users\\.noreply\\.github\\.com|@google\\.com)')],
  // aider@aider.chat: https://github.com/Aider-AI/aider/blob/main/aider/repo.py (--attribute-co-authored-by)
  ['Aider', rx('(?:noreply|aider)@aider\\.chat|\\(aider\\) <')],
  ['OpenHands', rx('openhands@all-hands\\.dev|openhands-agent')],
  ['Amp', rx('amp@ampcode\\.com')],
  ['Factory', rx('factory-droid\\[bot\\]|droid@factory\\.ai')],
  // Windsurf: only its agent's own address; the reference's whole domains (@windsurf.com|@codeium.com) are
  // dropped. https://github.com/iBuild-ts/Football-Academy-Osaak-/commit/01a7ed4bf8e5dfe87b0ad605ad338cc8ada94ba0
  ['Windsurf', rx('(?<![\\p{L}\\p{N}_.+-])cascade@windsurf\\.ai')],
  ['Greptile (applied suggestion)', rx('greptile-apps\\[bot\\]')],
  ['CodeRabbit (applied suggestion)', rx('coderabbitai\\[bot\\]')],
  // Windsurf's review bot, only as co-author of a suggestion somebody applied (like the two above):
  //   https://github.com/ai-brad/brad/commit/0ad99337f28b956b8d1f5596d3b0dca600c2740b
  ['Windsurf (applied suggestion)', rx('windsurf-bot\\[bot\\]')],
  ['Junie', rx('junie@jetbrains\\.com')],
  // Kiro: the reference also matched the whole @kiro.dev domain. Dropped; only the no-reply address:
  //   https://github.com/LSUDOKO/GhostLot/commit/ffb9eb7f278a57eba2a990665c619ee30b1032db
  ['Kiro', rx('kiro-agent|noreply@kiro\\.dev')],
  // https://github.com/QwenLM/qwen-code/commit/28f6276ce4312b345c0f5d807d15fb5f58190116
  ['Qwen Code', rx('qwen-coder@alibabacloud\\.com')],
  // Both on https://github.com/ravvdevv/Opencline/commit/5dea21ab89f7d5a719a532a07f7d13db37a68bd8
  ['Cline', rx(`noreply@cline\\.bot|${B_}cline-cloud\\[bot\\]`)],
  // https://github.com/BrainerVirus/opencode-commandcode/commit/f6dc1621fff048de7f2b130d48940597e53b8a57 (trailer),
  // https://github.com/anomalyco/opencode/pull/77055 (bot). Not "opencode@users.noreply.github.com": the
  // GitHub login "OpenCode" belongs to a person (since 2010).
  ['OpenCode', rx(`noreply@opencode\\.ai|${B_}opencode-agent\\[bot\\]`)],
  // https://github.com/jaroslaw-bagnicki/Homelab/commit/76089efc2de0f02c74d279da8522a0117bb1c1ce
  ['Mistral Vibe', rx('(?<![\\p{L}\\p{N}_.+-])vibe@mistral\\.ai')],

  /* AI app builders: the builder's own account wrote the commit. */
  // Lovable (GitHub App "lovable-dev", owned by GPT-Engineer-App; its commits still say gpt-engineer-app[bot]):
  //   https://github.com/mindmed0123/doctor-prime-hub/commit/5aba3ec9f4e50622b157b5b7d4f28778c734d40f
  ['Lovable', rx(`${B_}(?:gpt-engineer-app|lovable-dev)\\[bot\\]`)],
  // Bolt (GitHub App "Bolt.new (by StackBlitz)"), "update from bolt agent":
  //   https://github.com/ramyarongali18/Riskscore/commit/e157323a1f612aca3b2321c89e049b489410b33a
  ['Bolt', rx(`${B_}bolt-new-by-stackblitz\\[bot\\]`)],
  // v0, "Initial commit from v0": https://github.com/andre1361/v0-bateria365-site/commit/b13cb48813efbd98e85b4eb30c233d7d44bd528b
  ['v0', rx('(?<![\\p{L}\\p{N}_.+-])it\\+v0agent@vercel\\.com')],
];

/**
 * Bot logins (GraphQL, no "[bot]" suffix) that the identity table cannot express. Checked only
 * for `__typename: "Bot"` PR authors. Copilot's coding agent opens PRs as the Bot "Copilot".
 */
const AI_BOT_LOGINS: ReadonlyArray<readonly [tool: string, re: RegExp]> = [['Copilot', rx('^copilot$')]];

/** Tier C: looks like an agent, not verifiable from public info. */
const UNVERIFIED_AGENTS: ReadonlyArray<readonly [tool: string, re: RegExp]> = [
  ['Isaac (Databricks)', rx('no-reply@databricks\\.com|written by isaac')],
  ['vllm-agent', rx('vllm-agent|claw@inferact\\.ai')],
  ['sentry-junior', rx('sentry-junior\\[bot\\]')],
  ['grafana-assistant', rx('grafana-assistant[-\\p{L}\\p{N}_]*\\[bot\\]')],
  ['n8n-assistant', rx('n8n-assistant\\[bot\\]')],
  ['mlflow automated triage', rx('created by \\[?automated triage')],
];

/** Tier A text signatures (commit messages and PR descriptions). */
const TEXT_SIGNATURES: ReadonlyArray<readonly [tool: string, kind: EvidenceKind, re: RegExp]> = [
  ['Claude', 'generated-footer', rx('generated (?:with|by) \\[?claude(?: code)?\\]?')],
  // The reference has `claude\.ai/code/session_|claude\.com/claude-code` as one pattern; split
  // here only so each hit gets the right kind.
  ['Claude', 'session-link', rx('claude\\.ai/code/session_')],
  ['Claude', 'generated-footer', rx('claude\\.com/claude-code')],
  ['Codex', 'session-link', rx('chatgpt\\.com/codex/tasks/')],
  ['Devin', 'session-link', rx('app\\.devin\\.ai/sessions/')],
  ['Cursor', 'session-link', rx('cursor\\.com/(?:background-agent|agents/bc-)')],
  ['Jules', 'session-link', rx('jules\\.google\\.com/task')],
  ['Amp', 'session-link', rx('ampcode\\.com/threads/')],
  // v0 puts this link in the pull requests it opens: https://github.com/owjnavard/estandard-calculate/pull/23
  ['v0', 'session-link', rx('\\[v0 session\\]\\(https://v0\\.app/')],
  ['Aider', 'generated-footer', rx(`${BOL}aider: `)],
  ['Copilot', 'generated-footer', rx('generated (?:with|by) \\[?(?:github )?copilot')],
  ['Gemini', 'generated-footer', rx('generated (?:with|by) \\[?gemini(?:[ -]cli)?\\]?')],
  ['Codex', 'generated-footer', rx('generated (?:with|by) \\[?(?:openai )?codex')],
  ['Cursor', 'generated-footer', rx(`generated (?:with|by) \\[?cursor${_B}`)],
  // December 2026 additions (research: CHAOSS disclosure, World of Code census).
  // Replit's Agent and Assistant. "Replit-Commit-Author: Deployment" is a person pressing Publish, not AI:
  //   https://github.com/makperova/reverse-landing/commit/29a83035a14db782732db3abc1ac2709e6fec71b
  // so "Replit Agent <agent@replit.com>" as commit author, Replit-Commit-Session-Id and -Checkpoint-Type are not
  // used: those commits have them too (https://github.com/The-Local-Guys/test-tag-reporting-tool-replit/commit/d34cdd3775197c4c1121bcd1ad7c19fada71efab).
  // Agent: https://github.com/TheWebDoc/Bakir-Contracting/commit/079e1c95af981f2980b8cd95080e33f66f5a15ee
  // Assistant: https://github.com/371-Minds/brandmind-creative-compass/commit/9dd679057ed1f4048276941ad6e5f0c394578e74
  ['Replit', 'generated-footer', rx(`${atLineStartAfterSpace('replit-commit-author:')}${SP}*(?:agent|assistant)${_B}`)],
  // As a co-author the Agent did take part: https://github.com/jawadrao5555-alt/taxnest/commit/1b5aa6fda2bfadec2704d3d4b044ae37184b456a
  ['Replit', 'co-author-trailer', rx(`${atLineStartAfterSpace('co-authored-by:')}[ \\t]*replit agent <agent@replit\\.com>`)],
  // Lovable starts every project with this commit, made in the owner's name:
  //   https://github.com/shoyub/Portfolio/commit/fc309fd591d8814327c068ee38de6f0e55835354 (2025 on)
  //   https://github.com/octorohan/sleek-glass-haven/commit/dcffd6359634611a6b50f11bff3c40006c9aa658 (older)
  ['Lovable', 'builder-commit', rx(`${BOL}(?:\\[skip lovable\\] use tech stack [a-z0-9_]+|use tech stack vite_react_shadcn_ts${_B}(?=[^\\n]*\\n+\\[skip gpt_engineer\\]))`)],
  // Lovable's id on each edit: https://github.com/mindmed0123/doctor-prime-hub/commit/5aba3ec9f4e50622b157b5b7d4f28778c734d40f
  ['Lovable', 'builder-commit', rx(`${atLineStartAfterSpace('x-lovable-edit-id:')}[ \\t]*edt-[0-9a-f-]{8,}`)],
  // https://github.com/scshafe/fighter-physics/pull/31 "Generated with OpenCode (openai/gpt-6.3-astra)"
  ['OpenCode', 'generated-footer', rx(`generated with \\[?opencode${_B}`)],
  // https://github.com/akaGelo/murlyka/pull/16
  ['Qwen Code', 'generated-footer', rx(`generated with \\[?qwen[ -]code${_B}`)],
  // https://github.com/Flynntaggart26/helpie/commit/459f9db431fe3344777d3ca33088eba9f7e27de6
  ['Cline', 'generated-footer', rx('generated with \\[cline\\]\\(https://cline\\.bot')],
  // https://github.com/agentarchdev/agentarch/pull/76. The link is part of it: "F-Droid" is an app store.
  ['Factory', 'generated-footer', rx('generated with \\[droid\\]\\(https://(?:www\\.)?factory\\.ai')],
  // https://github.com/hypothetical-money-machine/hype-comms/commit/dd4b60558a1698d6d655bed0cbe8dc1ed37fbe64
  ['Grok Build', 'generated-footer', rx(`\\u{1F916} generated with \\[?grok build${_B}`)],
  // https://github.com/jaroslaw-bagnicki/Homelab/commit/76089efc2de0f02c74d279da8522a0117bb1c1ce
  ['Mistral Vibe', 'generated-footer', rx(`generated by mistral vibe${_B}`)],
  // https://github.com/daltoniam/switchboard/commit/7187ec5d4302a92af998e44506c581c6273967e9 (the heart is part of it)
  ['Crush', 'generated-footer', rx(`\\u{1F498} generated with \\[?crush${_B}`)],
  ...(
    [
      ['Claude', 'claude'],
      ['Codex', 'codex'],
      ['Cursor', 'cursor'],
      ['Devin', 'devin'],
      ['Amp', 'amp'],
      ['Jules', 'jules'],
      ['Copilot', 'copilot'],
    ] as const
  ).map(
    ([tool, word]) =>
      [tool, 'session-link' as const, rx(`${atLineStartAfterSpace(`${word}[-_ ]session(?:[-_ ]id)?:`)}${SP}*[\\p{L}\\p{N}_-]{6,}`)] as const,
  ),
];

/** The rest of a trailer line that shows a bare "Claude" or "Devin" is the tool, not a person with that name. */
const TOOL_NOT_PERSON =
  '(?=[ \\t]*(?:$|[\\n\\r:,;()/+&[]|<(?:noreply|claude)@anthropic\\.com|<[^>\\n]*(?:\\[bot\\]|devin-ai-integration)|-?(?:code|opus|sonnet|haiku|fable|ai|cli|agent|desktop)(?![\\p{L}\\p{N}_])|v?\\d|(?:and|via|for|with|following)(?![\\p{L}\\p{N}_])))';
/** An AI tool or model at the start of a trailer's value. A person's name, protoc or OpenAPI Generator is none. */
const NAMED_AI =
  `(?:(?:anthropic )?(?:claude|devin|jules|junie)${TOOL_NOT_PERSON}|(?:github |microsoft )?copilot${_B}|(?:openai )?(?:chatgpt|codex)${_B}|(?:google )?gemini${_B}|cursor${_B}|aider${_B}|windsurf${_B}|opencode${_B}|qwen|deepseek|kiro${_B}|grok${_B}|crush:|cline${_B}|(?:openai |openai/)?gpt-?\\d|(?:an? )?(?:llm|ai)(?=[ \\t]*(?:$|[\\n\\r:,;(]|(?:tools?|assistants?|agents?)${_B})))`;
/** "Agent:model", the Linux kernel's form, with any agent name before a known model id. */
const AGENT_MODEL = '[\\p{L}\\p{N}_. -]{2,30}:(?:claude-(?:opus|sonnet|haiku|fable|\\d)|gpt-\\d|gemini-\\d|glm-\\d|grok-\\d|deepseek-[vr]\\d|kimi-k\\d|qwen\\d)';

/**
 * Disclosures that AI helped, without saying how much (EvidenceKind 'disclosure'): any other ticked
 * box that says AI was used (not "- [x] I did not use AI"), and "Assisted-by: Claude" /
 * "AI-assisted: yes" lines. A full declaration only when the text also says the AI wrote the code.
 */
const DISCLOSURES: readonly RegExp[] = [
  rx(
    `${atLineStartAfterSpace('[-*] \\[[xX]\\] ')}(?![^\\n]*(?:${B_}not${_B}|${B_}no${_B}|n't${_B}|${B_}without${_B}|${B_}none${_B}|${B_}polic(?:y|ies)${_B}|${B_}guidelines?${_B}|${B_}followed${_B}|${B_}i (?:have )?read${_B}|${B_}agree))[^\\n]*${B_}(?:AI|LLM|Copilot|Claude|ChatGPT|Cursor|Codex|Gemini)${_B}[^\\n]*(?:used|assist|generat|help|wrote|written)`,
  ),
  // Kernel form, "Assisted-by: Claude:claude-opus-5" (https://github.com/torvalds/linux/commit/c0df022cb0fa2bbee74bd9b90c66790bcd4e3050),
  // "Assisted-by: Gemini 4 Hydrogen" (https://github.com/torvalds/linux/commit/503f88cbe00f601ec344f2eb5b77c0c733de04e2),
  // "Assisted-by: Claude (Claude Code)" (https://github.com/Dan1SCO/monitor-calibrator/commit/c7acbabcbdc487bf5ad2d5a36a0650f2605314fc),
  // "Assisted-by: Crush:gpt-6.2-sol" (https://github.com/daltoniam/switchboard/commit/7187ec5d4302a92af998e44506c581c6273967e9)
  rx(`${atLineStartAfterSpace('assisted-by:')}[ \\t]*(?:${NAMED_AI}|${AGENT_MODEL})`),
  // Apache projects, "Generated-by: Claude Code (Claude Opus 5.5)": https://github.com/apache/spark/pull/59455,
  // "Generated-by: Kiro (AI assistant)": https://github.com/apache/comdev-metrics/pull/14. Not the unfilled
  // "Generated-by: [Tool Name]" (https://github.com/apache/airflow/pull/80005), protoc or OpenAPI Generator.
  rx(`${atLineStartAfterSpace('generated-by:')}[ \\t]*(?:${NAMED_AI}|${AGENT_MODEL})`),
  // QEMU (https://github.com/qemu/qemu/blob/master/docs/devel/llm-usage.rst), "AI-used-for: tests":
  //   https://github.com/qemu/qemu/commit/55375bafe16cf0dc8648bb558b9ec0f60bd8cf5a
  rx(`${atLineStartAfterSpace('ai-used-for:')}[ \\t]*(?:tests?|docs|research)${_B}`),
  rx(`${atLineStartAfterSpace('ai-assisted:')}${SP}*(?:yes|true)${_B}`),
];

/**
 * "Claude was used to write the patch", "written with Copilot": a line that names an AI and says it wrote
 * code, without a negation. The AI must be on that line: "Implement the new feature" plus
 * "Assisted-by: Claude" only says that Claude helped.
 */
const WROTE_CODE = rx(
  `^(?![^\\n]*(?:${B_}not${_B}|${B_}no${_B}|n't${_B}|${B_}without${_B}|${B_}never${_B}))(?=[^\\n]*${B_}(?:AI|LLMs?|GPT|ChatGPT|Claude|Codex|Copilot|Cursor|Gemini|Devin|Aider|Windsurf|OpenCode|Kiro|Grok|Qwen)${_B})[^\\n]*(?:${B_}(?:generated|written|authored|created) (?:by|with|using)${_B}|${B_}(?:write|wrote|writing|implement(?:ed|ing)?|draft(?:ed)?|generate)${_B}[^\\n]{0,30}?${B_}(?:the |this |a )?(?:patch|code|fix|implementation|change|changes|feature|tests?|PR)${_B})`,
  'imu',
);

/**
 * Tier B explicit declarations (PR descriptions / commit messages). Lookarounds instead of
 * `\b` where Markdown italics would break it (`_Authored by an AI agent_`).
 */
const DECLARATIONS: readonly RegExp[] = [
  // QEMU, "AI-used-for: code (one-line fix)", "AI-used-for: tests, code": the AI wrote code.
  //   https://github.com/qemu/qemu/commit/1141fa83eec796b1bd28a0018332a634cf251789
  rx(`${atLineStartAfterSpace('ai-used-for:')}[ \\t]*(?:(?:tests?|docs|research)(?:[ \\t]*\\([^)\\n]*\\))?[ \\t]*,[ \\t]*)*code${_B}`),
  rx(
    `${atLineStartAfterSpace('[-*] \\[[xX]\\] ')}(?:AI assistance was used|I used AI${_B}|I used (?:Claude|Copilot|Cursor|ChatGPT|Codex|Gemini|an? (?:LLM|AI)))`,
  ),
  rx(`(?<![A-Za-z])made with AI${_BI}`),
  rx(`(?<![A-Za-z])(?:authored|generated|written|created) by an? AI agent${_BI}`),
  rx(`${B_}AI[- ]assisted by ${W}+`),
  rx(`${B_}generated by an LLM${_B}`),
  rx(`${B_}written (?:with|using|by) (?:Claude(?: Code)?|Codex|Copilot|Cursor|Gemini|ChatGPT)${_B}`),
  rx(`${B_}authored with Claude Code${_B}`),
  rx(`${B_}generated using Claude${_B}`),
  rx(`\\*\\*Agent:\\*\\*${SP}*(?!none|n/?a|-)${W}`),
  rx(`${B_}Claude (?:Opus|Sonnet|Fable|Haiku) [\\p{Nd}.]+ (?:wrote|for writing|found the issue)`),
];

/** "Co-authored-by:" lines written into text (Python: `^\s*co-authored-by:(.*)$`, re.I|re.M). */
const CO_AUTHOR_LINE = rx(`${atLineStartAfterSpace('co-authored-by:')}([^\\n]*)`, 'giu');

/** AI review-bot summary blocks, up to their closing marker or the end of the text. */
const REVIEW_BLOCKS = rx(
  `<!--${SP}*(CURSOR_SUMMARY|GREPTILE_${W}+|ELLIPSIS_${W}+|This is an auto-generated comment[^>]*)${SP}*-->` +
    `[\\s\\S]*?(?:<!--${SP}*/${SP}*\\1${SP}*-->|<!--${SP}*end of auto-generated comment[^>]*-->|${EOS})`,
  'giu',
);
/** Lines written by AI review bots. */
const REVIEW_LINE = rx('bugbot|coderabbit|greptile|ellipsis\\.dev|cubic\\.dev|copilot reviewed');

/** Python str.splitlines() separators. */
// eslint-disable-next-line no-control-regex -- \x1c-\x1e are line breaks for Python splitlines()
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/u;

/* ------------------------------------------------------------------------------------------
 * Helpers
 * ---------------------------------------------------------------------------------------- */

/** One signal found in one place. `snippet` is safe to show (no human email or name). */
export interface Hit {
  tier: Tier;
  /** Tool display name, DECLARED_TOOL for tier B, agent name for tier C. */
  tool: string;
  kind: EvidenceKind;
  snippet: string;
  /** The AI model the signature names ("Claude Opus 4.5"); absent when none is named. */
  model?: string;
}

/** Python `<!--.*?-->` (re.S) removal, without regex backtracking on unclosed comments. */
function stripHtmlComments(text: string): string {
  let out = '';
  let pos = 0;
  for (;;) {
    const open = text.indexOf('<!--', pos);
    if (open < 0) break;
    const close = text.indexOf('-->', open + 4);
    if (close < 0) break; // no later opener can have a closer either
    out += text.slice(pos, open);
    pos = close + 3;
  }
  return out + text.slice(pos);
}

/** Python str.splitlines(): no trailing empty element after a final line break. */
function splitLines(text: string): string[] {
  const lines = text.split(LINE_BREAK);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Prepare a PR description: drop review-bot blocks, HTML comments (template hints) and
 * review-bot lines. Port of clean_body().
 */
export function cleanBody(text: string | null | undefined): string {
  let t = (text ?? '').replace(REVIEW_BLOCKS, '');
  t = stripHtmlComments(t);
  return splitLines(t)
    .filter((l) => !REVIEW_LINE.test(l))
    .join('\n');
}

/** "Name <email>" as git shows it; the string the identity table is matched against. */
export function actorString(a: GitActor | null | undefined): string {
  if (!a) return '';
  return `${a.name ?? ''} <${a.email ?? ''}>`;
}

/** A PR author as a bot identity string ("claude[bot]"), or null for anything but a Bot. */
export function botIdentity(a: Actor | null | undefined): string | null {
  if (!a || a.__typename !== 'Bot' || a.login === '') return null;
  return `${a.login}[bot]`;
}

const EMAIL = /[^\s<>()[\]"'`,;:@]+@[^\s<>()[\]"'`,;:@]+\.[^\s<>()[\]"'`,;:@]+/gu;

function isAiAddress(s: string): boolean {
  return AI_IDENTITIES.some(([, r]) => r.test(s)) || UNVERIFIED_AGENTS.some(([, r]) => r.test(s));
}

/** Replace email-like text with "[email]". With keepAi, AI/agent no-reply addresses stay. */
export function redactEmails(text: string, keepAi = false): string {
  return text.replace(EMAIL, (m) => (keepAi && isAiAddress(`<${m}>`) ? m : '[email]'));
}

/** Cut to `max` code points (never splits a surrogate pair). */
export function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}

/** Snippet for a text hit: the match, continued to the end of its line, short and redacted. */
function textSnippet(text: string, m: RegExpExecArray): string {
  const end = text.indexOf('\n', m.index);
  const line = text.slice(m.index, end < 0 ? text.length : end).trim();
  const before = m.index > 0 && text[m.index - 1] !== '\n' ? '…' : '';
  return before + clip(redactEmails(line, true), 100);
}

/** `{ model }` when one is named, else nothing (so a hit without a model has no `model` key). */
const named = (model: string | undefined): Pick<Hit, 'model'> => (model === undefined ? {} : { model });

/** A label line that names the model, on its own ("Model: claude-opus-4-5"), near a footer. */
const MODEL_LINE = rx(`^[ \\t>*_-]*(?:ai[ -])?model(?:[ -]used)?[*_]*:[*_]*[ \\t]*([^\\n]*)`);

/**
 * The model a text signature names: after the match on its own line, or on a "Model: …" line up to 3
 * lines below. A line can also mention a model for another reason ("written with Claude to support
 * GPT-5"), so a match that names Claude, Gemini or Codex/ChatGPT only takes a model of that family.
 */
function modelNear(text: string, m: RegExpExecArray): string | undefined {
  const [line = '', ...below] = text.slice(m.index, m.index + 2000).split('\n', 4);
  const family = /claude/i.test(m[0]) ? 'Claude' : /gemini/i.test(m[0]) ? 'Gemini' : /codex|chatgpt/i.test(m[0]) ? 'GPT' : '';
  const own = modelIn(line);
  if (own?.startsWith(family)) return own;
  const label = below.map((l) => MODEL_LINE.exec(l)).find((x) => x !== null);
  const model = modelIn(label?.[1] ?? '');
  return model?.startsWith(family) ? model : undefined;
}

function identityHits(s: string, kind: EvidenceKind): Hit[] {
  const hits: Hit[] = [];
  if (s === '') return hits;
  for (const [tool, r] of AI_IDENTITIES) {
    const m = r.exec(s);
    if (m) hits.push({ tier: 'A', tool, kind, snippet: clip(m[0].trim(), 120), ...named(modelIn(s)) });
  }
  return hits;
}

function unverifiedIdentityHits(subjects: readonly string[]): Hit[] {
  const hits: Hit[] = [];
  for (const [tool, r] of UNVERIFIED_AGENTS) {
    for (const s of subjects) {
      const m = r.exec(s);
      if (m) {
        hits.push({ tier: 'C', tool, kind: 'unverified-agent', snippet: clip(m[0].trim(), 120) });
        break;
      }
    }
  }
  return hits;
}

/* ------------------------------------------------------------------------------------------
 * Detectors
 * ---------------------------------------------------------------------------------------- */

/** Tier A text signatures + tier B declarations + tier C mentions + AI co-author lines. */
export function detectText(text: string): Hit[] {
  const hits: Hit[] = [];
  if (text === '') return hits;
  for (const [tool, kind, r] of TEXT_SIGNATURES) {
    const m = r.exec(text);
    if (m) hits.push({ tier: 'A', tool, kind, snippet: textSnippet(text, m), ...(tool === 'Aider' ? {} : named(modelNear(text, m))) });
  }
  let declared = false;
  for (const r of DECLARATIONS) {
    const m = r.exec(text);
    if (m) {
      declared = true;
      hits.push({ tier: 'B', tool: DECLARED_TOOL, kind: 'declaration', snippet: textSnippet(text, m), ...named(modelNear(text, m)) });
    }
  }
  if (!declared) {
    const m = DISCLOSURES.map((r) => r.exec(text)).find((x) => x !== null);
    if (m) {
      // Checkbox lines and headings are template text ("### Was this PR authored using generative AI tooling?",
      // https://github.com/apache/spark/pull/59455), and a trailer only says AI helped: only the author's own
      // words can say the AI wrote the code.
      const own = text.replace(/^[ \t]*(?:#{1,6} |[-*] \[[ xX]\] |(?:assisted-by|generated-by|ai-used-for|ai-assisted):)[^\n]*$/gim, '');
      hits.push({ tier: 'B', tool: DECLARED_TOOL, kind: WROTE_CODE.test(own) ? 'declaration' : 'disclosure', snippet: textSnippet(text, m), ...named(modelNear(text, m)) });
    }
  }
  for (const [tool, r] of UNVERIFIED_AGENTS) {
    const m = r.exec(text);
    if (m) hits.push({ tier: 'C', tool, kind: 'unverified-agent', snippet: textSnippet(text, m) });
  }
  const coAuthors: Hit[] = [];
  for (const m of text.matchAll(CO_AUTHOR_LINE)) coAuthors.push(...identityHits(m[1] ?? '', 'co-author-trailer'));
  // Several co-author lines of one tool are one piece of evidence: lead with one that names its model.
  hits.push(...coAuthors.filter((h) => h.model !== undefined), ...coAuthors.filter((h) => h.model === undefined));
  return hits;
}

/** A commit: author and committer identities, tier C identities, then the message. */
export function detectCommit(c: Pick<CommitNode, 'author' | 'committer' | 'message'>): Hit[] {
  const author = actorString(c.author);
  const committer = actorString(c.committer);
  return [
    ...identityHits(author, 'commit-author'),
    ...identityHits(committer, 'commit-committer'),
    ...unverifiedIdentityHits([author, committer]),
    ...detectText(c.message),
  ];
}

/** A PR author account. Only Bot accounts can match (a human may own the login "claude"). */
export function detectPrAuthor(author: Actor | null | undefined): Hit[] {
  const id = botIdentity(author);
  if (id === null || !author) return [];
  // The whole "<login>[bot]" is shown: it is a bot account, never a person.
  const hits = identityHits(id, 'pr-author').map((h) => ({ ...h, snippet: id }));
  for (const [tool, r] of AI_BOT_LOGINS) {
    if (r.test(author.login) && !hits.some((h) => h.tool === tool)) {
      hits.push({ tier: 'A', tool, kind: 'pr-author', snippet: id });
    }
  }
  return [...hits, ...unverifiedIdentityHits([id])];
}

/** A PR description, after cleanBody(). */
export function detectPrDescription(body: string | null | undefined): Hit[] {
  return detectText(cleanBody(body));
}

/** Port of detect_pr_meta(): author account + description. */
export function detectPrMeta(pr: Pick<PullRequestNode, 'author' | 'body'>): Hit[] {
  return [...detectPrAuthor(pr.author), ...detectPrDescription(pr.body)];
}
