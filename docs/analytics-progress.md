# Web Analytics progress

Checkpoint for docs/plan/web-analytics-prompt.md (in the parent folder). Resume from the first step not marked done.

- [x] Step 1 — `script-src` in `_headers` and `src/worker/headers.ts` now allows the Cloudflare beacon; `connect-src` stays `'self'`; API/badge policy unchanged; `_routes.json` checked (only /api and /badge go to Functions).
- [x] Step 2 — Privacy page says visits are counted with Cloudflare Web Analytics (linked); its tests, design.md and CLAUDE.md wording match. README, idea.md and plan.md made no such promises.
- [x] Step 3 — test/worker/index.test.ts: exact `script-src` and `connect-src` for pages (both files), API/badge policy unchanged.
- [x] Step 4 — OWNER-SETUP "Visitor analytics" section; CLAUDE.md rule. Open question for the owner: the tag Cloudflare Pages injects (checked on other pages.dev sites) has only a token, and beacon.min.js then posts to `https://cloudflareinsights.com/cdn-cgi/rum`, not our own `/cdn-cgi/rum`, so `connect-src 'self'` is expected to block the counts. Left at `'self'` as the prompt says, until the owner decides.
- [x] Step 5 — typecheck, lint, all 817 tests and build pass (outside-link test now allows the Cloudflare Web Analytics page; report-tabs tests failed on some full runs, so web tests now wait up to 5 s for the report); `dist/_headers` has the new `script-src`.
