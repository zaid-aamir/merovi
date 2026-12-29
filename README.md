# Merovi

**Checks whether a team's AI disclosure matches its history. Proof you can click, not a guess.**

Made for hackathon and competition judges and hobbyists who ask: was AI used to build this repo, and where?
Paste a public GitHub repo:

- **An AI signature or declaration is found** (one is enough): the report says "AI use confirmed", shows 99%, says how
  many commits and pull requests carry it, and links each one to GitHub.
- **None is found:** that means no evidence, never "a person wrote it". The report then shows an **AI likelihood** from
  patterns across hundreds of commits and pull requests: the chance the repo was built with heavy AI help, with the
  reasons that moved it.

Live at **https://merovi.pages.dev** (Cloudflare Pages, free plan).

Add a badge to your README (replace `owner/repo`):

```md
[![Merovi report](https://img.shields.io/endpoint?url=https%3A%2F%2Fmerovi.pages.dev%2Fbadge%2Fowner%2Frepo)](https://merovi.pages.dev/owner/repo)
```

It shows `merovi · AI used (confirmed)` when an AI signature or declaration was found, otherwise the likelihood, for
example `merovi · AI likelihood 42%`, and links to the full report.

Work in progress. Start with `CLAUDE.md`, `docs/idea.md` and `docs/plan.md`.

```sh
npm ci
npm test
npm run dev:demo   # local site with example repos, no token needed
```

Deploying and setup steps for the owner: `docs/OWNER-SETUP.md`.
