---
title: "Usage"
description: "Install and use LeanToken commands, hooks, audits, and local data."
---

# Using LeanToken

LeanToken is a Node.js CLI with no external package dependencies. It requires
Node.js 18 or later.

## Run from a checkout

Clone the repository, then run the CLI directly:

```sh
git clone https://github.com/arifahmedjoy/leantoken.git
cd leantoken
node bin/lean.js help
```

For a globally available `lean` command from the checkout, run `npm link` in
the repository. To remove the link, run `npm unlink -g`.

## Commands

```sh
lean init --dry-run
lean init
lean doctor
lean doctor --fix
lean doctor --report
lean prune git status
lean symbols src/core/pruner.js
lean symbols docs/spec.md
lean audit
lean audit --since=2026-12-01
lean audit --fail-on=start-context=150000
lean read src/a.js src/b.js:parse src/c.js:40-80
lean learn
lean stats
lean remove
lean uninstall
```

- `init` configures only the AI tools this project or machine uses. A tool
  counts as used when the repository contains its files with your own content
  (for example `CLAUDE.md`, `.cursor/`, `.github/copilot-instructions.md`), or
  when the tool is installed for your user (for example `~/.claude`,
  `~/.gemini`, Copilot's config folder). If nothing is detected, only
  `AGENTS.md` is written. The output lists each tool and the reason it was
  chosen. Files per tool: `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`,
  `.github/copilot-instructions.md`, `.cursorrules`,
  `.windsurf/rules/leantoken.md`, `.clinerules/leantoken.md`,
  `.junie/guidelines.md`. For Claude Code, `init` also installs the auto-prune
  hook in `.claude/settings.local.json`, and adds that file and `.lean/` to
  `.gitignore`. If the hook is already installed user-wide
  (`~/.claude/settings.json`), no project copy is installed, and an existing
  project copy is removed: two copies would prune every output twice.
  - You stay in control of which tools get a file. A tool found by a file in
    your repository is reliable; one found only because its folder exists in
    your home directory (for example `~/.codeium/windsurf`) is a guess, since
    leftovers from an uninstall or from other tools leave the same folder. In a
    terminal, `init` lists what it found once per project and you enter the
    numbers to leave out (Enter keeps all). In scripts, `init` prints a notice
    naming the guessed tools. `--skip=<hosts>` leaves tools out of this
    project (for example `--skip=windsurf`); the choice is remembered in
    LeanToken's config folder, not in the repository, and `doctor` shows it.
    `--skip=none` undoes it. Files LeanToken wrote earlier for a skipped tool
    are removed, but only when they hold nothing else.
  - If the directive is in both `./CLAUDE.md` and `~/.claude/CLAUDE.md`,
    Claude Code loads both and the text is sent twice per session. `init`
    detects this first and changes nothing unasked: in a terminal it asks which
    copy to remove (Enter keeps both); in scripts use
    `--dedupe=project|global|keep`.
  - Re-running upgrades the directive in place (between `leantoken:start/end`
    markers) and keeps the content around it. It also deletes files LeanToken
    created earlier for tools that are no longer used, but only when they hold
    nothing else.
  - `--only=claude,copilot,...` picks tools explicitly and `--all` writes every
    tool. `--no-hooks` skips the hook and `--dry-run` previews.
  - `--global` writes user-level files instead: `~/.claude/CLAUDE.md`, the hook
    in `~/.claude/settings.json`, and `~/.gemini/GEMINI.md` (Gemini CLI,
    Antigravity), `~/.codex/AGENTS.md`, `~/.config/opencode/AGENTS.md` and
    `~/.copilot/copilot-instructions.md` when those tools are installed.
    `--only` also accepts `opencode`, `codex`, `antigravity` and `vscode` (GitHub Copilot).
  - `--global --context-cap=<tokens>` (opt-in) sets
    `CLAUDE_CODE_AUTO_COMPACT_WINDOW` in `~/.claude/settings.json`, so Claude
    Code compacts once the context reaches that many tokens (at least 100000,
    e.g. `200000` or `200k`). Every API call re-reads the whole context, so a
    smaller window means fewer cache-read tokens per call, and more compactions.
    `lean audit` shows the upper bound for your sessions. Do not set a cap close
    to the context your sessions start with (also in `lean audit`): Claude Code
    would compact again and again.
    `--context-cap=off` removes the setting.

  See `docs/11-integration-plan.md` for which file each tool and editor reads.
- `doctor [--fix] [--json] [--report [--out=<file>]]` checks Node.js, PATH, detected tools, directive
  versions, all three Claude Code hook events and the hook's file paths, then
  runs the installed hook once and reports its measured round trip. It also
  checks `.gitignore`, raw-log disk use, how old `.lean/MEMORY.md` is, this
  project's measured pruning totals and the uninstall registry. It ends with a
  summary and the commands that fix each warning, and exits 1 on any error. It
  also reports invalid JSON in the Claude Code settings files (they are never
  overwritten), the Claude Code sessions recorded for the project and the
  learned read guard state. A check that cannot run is reported, not fatal.
  - `--report` prints a report to post in a public issue: versions, OS,
    check results and counters, with paths, user, host and project names and
    e-mail addresses masked. `--out=<file>` writes it to a file; add `--json`
    for JSON. Read it before posting. See `doctor-report`.
  `--fix` runs those `lean` commands, then checks again. `--json` prints the
  checks as JSON.
- Output colour: human-facing commands use colour only when stdout is a
  terminal. Piped output, which is what agents read, stays plain. `NO_COLOR=1`
  or `--no-color` turns colour off, and `FORCE_COLOR=1` forces it on.
- `init --bash-guard=on|off` opts in to the read guard for a lone `cat <file>`
  of a large file (the Read tool is guarded by default). Off by default; the
  setting is stored in LeanToken's config folder and applied to the Claude Code
  hook the next time `init` runs. `lean audit` includes these denies in its
  read-guard net effect, so turn it off if the net is negative.
- `trim [--disable=<plugin-ids>]` lists enabled plugins and user-level MCP
  servers that were never called in your newest 200 sessions, subagents
  included. It also lists what the newest session loaded and never called: MCP
  servers from every source (claude.ai connectors and plugins included) and
  agent types, with estimated token sizes. Use is detected from tool calls and
  typed `plugin:command` commands, so hook-only and
  language-server plugins can look unused: review before disabling. A terminal
  asks which plugins to disable (Enter changes nothing); a backup is written to
  `~/.claude/settings.json.leantoken.bak`. MCP servers are only listed.
- `remove [--only=<hosts>] [--purge]` undoes `init` in this project. Files go
  back to their content before `init`, files LeanToken created are deleted, and
  the hook is removed while your other Claude settings are kept. `--purge`
  also deletes `.lean/`.
- `uninstall [--purge]` runs `remove` in every project `init` was run in (the
  list is kept in your OS config folder) and for user-level config, then prints
  the command that removes the CLI itself.
- `hook claude` is called by Claude Code's hooks, not by people. One command
  serves three events:
  - **Read guard** (`PreToolUse` on `Read`): a whole-file read, or a read from
    the top with a `limit` of 300 or more lines, of a code, Markdown, JSON,
    YAML, SQL, log or text file of 10 KB–4 MB gets the file's outline (each section's line
    range) instead, once. The agent then reads the range it needs. Reading the
    same file whole again within 30 minutes is allowed, for example before an
    edit. A file read whole again twice after being guarded is never guarded
    again in that project. Small files, other ranged reads, images, PDFs and
    notebooks are never touched. State is kept in LeanToken's config folder,
    not in your repository.
  - **Automatic learning** (`SessionStart`): in projects with `.lean/`,
    `.lean/MEMORY.md` is refreshed in the background when newer sessions exist
    and it is over an hour old. Nothing is added to the agent's context. It
    also measures the read guard's net effect and pauses the guard for 14 days
    where that is negative. See `auto-learning`.
  - **MCP results** (`PostToolUse` on `mcp__.*`): a JSON result of 1,500 or
    more characters has its arrays of objects shown as `{columns, rows}` (`∅`
    marks a key the item did not have) when that makes it at least 15% smaller.
    No data is dropped. Text, images and results with numbers too large to
    keep exactly are left as they are.
  - **Pruning** (`PostToolUse`), below.

  The pruning hook prunes test
  runs, builds and installs, `git status`, `git diff` and directory listings,
  and leaves all other output untouched. The command may be preceded by steps
  that print nothing: `cd`, `pushd`, `export X=..`, `$env:X = ..`, `mkdir`,
  `rm`, `Remove-Item`, `git add`, and `source <venv>/bin/activate`, and
  followed by `| head`, `| tail` or `| Select-Object -First/-Last` (except for
  test runs, where a cut-off failure must not read as a pass). For example,
  `cd api && npm test` is pruned. Other pipes, `;`/`&&` chains with other
  commands, and `$(...)` leave the output untouched. Claude Code starts the hook only for commands the pruner can
  shrink, such as `npm`, `pytest`, `git status`, `git diff`, `python -m` and
  `docker build`. It does not start it for `cat`, `grep` or `python script.py`,
  so those cost no extra time. If the agent
  opens the raw log of the same kind of command twice, that command is no
  longer pruned in the project (recorded in `.lean/learned.json`).
- `prune <command...>` runs a command and condenses its output. When something
  was removed, the original is saved to `.lean/logs/<time>-<command>.log` and
  named in the output's footer. Only the 20 newest logs are kept. Accumulated
  statistics are stored in the project's `.lean/stats.json`.
- `read <file[:name|:from-to]>...` prints several files in one call. A bare
  file gives its outline (files under 4 KB are printed whole, as are types
  with no outline). `file:name` prints the symbols or Markdown headings with
  that name, `file:40-80` those lines. A target that cannot be read is
  reported and the exit code is 1; the others are still printed.
- `symbols <file|directory>` (alias `outline`) extracts lightweight outlines
  for JavaScript and TypeScript, Python, PHP, Java, C#, Go, Rust, Ruby, Kotlin,
  Swift, and C/C++. Every symbol has its line range, and top-level symbols
  their size, for example `L13-314 class CommandPruner (~2.9k tok)`. For Markdown it prints the heading tree with each
  section's line range and size, for example
  `L40-128 ## 4. Architecture (~2.8k tok)`. Headings inside code fences are
  ignored, and documents with more than 60 headings show levels 1-3. JSON and
  YAML list top-level keys, SQL lists statements grouped by table, and `.log`
  and `.txt` files show their first and last lines (the read guard gets only their
  line ranges). Read one
  section with `sed -n 40,128p file` or the Read tool's offset/limit.
  Other individual files use a generic line-based summary. A directory scan
  includes supported files in that directory, not nested directories. These
  lightweight outlines are best-effort and may miss complex or multiline
  declarations; they are not compiler-grade parsers.
- `learn [transcript]` reads the project's 10 newest Claude Code sessions from
  `~/.claude/projects/<project>/` (or `$CLAUDE_CONFIG_DIR/projects/`), or one
  given `.jsonl` file. It writes `.lean/MEMORY.md` with:
  - the files read 3+ times, each with its section map or signatures;
  - the shell commands that failed, with how often and the first error line;
  - the single-line test and build commands that succeeded 3+ times.

  The directive tells agents to use these maps instead of re-reading files.
  The Claude Code hook refreshes it at session start; `lean learn` refreshes it
  now. The file is overwritten. Only code and Markdown files inside the
  project get maps, and likely secrets in recorded commands and errors are
  masked.
- `audit [--sessions=N] [--since=YYYY-MM-DD] [--json] [--fail-on=name=max,...]` measures the newest N
  (default 20) Claude Code sessions of this project, optionally only those
  modified on or after a date. It reports:
  - model tokens;
  - shell output, how much the hook pruned, and why each other output was not
    pruned;
  - file reads, identical re-reads, and whole-file reads over 8k characters;
  - the most-read files;
  - context: the median context at a session's first call (before any work),
    average and largest context per API call, the share of
    cache-read tokens from calls above 150k/200k/400k context, an upper bound
    for what a context cap would remove, and tool output weighted by how many
    later calls re-read it;
  - the cost mix (cache read, cache write, output, as input-equivalent tokens
    at the ratios in ROADMAP.md), and mid-session cache rewrites (most of the
    context written again instead of read) by idle time before the call;
  - read guard outcomes: what the agent read after each outline (whole file,
    a range of 70%+ of it, a smaller range, nothing) and the net effect, where
    each deny counts as one extra API call plus the outline;
  - starting context listings: tokens per MCP server, agent listing and skill
    listing, and which were never called;
  - subagent usage (not part of the other totals), cost per task (one per
    typed prompt) and history rewritten after more than an hour idle.

  `--fail-on` exits 1 when a value is above its limit, for scripts:
  `start-context`, `avg-context` (tokens), `whole-reads` (count),
  `rewrite-share` (percent of cost) and `unused-listing` (estimated tokens of
  never-called MCP servers and agent types). With `--json` the results are in
  `thresholds`. It reads this machine's session files, so it cannot run in a
  hosted CI job.

- `audit --all [--sessions=N] [--since=YYYY-MM-DD] [--json]` prints one row per Claude Code project
  on this machine (newest N sessions each, default 20): sessions, API calls,
  cost in input-equivalent tokens and its share, starting context, share of
  cache reads above 200k, shell tokens, tokens pruned, cache rewrite cost and
  the read guard's denies. Run `lean audit` inside a project for its full report.

  Token counts use the pruner's ~3.8 characters-per-token estimate. Model
  tokens come from the sessions' own usage records.
- `stats` and `statusline` display this project's measured pruning counters,
  split by output type, and read-guard counters. Used as Claude Code's status
  line, `statusline` also shows the current context size from the JSON Claude
  Code passes on stdin.

The CLI's current command list and option handling are authoritative; check
`node bin/lean.js help` if documentation and the implementation differ.

## Optional shell hooks

From the repository root, activate the Bash or Zsh hook in the current shell:

```sh
source ./src/shell/hooks.sh
```

For PowerShell, dot-source the hook from the repository root:

```powershell
. .\src\shell\hooks.ps1
```

For persistent profile integration, source the hook using the location of your
checkout; both hooks resolve the CLI relative to their own files.

Hooks redirect selected commands through `lean prune`; use the CLI directly if
you do not want that shell behavior. Inside Claude Code (`CLAUDECODE` set) they
define nothing, because the Claude Code hook already prunes.

## Local data

LeanToken stores runtime data in `.lean/` under the current working directory.
The raw command spool can contain source code, paths, or other command output;
review it before sharing. The repository ignores `.lean/logs/*.log` and
`.lean/stats.json`, but other `.lean/` files may be project-specific.

## Errors and warnings

- A failing command prints `Error: <message>` and exits 1, without a stack
  trace. `LEAN_DEBUG=1` adds the trace.
- An unknown command exits 1 and suggests the closest one. An option a command
  does not know is reported on stderr and ignored.
- `lean init` copies an existing Claude Code settings file to
  `<file>.leantoken.bak` before first changing it. An invalid settings file is
  never overwritten: `init` says so and `doctor` flags it.
- Hooks never fail the agent: any error inside a hook ends with exit 0.
