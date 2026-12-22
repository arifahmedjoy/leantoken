---
title: Post-update efficiency audit and benchmark
description: Measured audit of LeanToken 0.4.2 sessions and latency benchmark.
---

# LeanToken Efficiency Audit, Benchmark & Platform Roadmap

**Audit Date:** 2026-12-07  
**Audit Window:** Since last update commit `b25d3b1` (`2026-12-05 02:14:17 +06:00` / `2026-12-04T20:14:17Z`) through `2026-12-07 05:20 +06:00`  
**Audited Repo:** the LeanToken repository (`v0.4.2`)  
**Global Install:** the global npm install (`v0.4.2`, synced)  
**Environment:** Windows 11, Node.js `v24.21.0`, `lean doctor --json` (`17 ok`, `1 warn`, `0 bad`), Claude Code `remoteControlAtStartup: true` (verified hook-compatible; no proxy/relay conflict)

---

## 1. Executive Summary & Platform Vision

LeanToken is designed as an **AI-brand- and model-independent token & cost-optimization platform**—deterministic, prompt-cache-safe, zero-dependency, and extensible across any coding agent (`Claude Code`, `Gemini CLI / Antigravity`, `Cursor`, `Windsurf`, `Codex`, `OpenCode`, `Copilot`, `Cline`, `Junie`).

Following the `v0.4.2` updates (`80dcccb`, `6d6a536`, `b25d3b1`), LeanToken's core engine latency and lossless JSON compaction are healthy (`3.937 ms` avg engine time, 100% test pass rate), and global/local version drift has been eliminated.

However, auditing **all 13 Claude Code session transcripts active since `b25d3b1`** (6 main sessions + 7 subagents, **1,925 API calls**, **508.5M cache-read tokens**) reveals that **real-world token savings in active coding sessions are still near zero** due to four concrete bypasses, coverage gaps, and static thresholds:

1. **Shell pruning saved 0 tokens across 862 `Bash`/`PowerShell` calls (790,897 raw tokens):**
   - **87.5%** (`691,963` tokens across `578` calls) were skipped as compound commands.
   - **81.4%** of all Bash tokens (`643,974` tokens across `565` calls) were `cat`/`sed`/`head`/`tail` file reads executed in Bash, completely bypassing `Read Guard`.
   - Wrapper prefixes like `timeout 400 npx vitest run ...` routed test commands to `generic` instead of `test`.
2. **Read Guard was bypassed 100% of the time (9/9 denies):**
   - Every time `claudePreToolUse` denied a whole-file `Read`, the agent immediately re-requested the entire file using `offset: 1, limit: <lineCount>` (e.g., `196`–`278` lines), slipping under `GUARD_MIN_LIMIT = 300` (`src/core/hooks.js:180`).
3. **High startup baseline & unbounded per-turn bloat drive cache-read cost (97.2% > 200k):**
   - Average context grew to **274,723 tokens** (max **405,004**), starting from a **173.5k–237.1k** baseline on main sessions (`134,598` median overall including subagents). Because main sessions already start near ~190k, a tight 200k compaction cap leaves only ~10k–25k of working headroom and triggers premature context loss after 3–4 turns; the sustainable fix is cutting **startup overhead** and **per-turn tool bloat** while keeping the `400k` / `auto` compaction window.
4. **Non-JSON MCP & `Grep` outputs remain unpruned, and hook cold-start is `345 ms`:**
   - `compact.js` only compacts JSON arrays of objects (`[{...}]`), leaving **10,152 tokens** of Markdown/text MCP responses (`context7`, `claude-in-chrome`) and **10,738 tokens** of large `Grep` outputs untouched.
   - End-to-end hook latency is `432 ms` median (`345 ms` Node.js start-up + `~87 ms` LeanToken).

---

## 2. Measured Post-Update Session Data (`>= 2026-12-04T20:14:17Z`)

### 2.1 Overall Token & Context Footprint

Measured across 13 active `.jsonl` files (6 main sessions + 7 subagents in three projects):

| Metric | Measured Value |
|---|---:|
| Active transcript files | 13 (6 main, 7 subagent) |
| Total API calls | 1,925 |
| Compactions (`compact_boundary`) | 14 |
| Cache-read tokens | 508,525,987 |
| Cache-write tokens | 20,311,639 |
| Output tokens | 2,732,399 |
| Uncached input tokens | 4,020 |
| Average context per API call | 274,723 tokens |
| Max context observed | 405,004 tokens |
| Median first-call context | 134,598 tokens (main: 173.5k–237.1k; subagent: 129.1k–134.6k) |
| Share of cache reads > 150k / > 200k / > 400k | 100.0% / 97.2% / 0.5% |
| Upper-bound cache-read savings at 150k / 200k cap | 47.6% (~242.1M) / 29.2% (~148.5M) |

### 2.2 Tool Output Breakdown (Post-Update Window)

| Tool | Calls | Raw Tokens | Max Single Call | LeanToken Action |
|---|---:|---:|---:|---|
| `Read` (all) | 87 | 1,252,047 | 147,213 | 9 denies (all 9 bypassed via `limit < 300`) |
| — `Read` (binary images) | 15 | 1,133,682 | 147,213 | Excluded (`NOT_TEXT`) |
| — `Read` (text files) | 72 | 118,370 | 10,025 | 32,961 tok from `limit` bypasses after deny |
| `Bash` / `PowerShell` | 862 | 790,897 | 7,762 | **0 tokens pruned** |
| `Grep` | 15 | 12,255 | 4,803 | Not hooked (`7` calls >= 1,500 chars = `10,738` tok) |
| `mcp__*` | 16 | 10,706 | 5,202 | **0 compacted** (`7` calls >= 1,500 chars = `10,152` tok, all non-JSON) |
| `Agent` | 7 | 1,974 | 282 | Not hooked |
| `Write` | 36 | 1,580 | 73 | Not applicable |
| `Monitor` | 10 | 805 | 81 | Not applicable |

### 2.3 Why `Bash` Saved 0 Tokens (862 Calls, 790,897 Tokens)

| Category | Calls | Raw Tokens | Share of Bash Tokens | Root Cause |
|---|---:|---:|---:|---|
| Compound commands (`&&`, `;`, `\|`, heredoc) | 578 | 691,963 | 87.5% | `normalizeCommand()` returns `null` (`src/core/hooks.js:33-41`) |
| Single `generic` commands | 46 | 89,538 | 11.3% | `AUTO_ROUTES` excludes `generic`; includes `timeout 400 npx vitest ...` |
| Small outputs (`< 400` chars) | 236 | 9,046 | 1.1% | Below `MIN_RAW_CHARS = 400` |
| `AUTO_ROUTES` matched | 2 | 350 | 0.04% | Saved `< 20` tokens (`MIN_SAVED_TOKENS = 20`) |

**By actual intent in `Bash`:**
- **File reading via `cat`/`sed`/`head`/`tail`:** `565` calls = **`643,974` tokens (81.4%)**
- **Search via `grep`/`rg`/`find`/`ls`:** `78` calls = **`59,364` tokens (7.5%)**
- **Test/build (`vitest`, `tsc`, `timeout 400 npx vitest`):** `154` calls = **`54,387` tokens (6.9%)**
- **Remote `ssh` heredocs:** `16` calls = **`17,319` tokens (2.2%)**
- **Git commands:** `35` calls = **`14,781` tokens (1.9%)**

### 2.4 Cumulative Project `.lean/stats.json` Snapshot

| Project | Total Prunes | Tokens Saved | Read Guards | Full → Outline Tokens | Last Updated |
|---|---:|---:|---:|---:|---|
| the LeanToken repository | 79 | 17,435 (-93%) | 2 | 9,895 → 704 | `2026-12-04T07:10Z` |
| project B | 1 | 69 (-57%) | 16 | 96,976 → 3,466 | `2026-12-06T18:37Z` |
| project C | 0 | 0 | 4 | 17,816 → 903 | `2026-12-04T19:38Z` |

### 2.5 Live 2-Minute Observation (project B, `2026-12-06T23:41:49Z → 23:44:07Z`)

A live 2-minute capture during active subagent work confirmed the exact mechanism behind the `0` Bash-prune rate:

- **Activity:** `1` parent session + `2` parallel subagents (`26` API calls, **`6,900,683` cache-read tokens**, context grew `253,229 → 277,624` tokens).
- **LeanToken delta:** `0` prunes, `0` Read Guards (`stats.json`, `read-guard`, and `.lean/logs` unchanged).
- **Root behavior:** **12 of 12 `Bash` calls (~4,792 tokens)** were `;`-batched `sed -n` + `cat` + `grep` one-liners (e.g., `sed -n 1,80p ...; grep -n ...`, `sed -n ...; grep -rn ... | head -8; cat ...`) used by subagents to minimize tool-call round trips. Because `hooks.js` drops `;` chains and `HOOK_PREFIXES` does not even fire on `sed`/`grep`/`cat` prefixes, 100% of these batched reads bypassed both `Read Guard` and `CommandPruner`.

---

## 3. Efficiency Benchmarks (Measured `2026-12-07`)

### 3.1 Engine & Hook Latency (`node test/benchmark.js`, 1,000 iterations)

| Metric | Measured | Budget / Note |
|---|---:|---|
| Test suite (`npm test`) | **100% pass** | All 8 test groups |
| Engine min latency | **1.445 ms** | — |
| Engine average latency | **3.937 ms** | **PASS** (budget `5.0 ms`; down from `11.869 ms`) |
| Engine median (p50) | **2.232 ms** | — |
| Engine p90 / p99 | **6.871 ms / 23.168 ms** | — |
| Hook end-to-end (median of 7) | **432 ms** | `345 ms` Node.js start-up + `~87 ms` LeanToken |
| Read Guard per `Read` (median of 7) | **112–157 ms** | Small `157 ms`, ranged `112 ms`, large whole `134 ms` |

### 3.2 Compression Ratios (`SymbolIndexer` & `compactJson`)

| Target | Raw Tokens | Compressed Tokens | Savings |
|---|---:|---:|---:|
| `src/core/pruner.js` (`outlineForGuard`) | 3,411 | 227 | **-93%** |
| `src/core/hooks.js` (`outlineForGuard`) | 3,867 | 296 | **-92%** |
| `src/core/rules.js` (`outlineForGuard`) | 7,187 | 422 | **-94%** |
| `src/core/audit.js` (`outlineForGuard`) | 3,800 | 155 | **-96%** |
| `src/core/symbol_indexer.js` (`outlineForGuard`) | 6,150 | 408 | **-93%** |
| 50-item MCP JSON array (`compactJson`) | 2,267 | 1,230 | **-46%** (lossless) |

---

## 4. Platform Architecture Assessment: Toward a Self-Optimizing Engine

To make LeanToken a truly **model-independent, blazing-fast, auto-learning, and auto-tuning** platform, its current state is assessed across five core pillars:

| Pillar | Current State (`v0.4.2`) | Bottleneck / Gap | Target Platform State |
|---|---|---|---|
| **1. Model & Host Independence** | Directives for 8 hosts; runtime hooks for Claude Code + Bash/PS (compatible with `remoteControlAtStartup: true`, no proxy conflict); transcript parser for Claude Code only | Non-Claude hosts (`Gemini`, `Cursor`, `Codex`, `OpenCode`) lack native hook/MCP-wrapper telemetry & audit ingestion | Unified adapter layer: universal `lean mcp-proxy` / CLI wrapper + multi-host transcript/telemetry ingestion |
| **2. Blazing-Fast Performance** | `3.94 ms` engine avg, but **`432 ms` end-to-end per hook call** (`345 ms` Node.js cold-start + `~87 ms` module load) | Spawning a fresh Node.js process on every `Read`/`Bash`/`MCP` call adds ~0.4s/call | Fast-path pre-checks (`NODE_COMPILE_CACHE`, zero-require exit on small inputs) + optional lightweight background local daemon/pipe (`<15 ms` e2e) |
| **3. Auto-Learning** | `learned.json` tracks raw-log reads (`>= 2` back-off); `read-guard` tracks `insisted >= 2`; `MEMORY.md` lists hot files | Learning is purely binary back-off; does not learn *what* commands/files waste tokens or *which* wrapper/chain patterns recur | Continuous pattern mining in `lean learn`: tracks per-route savings, recurring compound commands, MCP/Grep bloat, and image-read spikes |
| **4. Auto-Tuning** | Static global constants (`MIN_RAW_CHARS=400`, `GUARD_MIN_BYTES=10000`, `GUARD_MIN_LIMIT=300`, `outline=600` tok) | One-size-fits-all thresholds miss `<300`-line full reads and leave `timeout 400` / `cat` dumps untouched | Per-project `.lean/tuned.json` auto-adjusted by `lean learn` / `SessionStart` (dynamic `GUARD_MIN_LIMIT`, outline token budgets, route thresholds) |
| **5. Smart Coverage** | Prunes 5 simple Bash routes, whole-file `Read >= 10KB`, and JSON-array `mcp__*` | **0% saved** on `Bash` chains/wrappers, `limit < 300` reads, `Grep`/`Glob`, and text/Markdown MCP results | Full-surface interception: wrapper/tail command extraction, proportional Read Guard, `Grep`/`Glob` collapsing, `compactText` for MCP |

---

## 5. Prioritized Recommendations

### 5.1 Close All Measured Token Leaks (Immediate Impact)
1. **Proportional Read Guard (`src/core/hooks.js`):**
   - Replace the static `GUARD_MIN_LIMIT = 300` check with a **proportional line-coverage check**: guard any `offset <= 1` read when `limit >= 150` **or** `limit >= Math.floor(lineCount * 0.7)` (for files `>= GUARD_MIN_BYTES`). This stops agents from bypassing Read Guard with `limit: 278` on a 278-line file.
   - Surface a smart `Bash` file-read nudge or large-dump spooler when `cat`/`sed` outputs exceed `4,000` chars (`generic` head+tail + `.lean/logs/` recovery).
2. **Wrapper-Aware, Tail-Extracting & Batch-Read Command Handling (`src/core/hooks.js`, `src/core/pruner.js`, `src/core/rules.js`):**
   - Strip non-printing execution wrappers (`timeout <N>`, `env`, `nice -n <N>`, `time`, `CI=<val>`, `NODE_ENV=<val>`) before routing, so `timeout 400 npx vitest run ...` routes to `test`.
   - Extract and prune the trailing command in `&&`/`;` chains when that final command matches an `AUTO_ROUTES` route (`test`, `build`, `git-status`, `git-diff`, `listing`).
   - For `;`/`&&`-batched `sed`/`cat`/`grep` read-only `Bash` calls (verified in live monitoring as `12/12` calls), add a high-threshold (`>= 3,500` chars) `generic`/search compactor + `.lean/logs/` spooler, and reinforce in `CognitiveShaper` (`buildRules()`) to prefer `lean symbols` + `Read` over batched `Bash` `cat`/`sed`.
3. **`Grep` / `Glob` & Non-JSON MCP Compaction (`src/core/rules.js`, `src/core/hooks.js`, `src/core/compact.js`):**
   - Register `PostToolUse` hooks for `Grep` and `Glob` (`>= 1,500` chars): group by file, cap per-file match lines (e.g., 15/file, 80 total) with counts, and spool full results to `.lean/logs/`.
   - Add `compactText(text)` in `src/core/compact.js` for Markdown/plain-text `mcp__*` results (`>= 2,000` chars): deduplicate repeated boilerplate/blank lines, and for `>= 4,000` chars, preserve headings + lead lines with `[LeanToken: -X% tokens]` + `.lean/logs/` spooling.

### 5.2 Blazing-Fast Hook Execution (Sub-20ms Target)
4. **Eliminate the `345 ms` Node.js Cold-Start Tax (`bin/lean.js`, `src/core/hooks.js`):**
   - Enable `NODE_COMPILE_CACHE` / V8 code cache and keep `bin/lean.js hook claude` ultra-lean (parse stdin JSON and exit immediately on `< MIN_RAW_CHARS` before requiring any `src/core/*` modules).
   - Add an optional lightweight **local IPC daemon** (`lean daemon` over Windows named pipe / Unix domain socket with idle auto-exit) so repeated hook calls in an active session execute in **`< 15 ms`** end-to-end instead of `432 ms`.

### 5.3 Auto-Learning & Auto-Tuning Engine (`src/core/learner.js`, `src/core/audit.js`)
5. **Closed-Loop Auto-Tuning (`.lean/tuned.json`):**
   - Upgrade `lean learn` (which already runs asynchronously at `SessionStart`) from passive `MEMORY.md` generation to **active auto-tuning**:
     - Dynamically tune `guardMinBytes` and `guardOutlineTokens` per project based on `insisted` retry rates (if a project's files are rarely edited whole, tighten `guardMinBytes` to `8000`; if `insisted` rate > 50% on a file type, raise its outline budget or auto-skip).
     - Track per-route compression yield (`savedTokens / rawTokens`) and auto-promote high-yield `generic` patterns or suppress zero-yield commands.
     - Separate binary image reads (`1,133,682` tok in this audit) from text reads in `lean audit` and `statusline` so users clearly see multimodal vs. text context drivers.
6. **Startup Hygiene & Safe Context Window (`~/.claude/settings.json`):**
   - Keep `autoCompactWindow` at `400000` (or `auto`)—a global `200k` cap is too tight when main sessions start at `173.5k–237.1k` tokens, causing premature compaction and lost context after 3–4 iterations.
   - Instead, attack the **starting context baseline**: audit the 28 enabled plugins and unused MCP servers in `settings.json` to reclaim ~80k–120k of pre-turn-1 overhead, and add a startup-context diagnostic to `lean doctor` / `lean audit` that flags high first-call context (`> 100k` tokens).

---

## 6. Prompt for Claude Code

```text
We audited LeanToken (the LeanToken repository, v0.4.2) against all 13 Claude Code session transcripts active since the last update (`b25d3b1`, 2026-12-05 02:14 +06:00). Across 1,925 API calls (508.5M cache-read tokens), engine benchmarks pass (3.94 ms avg < 5.0 ms budget), but real-world efficiency has four measurable gaps plus a 345 ms Node.js cold-start tax per hook call:
- Shell pruning saved 0 tokens across 862 Bash calls (790,897 tokens): 87.5% were skipped as compound commands, and wrapper prefixes like `timeout 400 npx vitest run ...` routed test runs to `generic` instead of `test`.
- Read Guard fired 9 times and was bypassed 9/9 times (32,961 tokens) because `GUARD_MIN_LIMIT = 300` lets `offset: 1, limit: 196..278` read 100% of <300-line files.
- `Grep` (10,738 tokens >= 1,500 chars) is not hooked, and `compact.js` only compacts JSON object arrays, leaving 10,152 tokens of Markdown/text MCP responses (`context7`, `get_page_text`) untouched.
- Auto-learning (`learner.js`) only does binary back-off rather than auto-tuning thresholds per project, and high startup baselines (`173.5k–237.1k` on main sessions) + unpruned tool outputs push 97.2% of cache reads above 200k (where a hard 200k cap causes premature context loss after 3–4 iterations).

Implement the following upgrades in the LeanToken repository with unit tests, keeping LeanToken model/brand-independent, zero-dependency, fail-open, prompt-cache-safe, and under the 5.0 ms engine budget:

1. **Close the Read Guard `limit` Bypass (`src/core/hooks.js`)**
   - In `claudePreToolUse()`, when `offset <= 1` (or `offset == null`), guard the read if `limit >= 150` OR `limit >= Math.floor(res.lines * 0.7)` (for files `>= GUARD_MIN_BYTES`), instead of requiring `limit >= 300`.
   - Keep the existing 30-minute retry allowance (`guard.pending`) and 2-retry back-off (`guard.insisted`) intact.
   - Add tests in `test/hooks.test.js` verifying `Read(file, { offset: 1, limit: 250 })` on a 260-line (>= 10 KB) file is guarded once and allowed on retry.

2. **Strip Command Wrappers, Prune Compound Tail Commands & Handle Batched `sed`/`cat`/`grep` (`src/core/hooks.js`, `src/core/pruner.js`, `src/core/rules.js`)**
   - Update `normalizeCommand()` in `src/core/hooks.js` to strip harmless execution wrappers (`timeout <N>`, `env`, `nice -n <N>`, `time`, `CI=<val>`, `NODE_ENV=<val>`) before routing, so `timeout 400 npx vitest run ...` routes to `test`.
   - When a command has `&&` or `;` and the final segment is an `AUTO_ROUTES` command (`test`, `build`, `git-status`, `git-diff`, `listing`), extract and route that final command (still refusing `test` when `LINE_FILTER` like `| head` is present).
   - Live monitoring showed subagents batching `sed -n`/`cat`/`grep` with `;` (12/12 Bash calls, bypassing both `Read Guard` and `CommandPruner`). Add a `PostToolUse` fallback for large (`>= 3500` chars) read-only `sed`/`cat`/`grep` Bash outputs that collapses redundant lines / caps oversized dumps and spools raw output to `.lean/logs/` (with `HOOK_PREFIXES` coverage or `Bash` matcher).
   - Add tests in `test/hooks.test.js` and `test/pruner.test.js` for `timeout 400 npx vitest run ...`, `&&`-chained test/build commands, and oversized `;`-batched `sed`/`grep` outputs.

3. **Add `Grep`/`Glob` PostToolUse Pruning & Text/Markdown MCP Compaction (`src/core/rules.js`, `src/core/hooks.js`, `src/core/compact.js`, `src/core/pruner.js`)**
   - Register `PostToolUse` matchers for `Grep` and `Glob` in `CognitiveShaper.hookGroups()` (`src/core/rules.js`).
   - In `claudePostToolUse()`, handle `Grep` and `Glob` outputs `>= 1500` chars: collapse >15 match lines per file or >80 total lines into a file-grouped summary with counts, spooling the full output to `.lean/logs/`.
   - In `src/core/compact.js`, add a `compactText(text)` fallback in `compactResponse()` for non-JSON MCP responses `>= 2000` chars (e.g., `context7`, `get_page_text`): collapse redundant blank lines/whitespace, strip repeated boilerplate/nav lines, and if still `>= 4000` chars, preserve headings + lead lines with a `[LeanToken: -X% tokens]` note.
   - Add tests for `Grep` pruning and non-JSON MCP compaction.

4. **Auto-Tuning & Faster Hook Path (`src/core/learner.js`, `src/core/hooks.js`, `src/core/audit.js`, `bin/lean.js`)**
   - Extend `lean learn` to write `.lean/tuned.json` with per-project auto-tuned parameters (e.g. adjusted `guardMinBytes`, `guardOutlineTokens`, and per-route min-savings thresholds derived from `stats.json` and `read-guard` retry rates), and have `hooks.js` read `.lean/tuned.json` when present (falling back to defaults).
   - In `bin/lean.js` (`hook claude`), ensure ultra-fast early exit before loading heavy modules when payload size is below thresholds, and separate binary image reads from text reads in `src/core/audit.js` so `lean audit` reports both clearly.

5. **Verify & Sync Global CLI**
   - Run `npm test` and `node test/benchmark.js` and confirm 100% pass and `< 5.0 ms` average engine latency.
   - Sync the global CLI (`npm i -g .` from the LeanToken repository), keep the existing `400000`/`auto` compaction window (do NOT set `--context-cap=200000`), and verify with `lean doctor --json`.
```
