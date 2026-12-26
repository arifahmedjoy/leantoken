---
title: Effectiveness audit, 2026-12-27
description: What LeanToken 0.6.1 saves globally and per project, the gaps found, and what to build next.
---

# Effectiveness audit: LeanToken 0.6.1, 2026-12-27

One machine, Windows 11, Claude Code transcripts. "Tokens" for text means characters ÷ 3.8.
Model usage figures are exact. Cost is input-equivalent tokens (cache read ×0.1, cache write
×1.25, output ×5).

## Verdict

The tool works as built (tests pass, doctor 20/20, engine 2.9 ms average). Its savings are
very small next to total spend, because the parts it acts on are not where the tokens go.
The largest thing it could act on, the starting context, it currently reports as not measurable.

## Global (`lean audit --all`: 31 projects, 125 sessions, 19,571 API calls)

| Measure | Result |
|---|---|
| Cost | 887M |
| Shell output | ~5.40M tokens, ~80 saved by pruning (0.0%) |
| File reads | ~5.37M tokens |
| Read guard | 43 denies, 21 followed by a whole-file read |
| Mid-session cache rewrites | 7.9% of cost (0% to 37.8% by project) |
| Median first-call context | 45k to 253k by project; most projects above 150k |
| Cache reads from calls above 200k | over 90% in most large projects |

Three projects carry 51% of cost.

## This project (`lean audit`: 6 sessions, 629 API calls)

| Measure | Result |
|---|---|
| Context | median first call 186k, average 258k, max 367k, 20 compactions |
| Cost mix | cache read 61.3%, cache write 27.3%, output 11.4% |
| Shell output | 941 calls, ~305k tokens, 0 pruned; ~252k are compound commands |
| Reads | 599 reads, ~260k tokens; 24 whole-file reads over 8k characters (~91k) |
| Read guard | 5 denies, net +198k input-equivalent |
| Cache rewrites | 1.8% |

The five costliest single outputs include four multi-file or chained shell reads and one Read.

## What fills the starting context

`lean audit` says plugin and MCP listings are "not measurable here". They are: each transcript
records them as `attachment` entries. From the newest session that has them:

| Source | ~Tokens | Never used in newest 200 sessions |
|---|---:|---:|
| Deferred tool names (2,816 tools, 57 servers) | 36.7k | 31.3k (41 servers) |
| MCP server instructions (42 blocks) | 19.2k | 13.7k |
| Agent type listing (211 types) | 17.6k | 187 types (share not computed) |
| Skill listing | 8.7k | not computed |
| Surfaced tool definitions | 8.9k | not computed |

About 45k tokens of a ~193k median start (23%) come from servers no session called. Report 15
measured the starting context at 34.3% of spend, so the effect is roughly 8% of spend. That is
an estimate from two windows, not a measurement. It is still far above any other lever.

`lean trim` cannot see this. It reads `~/.claude.json` (6 servers) and enabled plugins, so
account connectors never appear, and a plugin counts as used when any one of its skills is,
even if its MCP server never is.

## Gaps

| # | Gap | Evidence | Severity |
|---|---|---|---|
| 1 | Starting context not attributed; `trim` misses connectors and unused agents | above; `src/core/trim.js` `detectUnused` | High |
| 2 | Subagent usage is left out of every total | `src/core/transcripts.js` skips `isSidechain` and reads only top-level `.jsonl`; 126 subagent files add 170M next to 1,123M in all main files | High |
| 3 | `lean stats` headline (17,435 saved, -93%) does not match transcripts | `.lean/stats.json`: 78 of 79 prunes have no output type, probably from an older version; `audit` finds 0 pruned here | High (breaks the measured-only rule) |
| 4 | Multi-file and chained reads bypass both pruner and read guard | ~252k of ~305k shell tokens here are compound | Medium |
| 5 | `doctor` does not warn when the directive is in both `./CLAUDE.md` and `~/.claude/CLAUDE.md` | both hold it on this machine; `doctor` reported all current; no duplicate check in `lifecycle.js` | Medium |
| 6 | Common commands are not routed | `timeout 60 npm test`, `git -C x status`, `git --no-pager diff`, `./vendor/bin/phpunit`, `php artisan test`, `npm run lint` all route to `generic` | Low (test/build noise was 0.27% of spend) |
| 7 | Manual `lean prune` samples JSON arrays (3 items kept) | `pruner.js` `pruneJson`; ROADMAP rejects lossy sampling | Low |
| 8 | `pruneGitDiff` comment says it compresses context lines; it only collapses lockfiles | `pruner.js` | Low |
| 9 | Hook call costs 200 ms, 143 ms of it Node start-up; LeanToken's share ~57 ms, ROADMAP says ~25 ms | one `npm run benchmark` run, so treat as noisy | Low |
| 10 | ROADMAP is stale | "NOW (after 0.4.0)", "needs 0.4.0 published", shipped 0.6.0 work listed as "Unreleased" | Low |

## Recommended work, in order

1. **Context attribution in `lean audit`.** Parse the attachment entries; report tokens per MCP
   server, agent listing and skill listing, and mark what was never used. No new dependency.
2. **Extend `lean trim` to use that data.** List unused connectors and agent sources with their
   token size and how to turn each off. Keep the current rule: nothing changes unasked.
3. **Count subagent usage** in `audit` and `audit --all`, as its own row.
4. **Fix `stats`.** Count only entries with a route, or reset legacy totals.
5. **Duplicate-directive warning in `doctor`.**
6. **`lean read <file...>`**: one call that returns outlines for several files, or named symbols
   (`lean read a.js:foo`). Name it in the directive so chained `cat` has a cheaper replacement.
   Measure it: a smaller alternative only helps if agents use it.
7. **Session hygiene report**: cost per task segment, and where a `/clear` or a fresh session
   after a long idle would have avoided re-reading or rewriting context. Report only.
8. **`lean audit --json` thresholds** (already in ROADMAP) so regressions show.
9. Small routing fixes from gap 6, then 7 and 8.

Not recommended: a hook daemon or more pruning rules (ceiling under 0.3% of spend, report 15),
pruning file content, or a context cap by default (it caused repeated autocompaction here).

## Follow-up, same day

Items 1–7 and 9 are implemented, and item 8 as `--fail-on`. Two further bugs came out of the work:
`lean trim` counted the tool and skill listings as use (so it reported every plugin as used), and it
never matched server names with a hyphen. With both fixed it reports 18 of 21 plugins unused on this
machine. The unused-server figure measured by the new code is ~45k estimated tokens across 41
servers, and unused agent types ~16k. No before/after saving has been measured yet.

## Limits

Single machine and user. The read guard sample is small (43 denies). "Never used" means no tool
call in the newest 200 sessions; a server can still be wanted. The starting-context table comes
from one session's records. Task success and quality with and without LeanToken were not measured.
