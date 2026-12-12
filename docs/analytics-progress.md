# Web Analytics progress

Checkpoint for docs/plan/web-analytics-prompt.md (in the parent folder). Resume from the first step not marked done.

- [x] Step 1 — `script-src` in `_headers` and `src/worker/headers.ts` now allows the Cloudflare beacon; `connect-src` stays `'self'`; API/badge policy unchanged; `_routes.json` checked (only /api and /badge go to Functions).
- [x] Step 2 — Privacy page says visits are counted with Cloudflare Web Analytics (linked); its tests, design.md and CLAUDE.md wording match. README, idea.md and plan.md made no such promises.
- [x] Step 3 — test/worker/index.test.ts: exact `script-src` and `connect-src` for pages (both files), API/badge policy unchanged.
- [ ] Step 4 — Owner docs and CLAUDE.md rule
- [ ] Step 5 — Final check
