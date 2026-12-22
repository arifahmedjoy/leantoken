# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

The marketing site for the LeanToken CLI (leantoken.dev), kept on the `website` branch. The CLI itself, its docs and releases live on `main`. Open PRs against `website`, not `main`. Commits use Conventional Commits (`feat:`, `fix:`, `docs:`, ...).

## Commands

```sh
npm ci
npm run dev       # http://localhost:4321
npm run build     # astro build -> dist/ (client/ + server/)
npm run start     # node ./dist/server/entry.mjs (serves the build; PORT/HOST env vars)
```

There is no lint or test script. `npm run build` must pass and the page should be checked at ~375px and desktop widths before a PR. Node `>=22.23.4`.

## Architecture

- A single page: [src/pages/index.astro](src/pages/index.astro). There is no shared layout or component directory; head metadata, JSON-LD, nav, feature cards, FAQ and footer all live in this one file. Styling is plain class rules in [src/styles/global.css](src/styles/global.css) (Tailwind 4 via `@tailwindcss/vite`, but components use custom classes such as `feature-card`, `nav-links`, `footer-links`).
- [astro.config.mjs](astro.config.mjs) uses the `@astrojs/node` standalone adapter and restricts `security.allowedDomains` to `leantoken.dev` and `www.leantoken.dev`.
- The frontmatter of `index.astro` holds shared constants (`version`, the Context7 Ask key/URL). `version` feeds both the JSON-LD `softwareVersion` and the visible "v… · Open source" eyebrow. Bump it to match the latest CLI release on npm.
- Feature grid is 3 columns (`.feature-grid`); the "Local by design" card is `feature-card-wide` and spans all three, so a card count that is not a multiple of 3 leaves a gap before it.
- External links all use `target="_blank" rel="noopener noreferrer"` plus a `sr-only` "(opens in a new tab)" span. Docs links point at `docs.leantoken.dev`.
- Static files (`robots.txt`, `sitemap.xml`, `assets/og-image.*`) are in `public/`. Regenerate `og-image.png` (1200×630) from `og-image.svg` when the social card changes; update `sitemap.xml` if pages are added.

## Content rules (from README/CONTRIBUTING)

- Keep in sync when editing copy: `<title>`, meta description, Open Graph and Twitter tags, JSON-LD, and the visible version.
- Check product claims and commands against the CLI's `main` branch README and `docs/usage.md`. Do not add savings or speed numbers that are not measured.
- Keep the "0 CLI network calls" claim and the privacy copy clear that the Context7 widget (script in `<head>`) is separate from the local CLI.
- No new runtime dependencies without discussion.

<!-- leantoken:start -->
# LeanToken Unified Agent Directive (v0.3.0)
## 1. Minimal Diffs (YAGNI)
- Make only the edits the request needs: no unrequested dependencies, rewrites or abstractions.
- Keep existing conventions, names and formatting.

## 2. Dense Replies
- Concise, high-signal language; no preamble or recap.
- Answer as: (1) Root Cause, (2) Action Taken, (3) Verification.

## 3. Grounding
- Cite the exact files, lines and identifiers you read.
- Never assume a file or API exists; check the code or tests first.

## 4. Reads (the largest token cost)
- File over ~300 lines: run `lean symbols <file>` first (Markdown: headings with line ranges; code: signatures), then read only the range you need.
- Use the file maps in `.lean/MEMORY.md` when it exists. Do not re-read unchanged files already in context.
- Keep search output small: specific patterns, `grep -l`, `head`.

## 5. Shell Output
- A LeanToken hook already prunes noisy output (tests, builds, `git status`/`git diff`, listings); do not add `lean prune`.
- If pruned output is not enough, read the raw log named in its `[LeanToken: ...]` footer.
<!-- leantoken:end -->
