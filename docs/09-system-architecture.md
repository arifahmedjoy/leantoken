---
title: "System Architecture"
description: "LeanToken modules, data flow, and implementation boundaries."
---

# LeanToken System Architecture Specification
**Author**: Backend Architect  
**Audience**: Engine Developers, System Integrators  
**Version**: 0.7.0

---

## 1. Architectural Blueprint

```
                      +---------------------------------------+
                      |           AI Coding Agent             |
                      |   (Claude Code / Cursor / OpenCode)   |
                      +---------------------------------------+
                                          |
                      +-------------------+-------------------+
                      |                                       |
           [1. Native Shell Interceptor]           [2. System Prompt Injection]
                      |                                       |
                      v                                       v
          +------------------------+             +--------------------------+
          |      lean-prune        |             |  Unified Cognitive Shaper|
          |  - Regex / Stream Rules|             |  - Ponytail Minimal Diff |
          |  - Fail-Open Safety    |             |  - Caveman Conciseness   |
          |  - Engine: ~2 ms avg   |             |  - Anti-Hallucination    |
          +------------------------+             +--------------------------+
             /                  \                             |
     [Pruned Output]      [Raw Stream]                        v
            |                    |                   +------------------+
            v                    v                   | Provider Context |
     Agent Sees This     .lean/logs/<t>-<cmd>.log    | (Frozen Prefixes)|
     (54-79% on noisy    (Local CCR Fallback)        +------------------+
      outputs, tests)
```

---

## 2. Core Subsystems

### Subsystem 1: Stream Command Pruner (`src/core/pruner.js`)
- **Latency Budget**: 5 ms average engine time (`npm run benchmark` fails above it). Through the Claude Code hook, each call also pays Node.js start-up (~130-200 ms measured) plus ~25 ms of module load and pruning. Claude Code starts the hook only for commands in `HOOK_PREFIXES` (`rules.js`), so `cat`/`grep`/`python script.py` cost nothing.
- **Claude Code hook** (`src/core/hooks.js`): a `PostToolUse` hook replaces the Bash/PowerShell output through `updatedToolOutput`. It accepts one command, optionally preceded by silent setup steps (`cd`, `export`, `$env:`, `mkdir`, `rm`, `git add`, venv `activate`) and followed by a `head`/`tail`/`Select-Object` line filter (not for test runs). It prunes only the test, build, git-status, git-diff and listing routes, and only outputs of 400+ characters that save 20+ tokens. It backs off per command after 2 raw-log reads (`.lean/learned.json`). Statistics go to `<payload cwd>/.lean/stats.json`.
- **MCP results** (`src/core/compact.js`): a `PostToolUse` hook on `mcp__.*` rewrites large JSON losslessly (arrays of objects as `{columns, rows}`) and returns the same shape it received (a string or content blocks). It leaves results with 16+ digit or exponent numbers alone, since `JSON.parse` could change them. Nothing is spooled, because nothing is removed.
- **Read guard** (`claudePreToolUse` in `src/core/hooks.js`): a `PreToolUse` hook on `Read`. A whole-file Read, or one from the top with `limit` ≥ 300 (never with `pages`), of a code, Markdown, JSON, YAML, SQL, log or text file of 10 KB–4 MB is denied once. The deny reason carries the file's outline from `SymbolIndexer.outlineForGuard` (line ranges, ≤600 tokens, fenced as file content). It is used only when the outline has line ranges and is at most 25% of the file. A second whole Read of the same file within 30 minutes is allowed, because Claude Code's Edit needs a full read. After 2 such retries the file is never guarded again in that project. State is one JSON file per project in LeanToken's config folder (`<config>/leantoken/read-guard/`), written atomically. If it cannot be written, the Read is allowed. Fail-open on every error.
- **Session start** (`claudeSessionStart`): a `SessionStart` hook. In projects with a real `.lean/` folder, when `.lean/MEMORY.md` is over an hour old and a newer transcript exists, it spawns `lean learn` detached (argument array, no shell). It prints nothing, so it adds no context.
  The hook is registered with `async: true`, so chat start-up does not wait for it.
- One hook command serves all three events; `bin/lean.js hook claude` dispatches on the payload's `hook_event_name`.
- **Engine Rules**:
  1. `git status`: Strips untracked noise, branch up-to-date verbosity, hints ("(use \"git add ...\")"). Keeps modified/staged lists with count summaries.
  2. `git diff`: Truncates large binary or lockfile diffs (`package-lock.json`, `pnpm-lock.yaml`, `cargo.lock`). Keeps diff stat summary.
  3. `test runners (pytest, npm test, vitest, cargo test)`: Strips passing test logs when tests fail; isolates the exact failure stack traces and failure assertions.
  4. `json dumps` (manual `lean prune` only): minified without loss; numbers `JSON.parse` cannot hold exactly leave the text as it is.
  5. `directory listings (ls, dir, tree)`: Folds node_modules, .git, dist, target, build into single count badges.

### Subsystem 2: Local CCR (Compress-Cache-Retrieve) Spooler
- Whenever output is pruned, the raw stream is saved to `.lean/logs/<time>-<command>.log`. The 20 newest logs are kept.
- `.lean/logs/.gitignore` (`*`) keeps raw output out of commits. A test run is summarized as passed only when it succeeded and shows a pass summary.
- The pruned output ends with a one-line notice:
  `[LeanToken: -Y% tokens | full output: .lean/logs/<time>-<command>.log]`
- If an agent needs the full output, it reads that file.

### Subsystem 3: Unified Cognitive Shaper (`src/core/rules.js`)
- Injects a single, harmonized prompt into `CLAUDE.md` or `.cursorrules`.
- Enforces:
  1. *Telegraphic Response Protocol*: Answers in concise, high-density statements without conversational preamble or pleasantries.
  2. *Surgical Code Modifications*: No speculative refactoring, no unsolicited dependencies, no mass-reformatting of unaffected lines.
  3. *Evidence-Based Grounding*: Quote exact lines from inspected files; never invent APIs.

- Host choice: `detectHosts` reports what each tool's repo files or home folder suggest; `effectiveHosts` removes the tools the user skipped. A home-folder-only signal is a guess, so a terminal `init` asks once per project (`pendingHosts`, `askHosts`) and `--skip=<hosts>` records the answer. The choices (`skip`, `reviewed`) live in `<config>/hosts/<project hash>.json`, never in the repository. `doctor` reads the same effective list.
- Duplicates and trimming: `detectOverlap` is a read-only check for the directive in both `./CLAUDE.md` and `~/.claude/CLAUDE.md` (Claude Code loads both); `dedupe` removes one copy only on the user's answer. `src/core/trim.js` lists what was never called in the newest 200 transcripts (`detectUnused`, read-only; calls and typed commands only, via `context.scanUsage`) and `disablePlugins` sets chosen plugins to disabled in `~/.claude/settings.json` after one backup.
- Opt-in Bash guard: `init --bash-guard=on` writes a flag in the config folder; `hookEvents` then registers a `Bash(cat *)` PreToolUse filter, and `claudePreToolUse` treats a lone `cat <file>` like a whole-file Read.

### Subsystem 4: Out-of-Band Session Learner (`src/core/learner.js`)
- Ingestion: Claude Code session files, `~/.claude/projects/<slug>/*.jsonl`, where the slug is the project path with non-alphanumerics replaced by `-`, matched case-insensitively. Parsing lives in `src/core/transcripts.js`. A single `.jsonl` path can also be given.
- Frequency: automatic at Claude Code session start (background, at most hourly, see the session-start hook) or manual `lean learn`; never inside an agent turn.
- Outputs: `.lean/MEMORY.md` with files read 3+ times (each with its section map or signatures) and repeatedly failing commands. Directive v0.3 points agents at it.
- Measured decisions: `learnGuard` runs `audit()`'s read-guard outcomes over the 30 newest sessions and `guardPolicy` writes the result to `.lean/learned.json` (`guard`); `claudePreToolUse` returns no outline while a pause (14 days, then measured again) is in force. "Commands that worked" are single-line test/build commands that succeeded 3+ times.
- Safety: only code and Markdown files inside the project get maps. Commands and error lines are passed through `redact()` (tokens, passwords, URL credentials, known key formats) and quoted as code.

### Subsystem 5: Zero-MCP Symbol Indexer (`src/core/symbol_indexer.js`)
- Eliminates 4,000+ token MCP tool schema overhead.
- Uses lightweight, dependency-free signature extraction for JavaScript/TypeScript, Python, PHP, Java, C#, Go, Rust, Ruby, Kotlin, Swift, and C/C++; unrecognized files use a generic line summary.
- Emits signatures: `export function foo(a: string, b: number): Promise<void>`.
- Markdown: heading tree with line range and token size per section (`L40-128 ## Architecture (~2.8k tok)`), so agents read a range instead of the file.
- Code: every symbol gets `L<start>-<end>`, from one shared pass (`withLineRanges`) that runs each language's extractor per line. A range ends before the next symbol at the same or shallower source indentation. Top-level symbols also show their size.
- `outlineForGuard(file, maxTokens)`: a single read, then truncated by dropping the deepest level first, then the tail (`… N more`). Linear in the number of symbols, so a hook can call it on untrusted files.

### Subsystem 5a: Multi-file reader (`src/core/reader.js`)
- `lean read` prints outlines (`SymbolIndexer.outlineForGuard`), named symbols or line ranges for several files in one call.

### Subsystem 5b: Public Doctor Report (`src/core/report.js`)
- `lean doctor --report` builds Markdown or JSON from `doctor()` results and the project's counters. `makeSanitizer` masks the project path, home, temp folder, host and user names (either path separator, any case), then e-mail addresses, other absolute paths and token-like strings. Transcripts, logs and file contents are never read.

### Writes to disk (security)
- `.lean/` writes (logs, stats, learned state, MEMORY.md) are refused when `.lean` or `.lean/logs` is a symlink or junction (`safeDir` in `telemetry.js`), so a cloned repository cannot redirect writes or log deletions. Claude settings files are written through a temp file and rename.
- The read guard only acts on files inside the project and returns an outline without file lines.
- MCP compaction is bounded (200,000 table cells per result, at most 4 cells per key present).
- Windows `lean prune` starts `.exe` targets without a shell; for `cmd.exe` targets, `%` is escaped and arguments with line breaks are refused.

### Subsystem 6: Session Audit (`src/core/audit.js`)
- `lean audit` reads the same session files as the learner. It reports model token usage, shell output pruned and not pruned (by reason, using the hook's own `normalizeCommand` and routes), file reads, identical re-reads, large whole-file reads and the most-read files.
- Context: per-API-call context size (input + cache write + cache read), the share of cache reads from calls above 150k/200k/400k, an upper bound for capping the context, and tool output weighted by re-reads. A tool result is re-read by every later API call until the next compaction. `transcripts.readSession` records `contexts`, `cacheReads`, `epochStarts` and each call's `apiIndex`/`epoch`.
- `--since=YYYY-MM-DD` filters sessions by modification time (`listTranscripts`), for one project and for `--all`.
- The context section also lists what loads into every session's starting context on this machine (`startingSources`: memory file sizes as estimated tokens, enabled plugin and user-level MCP server counts), and the read-guard section scores Bash `cat` denies as well as Read denies.
- `src/core/context.js` reads the `attachment` entries of a session file (deferred tool names, MCP instructions, agent and skill listings) and marks each server and agent type used or not from actual tool calls.
- Subagent files (`<session-id>/subagents/**/*.jsonl`) are summed separately; tasks start at each typed prompt. `checkThresholds` backs `--fail-on`.
- It is the source of every savings figure in the README and roadmap.

---

## 3. Performance & Resource Budgets

Targets are design goals. Measured values (Nov 2026, `npm run benchmark` / `lean audit`): engine avg ~2.4 ms, hook call ~25 ms on top of Node.js start-up, and hook pruning 0.3% of shell output on a docs-heavy project. Output-token reduction has not been measured yet. Read guard per Read: ~100–126 ms end to end, of which ~96 ms is Node.js start-up.

| Metric | LeanToken Target | Illustrative Proxy Baseline | Delta |
| :--- | :---: | :---: | :---: |
| **In-flight Latency Overhead** | **$< 3$ ms** | 1,100 – 2,900 ms | **-99.8%** |
| **P90 Latency Overhead** | **$< 5$ ms** | 5,100 – 8,400 ms | **-99.9%** |
| **Memory Footprint** | **$< 25$ MB** | 450 – 850 MB (Electron + ONNX) | **-96%** |
| **Prefix Cache Integrity** | **100% (No Mutate)**| 96% | **+4%** |
| **Output Token Reduction** | **35% – 50%** | -3.4% (slight increase in review) | **+40% savings** |
| **Setup Friction** | Single command (`lean init`)| Multi-GB installer + proxy config | **Zero-toggle** |
- Terminal colour lives in `src/core/style.js` and is applied only in `bin/lean.js`, to human-facing commands. Core modules return plain text. Colour is added only when stdout is a TTY, so hook and `prune` output that agents read never carries escape codes.
