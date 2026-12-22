---
title: Measured efficiency audit, 2026-12-22
description: Where tokens went across 124 real Claude Code sessions, and what LeanToken can and cannot change.
---

# Measured efficiency audit: all projects, 2026-12-22

Everything here is measured from Claude Code's own session files on one machine
(`~/.claude/projects`, 25 projects, 124 sessions, 21,288 API calls, 2026-12-07 to
2026-12-22) unless a row says another window. Reproduce with `lean audit --all` and,
inside a project, `lean audit`. It supersedes the recommendations in
[doc 14](14-post-update-efficiency-audit-and-benchmark.md) where the two differ.

**Cost unit.** Input-equivalent tokens: cache read ×0.1, cache write ×1.25, output ×5,
uncached input ×1 (the ratios in [ROADMAP.md](../ROADMAP.md)). Total in the window:
**965M** = cache read 70.2%, cache write 20.9%, output 8.9%, uncached input 0.02%.

**Limits.** Subagent (sidechain) usage is not in `lean audit` totals. Token counts for
tool output use the pruner's ~3.8 chars/token estimate; model usage is exact. One
machine, one user.

## 1. Where the 965M goes

| Share of cost | What | How measured |
|---:|---|---|
| **34.3%** | Context present at the first API call, carried on every later call (instructions, tool listings; for resumed sessions also the earlier conversation). Median first call 182k tokens (p25 133k, p75 211k) | `min(cache read, first-call context) × 0.1` per call, plus one write |
| **11.6%** | All tool output, counted as written once and re-read by every later call until the next compaction | tokens × 1.25 + tokens × later calls × 0.1 |
| 9.6% | Mid-session cache rewrites (see 3) | calls where more than half the context was written again |
| rest | Conversation, thinking, output | remainder |

Tool output by tool: Bash 5.6%, Read 3.6%, MCP 1.2%, Grep 0.4%, everything else 0.8%.
**Everything a LeanToken hook can touch is at most 11.6% of spend.** Each lever below
is a fraction of that.

## 2. Shell output: the pruner cannot reach it

18,927 shell calls, 5.83M tokens. The pruner saved **80 tokens** (2 outputs).

| Output | Calls | Tokens | Share |
|---|---:|---:|---:|
| compound command (`&&`, `;`, pipes) | 16,994 | 5.32M | **91%** |
| of which: file read (`cat`, `sed -n`, `head`, `tail`) | 4,213 | 1.53M | 26% |
| of which: search/list (`grep`, `find`, `ls`, `wc`) | 3,669 | 1.26M | 22% |
| of which: other (scripts, `node`, `python`, `gh`, ...) | 3,851 | 1.16M | 20% |
| of which: ssh/curl/docker | 2,384 | 0.94M | 16% |
| of which: test/build/run | 2,157 | 0.29M | 4.9% |
| of which: git | 720 | 0.15M | 2.5% |
| single command, any kind | 1,933 | 0.51M | 9% |

Classified by the first command of the chain, with the hook's own `normalizeCommand` deciding
simple versus compound. The pruner's own count of what it skipped as compound (outputs of
400+ characters) is 5.13M, 88%.

By output size: 78.5% of shell tokens sit in outputs over 1.5k characters, 49.5% over 4k.
The big outputs are content the agent asked for. Test/build noise, the only thing the
pruner removes, is 4.9% of shell tokens = **about 0.27% of total spend** before any
saving. A `timeout N` prefix covers 43k tokens (0.7% of shell). So wrapper stripping,
tail-of-chain extraction and a hook daemon are not worth building: their ceiling is
under 0.3% of spend. Pruning `cat`/`grep` output stays out of scope (ROADMAP: content
that is cut gets re-read).

## 3. Cache rewrites: 9.6% of spend

248 calls in the middle of sessions wrote more than half the context again
(81M tokens). Extra cost versus reading it: 93M = **9.6%** of spend.

| Idle time before the call | Calls | Tokens written | Extra cost |
|---|---:|---:|---:|
| over 60 min | 171 | 54.5M | 6.5% |
| 5 to 60 min | 16 | 6.3M | 0.8% |
| under 5 min | 61 | 19.7M | 2.4% |

Resuming a session after the cache expired is the main cause. The 61 short-gap rewrites
are a separate, unexplained 2.4%: something changed the cached prefix (tool or
instruction listings, model switch). `lean audit` now reports this per project; the
largest of the six biggest projects by share are two projects (39.0% and 14.8%) (`lean audit --all --sessions=40`).

## 4. Read guard: close to zero either way

Since the guard shipped (2026-11-25 to 2026-12-22, all projects): **51 denies**. What the
agent read next: whole file 29 (57%), range covering 70%+ of the file 9, smaller range 10,
never again 3.

| Model | Cost | Saved | Net |
|---|---:|---:|---:|
| each deny = one extra API call + the outline | 1.03M | 0.21M | **−0.82M** |
| denies ride along with calls that happen anyway (outline only) | 0.07M | 0.21M | **+0.14M** |

Both are under 0.1% of spend. Doc 14's top recommendation, closing the `limit` bypass
(9 of 51), would turn those 9 into denies followed by a whole-file read, which costs
more. **Not implemented.** `lean audit` now shows these outcomes per project so a
change can be judged on its own data.

Whole-file Reads of 10k+ characters that were never denied: 216 calls, 1.20M tokens.
Of these, 82 (0.44M) were second reads of a file in the same session (allowed by design),
and several of the largest single reads are `scratchpad`/`tool-results` files outside
the project, which the guard skips on purpose (security rule: it quotes an outline only
for files inside the project).

## 5. MCP and Grep

MCP: 4,002 calls, 2.25M raw tokens, 1.2% of spend; JSON compaction saved 7,664 tokens
because most results are text. Compacting every MCP token away would save at most 1.2%.
Grep: 1,234 calls, 0.4% of spend.

## 6. Security

**Fixed: untrusted search path in `lean init` and `lean doctor` (CWE-427).**
`src/core/rules.js` ran `spawnSync('lean --version', { shell: true })` and
`src/core/lifecycle.js` ran `where lean`. On Windows `cmd.exe` tries the current
folder before PATH. With the default environment (`NoDefaultCurrentDirectoryInExePath`
unset) a `lean.cmd` committed to a repository ran when someone ran `lean init` in it.
Reproduced before the fix: the planted script wrote its marker file. Now `findOnPath()`
reads PATH, executes nothing and skips relative entries. Regression test:
`test/security.test.js` (fails on the old code, passes now). This machine sets
`NoDefaultCurrentDirectoryInExePath=1`, which hid the bug here.

**Fixed:** `ci.yml` had no `permissions:` block; it now has `contents: read`.

**Open, not changed:**
- Workflow actions are pinned by tag (`@v5`), not commit SHA. SHAs could not be
  verified offline.
- `release.yml` runs `npm install -g npm@latest` in a job holding `id-token: write`
  and `contents: write`. Pin the npm version.
- `bin/lean.js` runs `lean prune <command>` with `shell: true` by design (the user's own
  command); not a finding.
- Dependencies: none (`dependencies` is empty), so `npm audit` has nothing to check.

## 7. Verified

- `node test/runner.js`: 100% pass, including the new security, audit and `--all` tests.
- `node test/benchmark.js`: engine 2.07 to 2.65 ms average (budget 5.0 ms), hook call
  100 to 123 ms of which Node.js start-up 89 to 99 ms.
- `lean doctor --json` (global install, v0.4.2): 17 ok, 1 warn (`.windsurf/rules/leantoken.md`
  has no directive), 0 bad. The global install does not contain these changes until
  `npm i -g .` is run from this folder.

## 8. What the data says about the remaining headroom

Every LeanToken-side lever is under 1.2% of spend (MCP 1.2, test/build noise 0.27,
Grep 0.4, read guard ±0.1). The two large numbers, startup context (34.3%) and the
number of API calls each carrying a 250k-token context, are outside what a hook can
change. Cache rewrites (9.6%) are the only sizeable item `lean audit` newly makes
visible; the 61 short-gap ones (2.4%) are worth explaining with data from a session
where the cause can be captured.
