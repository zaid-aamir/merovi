/**
 * Signatures added in December 2026: app builders, more agents, disclosure trailers, Grok Build.
 * Every row is text a tool (or a project's rule) really writes, with the public page it was seen on.
 * Then the traps: people named after tools, "no AI used", a builder's template without its bot.
 */
import { describe, expect, it } from 'vitest';
import { detectConfigFiles } from '../../src/engine/config-files';
import { detectCommit, detectPrAuthor, detectPrDescription, detectText } from '../../src/engine/detectors';
import type { ScanData } from '../../src/engine/types';
import sampleJson from '../fixtures/sample-scan.json';

const sample: ScanData = sampleJson;
const dev = { name: 'Dev Person', email: 'dev@example.com', user: null };
const by = (name: string, email: string, message = 'Update the page') =>
  detectCommit({ author: { name, email, user: null }, committer: dev, message });
const short = (hits: ReturnType<typeof detectText>) => hits.map((h) => `${h.tier}:${h.tool}:${h.kind}`);

describe('commit authors: tier A', () => {
  it.each([
    // https://github.com/mindmed0123/doctor-prime-hub/commit/5aba3ec9f4e50622b157b5b7d4f28778c734d40f
    ['Lovable', 'gpt-engineer-app[bot]', '159125892+gpt-engineer-app[bot]@users.noreply.github.com'],
    // https://github.com/domfaber/domfaber.github.io/commit/d087c0fb51c8470a1b155d924e6fcfa073e2a5f9
    ['Lovable', 'lovable-dev[bot]', '159125892+lovable-dev[bot]@users.noreply.github.com'],
    // https://github.com/ramyarongali18/Riskscore/commit/e157323a1f612aca3b2321c89e049b489410b33a
    ['Bolt', 'bolt-new-by-stackblitz[bot]', '102146512+bolt-new-by-stackblitz[bot]@users.noreply.github.com'],
    // https://github.com/andre1361/v0-bateria365-site/commit/b13cb48813efbd98e85b4eb30c233d7d44bd528b
    ['v0', 'v0agent', 'it+v0agent@vercel.com'],
    // https://github.com/iBuild-ts/Football-Academy-Osaak-/commit/01a7ed4bf8e5dfe87b0ad605ad338cc8ada94ba0
    ['Windsurf', 'Cascade AI', 'cascade@windsurf.ai'],
  ])('%s: %s', (tool, name, email) => {
    expect(short(by(name, email))).toEqual([`A:${tool}:commit-author`]);
  });
});

describe('co-author trailers: tier A', () => {
  it.each([
    // https://github.com/tusharneje-07/archboard/commit/1e743bbc4556a095755be6018e67d76cc2c595e0
    ['Gemini', 'gemini-cli <218195315+gemini-cli@users.noreply.github.com>'],
    // https://github.com/youshinh/syki/commit/2a97388866b5089900b41e011b5688a7aa72f40c
    ['Gemini', 'Gemini CLI <gemini-cli@google.com>'],
    // https://github.com/QwenLM/qwen-code/commit/28f6276ce4312b345c0f5d807d15fb5f58190116
    ['Qwen Code', 'Qwen-Coder <qwen-coder@alibabacloud.com>'],
    // https://github.com/ravvdevv/Opencline/commit/5dea21ab89f7d5a719a532a07f7d13db37a68bd8 (both)
    ['Cline', 'Cline <noreply@cline.bot>'],
    ['Cline', 'cline-cloud[bot] <276134852+cline-cloud[bot]@users.noreply.github.com>'],
    // https://github.com/BrainerVirus/opencode-commandcode/commit/f6dc1621fff048de7f2b130d48940597e53b8a57
    ['OpenCode', 'OpenCode <noreply@opencode.ai>'],
    // https://github.com/loveholidays/git-slack-bot/commit/43abb6c19ae09e1c5a0a7b1189083b9225fa902c
    ['Codex', 'Codex (GPT-5) <noreply@openai.com>'],
    // https://github.com/LSUDOKO/GhostLot/commit/ffb9eb7f278a57eba2a990665c619ee30b1032db
    ['Kiro', 'Kiro <noreply@kiro.dev>'],
    // https://github.com/jaroslaw-bagnicki/Homelab/commit/76089efc2de0f02c74d279da8522a0117bb1c1ce
    ['Mistral Vibe', 'Mistral Vibe <vibe@mistral.ai>'],
    // https://github.com/Aider-AI/aider/blob/main/aider/repo.py
    ['Aider', 'aider (gpt-4o) <aider@aider.chat>'],
    // https://github.com/hypothetical-money-machine/hype-comms/commit/dd4b60558a1698d6d655bed0cbe8dc1ed37fbe64
    ['Grok Build', 'Grok 4.6 <noreply@x.ai>'],
    // https://github.com/jusanherndon/Solitare/commit/b75719a1891203615222771f221d6cc94e827d1d
    ['Grok Build', 'Grok Build <cursoragent@cursor.com>'],
    // The same address before the rename stays Cursor.
    ['Cursor', 'Cursor <cursoragent@cursor.com>'],
    // https://github.com/ai-brad/brad/commit/0ad99337f28b956b8d1f5596d3b0dca600c2740b
    ['Windsurf (applied suggestion)', 'windsurf-bot[bot] <189301087+windsurf-bot[bot]@users.noreply.github.com>'],
    // https://github.com/jawadrao5555-alt/taxnest/commit/1b5aa6fda2bfadec2704d3d4b044ae37184b456a
    ['Replit', 'Replit Agent <agent@replit.com>'],
  ])('%s: %s', (tool, who) => {
    expect(short(detectText(`Fix the menu\n\nCo-authored-by: ${who}`))).toEqual([`A:${tool}:co-author-trailer`]);
  });
});

describe('text a tool writes: tier A', () => {
  it.each([
    // https://github.com/shoyub/Portfolio/commit/fc309fd591d8814327c068ee38de6f0e55835354
    ['Lovable', 'builder-commit', '[skip lovable] Use tech stack vite_react_shadcn_ts_20250728_minor'],
    // https://github.com/octorohan/sleek-glass-haven/commit/dcffd6359634611a6b50f11bff3c40006c9aa658
    ['Lovable', 'builder-commit', 'Use tech stack vite_react_shadcn_ts\n\n[skip gpt_engineer]'],
    // https://github.com/mindmed0123/doctor-prime-hub/commit/5aba3ec9f4e50622b157b5b7d4f28778c734d40f
    ['Lovable', 'builder-commit', 'Add hero\n\nX-Lovable-Edit-ID: edt-0a1b2c3d-1111-2222-3333-444455556666'],
    // https://github.com/TheWebDoc/Bakir-Contracting/commit/079e1c95af981f2980b8cd95080e33f66f5a15ee
    ['Replit', 'generated-footer', 'Update the form\n\nReplit-Commit-Author: Agent'],
    // https://github.com/371-Minds/brandmind-creative-compass/commit/9dd679057ed1f4048276941ad6e5f0c394578e74
    ['Replit', 'generated-footer', 'Checkpoint\n\nReplit-Commit-Author: Assistant'],
    // https://github.com/owjnavard/estandard-calculate/pull/23
    ['v0', 'session-link', '[v0 Session](https://v0.app/chat/E3F7anIJQD6)'],
    // https://github.com/scshafe/fighter-physics/pull/31
    ['OpenCode', 'generated-footer', '\u{1F916} Generated with OpenCode (openai/gpt-6.3-astra)'],
    // https://github.com/akaGelo/murlyka/pull/16
    ['Qwen Code', 'generated-footer', 'Generated with Qwen Code'],
    // https://github.com/Flynntaggart26/helpie/commit/459f9db431fe3344777d3ca33088eba9f7e27de6
    ['Cline', 'generated-footer', '\u{1F916} Generated with [Cline](https://cline.bot)'],
    // https://github.com/agentarchdev/agentarch/pull/76
    ['Factory', 'generated-footer', '\u{1F916} Generated with [Droid](https://factory.ai)'],
    // https://github.com/hypothetical-money-machine/hype-comms/commit/dd4b60558a1698d6d655bed0cbe8dc1ed37fbe64
    ['Grok Build', 'generated-footer', '\u{1F916} Generated with Grok Build'],
    // https://github.com/jaroslaw-bagnicki/Homelab/commit/76089efc2de0f02c74d279da8522a0117bb1c1ce
    ['Mistral Vibe', 'generated-footer', 'Generated by Mistral Vibe.'],
    // https://github.com/daltoniam/switchboard/commit/7187ec5d4302a92af998e44506c581c6273967e9
    ['Crush', 'generated-footer', '\u{1F498} Generated with Crush'],
    // https://github.com/craftcms/docs/commit/f1f21e0f0f98e3a7774ca5c9fba1085658c8a4fa
    ['Amp', 'session-link', 'Amp-Thread-ID: https://ampcode.com/threads/T-e3d2b06c-fa2a-45ca-a1b6-689ee2a1489e'],
  ])('%s %s: %s', (tool, kind, text) => {
    expect(short(detectText(text))).toEqual([`A:${tool}:${kind}`]);
  });
});

describe('PR author bots: tier A', () => {
  it.each([
    // https://github.com/google-gemini/gemini-cli/pull/26235
    ['Gemini', 'gemini-cli'],
    // https://github.com/anomalyco/opencode/pull/77055
    ['OpenCode', 'opencode-agent'],
    // https://github.com/bonnieruneltd-lang/horizon-plugin/pull/25
    ['Cline', 'cline-cloud'],
    // Grok Build's cloud agents still open PRs as Cursor: https://github.com/gclayburg/newsgwcbroker/pull/53
    ['Cursor', 'cursor'],
  ])('%s: %s[bot]', (tool, login) => {
    expect(short(detectPrAuthor({ __typename: 'Bot', login }))).toEqual([`A:${tool}:pr-author`]);
    expect(detectPrAuthor({ __typename: 'User', login })).toEqual([]);
  });
});

describe('disclosure trailers: tier B', () => {
  it.each([
    // https://github.com/torvalds/linux/commit/c0df022cb0fa2bbee74bd9b90c66790bcd4e3050
    'Assisted-by: Claude:claude-opus-5',
    // https://github.com/torvalds/linux/commit/503f88cbe00f601ec344f2eb5b77c0c733de04e2
    'Assisted-by: Gemini 4 Hydrogen',
    // https://github.com/Dan1SCO/monitor-calibrator/commit/c7acbabcbdc487bf5ad2d5a36a0650f2605314fc
    'Assisted-by: Claude (Claude Code)',
    // https://github.com/daltoniam/switchboard/commit/7187ec5d4302a92af998e44506c581c6273967e9
    'Assisted-by: Crush:gpt-6.2-sol',
    // https://github.com/apache/spark/pull/59455
    'Generated-by: Claude Code (Claude Opus 5.5)',
    // https://github.com/apache/comdev-metrics/pull/14
    'Generated-by: Kiro (AI assistant)',
    // https://github.com/qemu/qemu/commit/55375bafe16cf0dc8648bb558b9ec0f60bd8cf5a
    'AI-used-for: tests',
    'AI-used-for: tests, docs',
  ])('a disclosure: %s', (line) => {
    // "Implement the new feature" is the person's own work: the trailer only says AI helped.
    expect(short(detectText(`Implement the new feature\n\n${line}\nSigned-off-by: Dev <dev@example.com>`))).toEqual([
      'B:declared:disclosure',
    ]);
  });

  it("a project template's question about AI does not turn a disclosure into a declaration", () => {
    // https://github.com/apache/spark/pull/59455
    const body = '### Was this patch authored or co-authored using generative AI tooling?\nGenerated-by: Claude Code (Claude Opus 5.5)';
    expect(short(detectPrDescription(body))).toEqual(['B:declared:disclosure']);
  });

  it.each([
    // https://github.com/qemu/qemu/commit/1141fa83eec796b1bd28a0018332a634cf251789
    'AI-used-for: code (one-line fix)',
    'AI-used-for: tests, code',
  ])('the AI wrote code, so a full declaration: %s', (line) => {
    expect(short(detectText(`hw/net: fix a leak\n\n${line}`))).toEqual(['B:declared:declaration']);
  });
});

describe('traps', () => {
  it.each([
    'Assisted-by: Claude Dupont <claude.dupont@example.com>',
    'Assisted-by: Claude <claude@example.com>',
    'Assisted-by: Devin Smith <devin@example.com>',
    'Assisted-by: Jules Martin',
    'Generated-by: Claude Dupont <claude.dupont@example.com>',
    'Co-authored-by: Kiro Tanaka <kiro@example.com>',
    'Co-authored-by: Cline Smith <cline@example.com>',
    // People at the companies, and the GitHub user "OpenCode" (a person's account since 2010).
    'Co-authored-by: Dom <dom@cline.bot>',
    'Co-authored-by: Sam <sam@kiro.dev>',
    'Co-authored-by: Kim <kim@windsurf.ai>',
    'Co-authored-by: Alex <alex@x.ai>',
    'Co-authored-by: Pat <pat@mistral.ai>',
    'Co-authored-by: Lee <lee@vercel.com>',
    'Co-authored-by: Ana <ana@replit.com>',
    'Co-authored-by: OpenCode <opencode@users.noreply.github.com>',
  ])('a person named after a tool, or working at one: %s', (line) => {
    expect(detectText(`Fix the menu\n\n${line}`)).toEqual([]);
  });

  it.each([
    'AI-used-for: none',
    'AI-used-for: no',
    'AI-used-for: n/a',
    'Assisted-by: none',
    'Assisted-by: no AI',
    'Generated-by: no AI was used',
    'AI-assisted: no',
  ])('"no AI used": %s', (line) => {
    expect(detectText(`Fix the menu\n\n${line}`)).toEqual([]);
  });

  it.each([
    // https://github.com/apache/airflow/pull/80005 (the unfilled template)
    'Generated-by: [Tool Name] following [the guidelines](https://github.com/apache/airflow/blob/main/contributing-docs/05_pull_requests.rst)',
    'Generated-by: protoc-gen-go v1.36',
    // https://github.com/AQLIFE/AqLife/commit/37b97306ba7f7ccc820cfb0e61868e791469e852
    'Document & API Update: Generated by OPENAPI Generator',
    'Generated with Droid Sans, for the F-Droid listing',
  ])('other generators and unfilled templates: %s', (body) => {
    expect(detectPrDescription(body)).toEqual([]);
  });

  it('a person publishing their Replit app is not AI', () => {
    // https://github.com/The-Local-Guys/test-tag-reporting-tool-replit/commit/d34cdd3775197c4c1121bcd1ad7c19fada71efab
    const message =
      'Published your App\n\nReplit-Commit-Author: Deployment\nReplit-Commit-Session-Id: 83d2edee-8cf9-4577-83a0-4d25b0c633c5\nReplit-Commit-Checkpoint-Type: full_checkpoint';
    expect(by('Replit Agent', 'agent@replit.com', message)).toEqual([]);
  });

  it('a builder template without the bot: no commit evidence, only a config file', () => {
    // https://github.com/richardsantox/Crud-Java-e-Mysql/commit/14c64d6a7ab0469d58b8f1c07d32209fb5108684: people write this too.
    expect(by('Dev Person', 'dev@example.com', 'Start repository')).toEqual([]);
    expect(by('Dev Person', 'dev@example.com', 'Use tech stack vite_react_shadcn_ts for the new site')).toEqual([]);
    const files = detectConfigFiles({
      ...sample,
      rootFiles: [
        { name: '.bolt', type: 'tree' },
        { name: '.lovable', type: 'tree' },
        { name: 'replit.md', type: 'blob' },
        { name: '.replit', type: 'blob' },
      ],
      githubDir: [],
    });
    expect(files.map((e) => [e.tool, e.kind, e.snippet, e.counts])).toEqual([
      ['Lovable', 'config-file', '.lovable/', { commit: null, pr: null }],
      ['Bolt', 'config-file', '.bolt/', { commit: null, pr: null }],
      ['Replit', 'config-file', 'replit.md', { commit: null, pr: null }],
    ]);
  });
});
