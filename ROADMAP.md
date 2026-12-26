# Product Roadmap: LeanToken

## North Star Metric
> **Total Turn Cost Ratio (TTCR)**: the net cost (dollars + developer latency at $100/hr) per completed coding task.
> **Target**: reduce TTCR by **40%** against an unoptimized agent, with added latency below what a person notices.

**Measured with `lean audit`** (from Claude Code's own session files), never estimated. First measurement (aricon, 8 sessions, Nov 2026):
- Hook pruning saved **0.3%** of shell output. Most shell output is file content (`cat`/`sed`/`grep` of docs), which is correctly never pruned.
- Whole-file reads of large docs cost **~39k tokens**, and one 50 KB spec was read 61 times. **Reads, not command noise, are the main lever.** Priorities below follow from this.
- A hook call costs Node.js start-up (~130–200 ms on the test machines) plus ~25 ms for LeanToken. Only commands the pruner can shrink start it.

Second measurement (all 323 Claude Code sessions on one machine, 19,639 API calls, Nov 2026):
- Cache reads are **~70%** of cost (at cache read 0.1×, cache write 1.25×, output 5× input price). Every call re-reads the whole context.
- Calls with context over 200k produced **90%** of cache-read tokens; the context above 200k was **40%** of them (an upper bound for a 200k cap).
- Tool output was **~14%** of cache reads once weighted by how many later calls re-read it. Shell **6.8%**, Read **4.6%**, MCP **1.1%**. Shell pruning alone can reach only a small part of the cost.

---

## DONE

| Release | Shipped |
| :--- | :--- |
| 0.7.0 | Starting-context breakdown by MCP server, agents and skills; `trim` lists unused connectors and agent types (and no longer reports unused plugins as used); subagent, per-task and idle-rewrite figures in `audit`; `audit --fail-on` limits; `lean read` (directive 0.4.0); duplicate-directive warning in `doctor`; `stats` leaves out untyped legacy prunes; lossless JSON in `lean prune`; more hook filters. See [reports/16](reports/16-effectiveness-audit-2026-12-27.md) |
| 0.6.0–0.6.1 | Detected tools are chosen by the user, not guessed: `lean init` asks once per project (terminal) and `--skip=<hosts>` remembers the answer; `doctor` honours it. `lean trim` lists enabled plugins and MCP servers with no use in recent sessions (starting context is the largest measured cost) and disables plugins only on the user's choice, with a backup; `lean audit` lists what loads into the starting context. `lean init` detects the directive duplicated in `./CLAUDE.md` and `~/.claude/CLAUDE.md` (sent twice per session) and removes one copy only when the user chooses (prompt or `--dedupe=`). Search-path code execution in `lean init`/`doctor` fixed; `lean audit` measures cache rewrites and the read guard's net effect (no more cap/plugin advice); read-only CI token; `lean doctor --report` (public-safe report), measured auto-learning (read guard pause, commands that worked), `audit --since`, CLI error and unknown-option handling, init settings backup and hook test run. Pruner no longer hides failures or invents passes; three security fixes; non-blocking SessionStart hook; starting-context report in `lean audit`; Lossless compaction of large MCP JSON results; `lean prune` argument quoting; read guard from 10 KB, large reads from the top, JSON/YAML/SQL/log/text outlines; more silent setup steps and line filters accepted by the hook; shell hooks inactive inside Claude Code. `lean doctor --fix` and `--json`, sectioned doctor with a test run of the installed hook and checks for every hook event, colour in human-facing output (TTY only; `NO_COLOR` respected) |
| 0.1.0 | Command pruner (`lean prune`), directive (minimal diffs, dense replies, grounding), symbol extraction, shell hooks |
| 0.2.0 | Auto-detected multi-tool `init`, Claude Code `PostToolUse` auto-prune hook, adaptive back-off, build/install pruning, `doctor`, `remove`, `uninstall`, changelog-gated releases |
| 0.2.1 | `.gitignore` cleanup on `remove` |
| 0.4.0 | Read guard (`PreToolUse`: outline once for large whole-file reads, learns files needed whole), automatic `lean learn` at session start, line ranges in code outlines, context-cost section in `lean audit`, context size in `lean statusline`, opt-in `--context-cap`, security hardening |
| 0.3.0–0.3.1 | `lean audit` (measured savings), Markdown section maps, directive v0.3 "Reads" rules, `lean learn` on real Claude Code sessions, setup-prefixed commands pruned, narrower hook filters, no duplicate user + project hook, measured-only `stats`, project-scoped atomic telemetry, automated npm release workflow |

---

## NOW: prove the savings on real sessions

| Initiative | Problem | Success metric | Status |
| :--- | :--- | :--- | :--- |
| **Before/after audit on aricon** | Read rules and the read guard are unproven on live sessions | `lean audit`: whole-file reads over 8k chars down ≥70%, read tokens per session down ≥40%, guard retries (files needed whole) under 45% | Ready: published; not yet measured |
| **Context-size effect** | Context above 200k produced 40% of cache-read tokens across 323 sessions (upper bound for a cap) | `lean audit` context section before/after `--context-cap=200000` on one project: cache read per session down, task success unchanged | Dropped: the cap caused repeated autocompaction on the main machine; the opt-in flag stays, nothing recommends it |
| **Read guard net effect** | On 51 denies (all projects on one machine, 2026-11-25 to 2026-12-22) 29 were followed by a whole-file read; net −0.82M input-equivalent tokens if each deny costs one extra API call, +0.14M if not (under 0.1% of spend either way) | `lean audit` guard section per project; change the guard only if the net is clearly one-signed on more data | Measuring: reported by `lean audit` |
| **`lean audit` limits for scripts** | Savings can regress silently | `--fail-on` run on the maintainer's machine (session files are local, so hosted CI cannot run it) | Shipped (0.7.0); no schedule yet |
| **Starting-context reduction** | Unused MCP servers and agent types are the largest thing a user can remove | `lean audit` start context and `unused-listing` before and after turning them off | Ready to measure |
| **`lean read` adoption** | Chained `cat`/`sed` was most shell output | `lean audit`: `lean read` calls rise and compound shell tokens fall | Measuring |

## NEXT

| Initiative | Hypothesis | Expected outcome | Confidence |
| :--- | :--- | :--- | :--- |
| **Persistent hook process** | Node.js start-up is ~80–95% of each hook call, now also paid on every Read (read guard: ~100–126 ms, ~96 ms of it start-up) | Hook call <20 ms | Medium: adds a background process to manage |
| **Read guard for Bash file reads: `cat` shipped opt-in (`init --bash-guard=on`); `sed -n` and multi-file chains not covered** | In one measured audit (6 sessions) Bash output weighted by re-reads was ~13.0M tokens against ~1.5M for Read, and the 5 costliest single outputs were all multi-file `cat`/`sed` commands the Read guard never sees | Outline once for a large whole-file `cat`, as for Read. Ship only if `lean audit` shows a positive net like the Read guard's (+844 tokens over 2 denies so far), because a deny costs an extra API call | Low: command parsing in the hot path; measure first |
| **`lean learn` on more hosts** | Codex / Gemini CLI / OpenCode transcripts show the same re-read patterns | MEMORY.md maps for non-Claude users | Medium |

## LATER

- VS Code extension (see [docs/12-vscode-extension-plan.md](docs/12-vscode-extension-plan.md)).
- Empirical benchmark suite: 10 standard coding tasks, with and without LeanToken, TTCR per task.

---

## What We Are NOT Building (and Why)
- **In-flight neural network / ONNX proxy**: adds 1.1–2.9 s latency for ~1% gain.
- **Pruning file content** (`cat`, `Read`, `Grep` results): the agent asked for it; cutting it causes re-reads and wrong answers. Reduce reads instead.
- **Lossy MCP pruning** (array sampling, string truncation): an agent that totals a sample gives wrong answers. Minifying alone saves almost nothing; only the lossless table form is shipped.
- **Replacing duplicate outputs**: identical re-reads were ~3% of large outputs in measured sessions. Not worth the risk of hiding content after a compaction.
- **Electron desktop application**: large maintenance cost and no token savings.
- **History prefix rewriting**: breaks provider prompt caching, causing ~10x cost increases ($0.30 vs $3.00/M).
