---
title: "Global Efficiency Audit and Improvement Prompt"
description: "Measured LeanToken audit results, identified loopholes, and the improvement prompt."
---

# LeanToken Global Efficiency Audit & Improvement Prompt

**Date:** 2026-12-04  
**Audited Repo:** `D:\lean-token` (v0.4.2)  
**Global Install:** `C:\Users\arifahmedjoy\AppData\Roaming\npm\node_modules\@arifahmedjoy\leantoken` (v0.4.0)

---

## 1. Measured Real-World Impact (`lean audit --sessions=20`)

Measured across the 4 tracked projects in `C:\Users\arifahmedjoy\AppData\Roaming\leantoken\projects.json`:

| Project | Sessions | API Calls | Cache-Read Tokens | Avg / Max Context | Share > 200k | Shell Tokens | Shell Pruned | Compound Commands Skipped |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `D:\lean-token` | 3 | 465 | 119,454,733 | 262k / 366k | 95.0% | ~146,973 | 2 (~296 tok, 0.2%) | 231 (~128,302 tok, 87.3%) |
| `D:\Avalon\aricon` | 17 | 750 | 181,170,181 | 251k / 372k | 88.9% | ~519,849 | 3 (~311 tok, 0.1%) | 391 (~473,610 tok, 91.1%) |
| `D:\Avalon\upwork_assistant` | ≤20 | 4,329 | 1,202,256,543 | 283k / 629k | 85.7% | ~1,205,225 | 0 (0.0%) | 1,968 (~1,106,071 tok, 91.8%) |
| `D:\Avalon\ahs-sendy` | 7 | 841 | 276,879,795 | 358k / 822k | 91.0% | ~107,758 | 0 (0.0%) | 145 (~101,111 tok, 93.8%) |

**Totals:**
- **Shell pruning:** ~607 tokens saved out of ~1,979,805 shell tokens (**0.03%**).
- **Compound commands skipped:** 2,735 commands = **~1,809,094 tokens (91.4% of all shell output)**.
- **Read Guard (measured in `aricon/.lean/stats.json`):** 7 guards saved `57,038 → 1,803` tokens (~55k tokens saved, far exceeding all shell pruning combined).
- **Largest cost driver:** Unbounded context growth (**1.78B cache-read tokens**), plus unpruned `Grep` and `mcp__*` tool outputs (e.g., in `upwork_assistant`, `Grep` = 14.16M weighted tokens and `mcp__*` > 12.4M weighted tokens; in `ahs-sendy`, `mcp__sendy__*` > 12.3M weighted tokens).

---

## 2. Loopholes & Areas for Improvement

### 2.1 Compound Command Rejection (`src/core/hooks.js`, `src/core/rules.js`)
- `CognitiveShaper.hookGroups()` (`src/core/rules.js:234-245`) registers 64 `if` filters (`Bash(npm *)`, `Bash(git status *)`, etc.). Claude Code fires `PostToolUse` even when a matching command is part of a chain (paying ~99ms Node.js startup per hook call).
- However, `normalizeCommand()` (`src/core/hooks.js:27-35`) returns `null` whenever `&&`, `||`, `;`, `|`, `\n`, `` ` ``, or `$(` appears after `SETUP_PREFIX`.
- Result: commands like `npm test | head -n 50`, `cd dir && rm -rf dist && npm run build`, or `git status && git diff` pay the ~100ms hook startup penalty and save **0 tokens**.

### 2.2 Read Guard Bypasses & Blind Spots (`src/core/hooks.js`, `src/core/symbol_indexer.js`)
- **Shell read bypass:** The costliest single `Bash` outputs in `lean-token` and `aricon` are chained `cat` / `sed` / `ls` calls, which bypass `PreToolUse` (`matcher: 'Read'`).
- **Threshold mismatch:** `hooks.js:147` sets `GUARD_MIN_BYTES = 20000` (~5.3k tokens), while `audit.js:10` flags `LARGE_READ = 8000` (~2.1k tokens). Files between 8 KB and 20 KB are never guarded.
- **Large `limit` bypass:** `claudePreToolUse()` (`hooks.js:162`) skips any `Read` with `offset != null || limit != null`, so `offset: 1, limit: 2000` bypasses the guard.
- **Excluded formats:** `outlineForGuard()` (`symbol_indexer.js:143`) only allows code extractors and `.md`/`.mdx`/`.markdown`, excluding `.json` (despite `extractJsonSchema()` existing at `symbol_indexer.js:397-413`), `.yaml`/`.yml`, `.sql`, `.csv`, `.log`, and `.txt`.

### 2.3 Missing Coverage for `Grep`, `Glob`, `WebFetch`, and `mcp__*` (Headroom Parity Gap)
- Unlike Headroom (which compressed all tool responses and conversation history in the proxy path), LeanToken only hooks `Bash`, `PowerShell`, and `Read`.
- `Grep`, `Glob`, and `mcp__*` outputs are never pruned, even when returning tens of thousands of tokens of JSON or search matches.

### 2.4 Context Window Cap Not Enabled Globally
- `C:\Users\arifahmedjoy\.claude\settings.json` has `"autoCompactWindow": 400000` and no `CLAUDE_CODE_AUTO_COMPACT_WINDOW` env var.
- `lean audit` measures **23.7%–47.0%** upper-bound cache-read token savings if capped at 200k.

### 2.5 Engine Latency Budget Breach (`src/core/pruner.js`, `test/benchmark.js`)
- `node test/benchmark.js` fails on Windows:
  - `Average: 11.869 ms` (exceeds `5.0 ms` budget)
  - `90th %ile: 27.467 ms`, `99th %ile: 98.159 ms`
- Cause: `CommandPruner.prune()` (`pruner.js:90`) calls `this.spool()` synchronously on every pruned call, executing `safeDir` (`lstatSync`), `mkdirSync`, `writeFileSync`, `readdirSync`, and `unlinkSync` (`pruner.js:36-50`). `Telemetry.recordPrune()` (`telemetry.js:39-53`) also performs synchronous read+write+rename on `stats.json` per call.
- End-to-end hook latency measured on this machine: bare `node -e 0` = `99 ms`, small `Read` hook = `109 ms`, large `Read` hook = `157 ms`.

### 2.6 Global Install Drift & PowerShell Profile Noise
- Local repo `package.json` is `v0.4.2`, while global npm is `v0.4.0` (and global directive is `v0.3.0`).
- `C:\Users\arifahmedjoy\Documents\PowerShell\Microsoft.PowerShell_profile.ps1` dot-sources `D:\lean-token\src\shell\hooks.ps1`, which:
  - Prints `⚡ LeanToken shell hooks active (zero-latency command pruning enabled)` on every PowerShell invocation (adding ~15 tokens of noise to every agent shell call).
  - Spawns Node.js (~100ms) for `git status/st/diff/log` and `pytest` even on tiny outputs or inside Claude Code where `PostToolUse` already runs.
  - `bin/lean.js:126-130` spawns the wrapped command with `shell: true`, which can mangle quoted arguments.

### 2.7 Symbol Indexer Line-Range Bug (`src/core/symbol_indexer.js`)
- `withLineRanges()` (`symbol_indexer.js:95-118`) assigns `L412-509` to a single-line arrow function (`const rel = f => ...` inside `init` in `src/core/rules.js`) because it only checks indentation until the next symbol at `<= indent`.

---

## 3. Prompt for Claude Code

```text
We audited LeanToken (`D:\lean-token`, currently v0.4.2 locally vs v0.4.0 installed globally) against real Claude Code session transcripts (`lean audit`) across 4 active projects. Shell pruning currently saves only ~0.03% of shell tokens (~607 of ~1.98M tokens) because 91.4% of shell output (~1.81M tokens) is skipped as compound commands, while MCP/Grep outputs and unbounded context windows (250k–358k avg, up to 822k) account for >1.7B cache-read tokens. Additionally, `node test/benchmark.js` fails its 5ms budget (11.87ms avg on Windows) due to synchronous disk spooling.

Implement the following prioritized improvements in `D:\lean-token` with tests, keeping LeanToken's zero-dependency, fail-open, prompt-cache-friendly design:

1. **Fix Compound Command Pruning (`src/core/hooks.js`, `src/core/pruner.js`)**
   - Update `normalizeCommand()` in `src/core/hooks.js`:
     - Strip harmless trailing output filters like `| head ...`, `| tail ...`, `| Select-Object ...`, or `2>&1` while preserving route detection for the primary command.
     - For `&&` / `;` chains where leading commands are silent setup/cleanup (e.g., `rm -rf ...`, `mkdir ...`, `cd ...`, `export ...`, `$env:...`, `git add ...`), extract the final prunable command instead of returning `null`.
     - If a compound command ends with a prunable command (e.g. `test`, `build`, `git diff`, `git status`), prune using the final command's route rather than dropping the entire output.

2. **Close Read Guard Bypasses & Expand Formats (`src/core/hooks.js`, `src/core/symbol_indexer.js`)**
   - Lower `GUARD_MIN_BYTES` from `20000` to `10000` (~2.6k tokens, aligned closer to `audit.js`'s `8000` char `LARGE_READ`).
   - Guard `Read` calls that specify `offset: 0/1` with a large `limit` (e.g., `limit >= 300`) instead of skipping all ranged reads blindly.
   - Enable `outlineForGuard()` in `src/core/symbol_indexer.js` for `.json` (via `extractJsonSchema`), `.yaml`/`.yml` (top-level keys + line ranges), and `.sql`/`.log`/`.txt` (structural/head+tail preview with line counts).
   - Fix `withLineRanges()` in `src/core/symbol_indexer.js` so single-line arrow functions/assignments (e.g., `const rel = f => ...` without a multi-line `{ ... }` block) report `L412-412` instead of spanning to the next outer method.

3. **Prune `Grep`, `Glob`, and `mcp__*` Outputs (`src/core/rules.js`, `src/core/hooks.js`, `src/core/pruner.js`)**
   - Add `PostToolUse` hook matchers for `Grep`, `Glob`, and `mcp__*` (with a `MIN_RAW_CHARS` threshold, e.g., `>= 1500` chars).
   - Add dedicated pruners:
     - `Grep`/`Glob`: collapse >30 matches per directory/file or >80 total lines with counts + spool to `.lean/logs/`.
     - `mcp__*` JSON/text responses: apply `pruneJson` (array sampling, empty/null field stripping, long string truncation) and `pruneGeneric` when output exceeds threshold, spooling raw output to `.lean/logs/`.

4. **Fix Engine Latency Budget Breach (`src/core/pruner.js`, `src/core/telemetry.js`, `test/benchmark.js`)**
   - `node test/benchmark.js` currently fails at `11.869ms` avg (budget `5.0ms`) because `CommandPruner.prune()` synchronously writes + `readdirSync`s + `unlinkSync`s `.lean/logs/` on every call.
   - Only prune/spool when `rawOutput.length >= MIN_RAW_CHARS` (or defer/batch `readdirSync` cleanup so it doesn't run on every single `prune()` call).
   - Verify `npm test` and `npm run benchmark` both pass under the 5.0ms budget.

5. **Fix PowerShell Shell Hook Noise & Global Sync (`src/shell/hooks.ps1`, `src/shell/hooks.sh`)**
   - Remove or gate the noisy `Write-Host "⚡ LeanToken shell hooks active..."` banner behind an interactive TTY check (`[Environment]::UserInteractive -and -not $env:CLAUDECODE`) so agent/non-interactive shells don't waste tokens on every invocation.
   - In `hooks.ps1`, avoid spawning `node` when inside Claude Code (`$env:CLAUDECODE`) since `PostToolUse` already handles pruning.

6. **Update Global Installation & Context Cap**
   - After tests and benchmarks pass, sync the global CLI (`npm i -g .` or `npm link` from `D:\lean-token`) and run `lean init --global --context-cap=200000` (and `lean doctor` to verify).
```
