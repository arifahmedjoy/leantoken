# Changelog

All notable changes to LeanToken are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.0] - 2026-12-27

### Added
- `lean audit` breaks down what fills the starting context: tokens per MCP server (tool names and instructions, connectors and plugins included), the agent type listing and the skill listing, and which of them were never called in the 200 newest sessions. Sizes are estimated from the listings Claude Code records in its session files.
- `lean audit` reports subagent usage (kept apart from the main totals, also in `--all`), cost per task (one per typed prompt), and history rewritten after more than an hour idle.
- `lean audit --fail-on=name=max,...` exits 1 when `start-context`, `avg-context`, `whole-reads`, `rewrite-share` or `unused-listing` is above its limit.
- `lean read <file[:name|:from-to]>...`: several outlines, or just the named symbols or line ranges, in one call. `lean audit` counts its use.
- `lean doctor` warns when the directive is in both `./CLAUDE.md` and `~/.claude/CLAUDE.md`. `lean init --dedupe=keep` (or Enter at the prompt) is now remembered for the project.
- The hook also covers `git -C <dir>`, `git --no-pager`, `timeout <n>`, `php artisan test` and `vendor/bin/phpunit`; `npm run lint` is routed like a build. Run `lean init` (or `lean init --global`) to update the hook's filters.

### Changed
- Directive v0.4.0 tells agents to use `lean read` instead of chaining `cat`/`sed`. Run `lean init` to upgrade instruction files.
- `lean trim` also lists the MCP servers of every source (claude.ai connectors and plugins included) and the agent types that the newest session loaded and never called, with estimated token sizes.
- `lean prune` minifies JSON output without loss. It no longer keeps only the first 3 items of an array.

### Fixed
- `lean trim` counted the listings of available tools and skills as use, so unused plugins were reported as used, and it never matched MCP server names containing a hyphen.
- `lean stats` and `lean doctor --report` no longer count prunes recorded without an output type by older versions; `stats` reports how many were left out.

## [0.6.1] - 2026-12-23

### Fixed
- Settings files keep their permissions: `lean trim --disable` and the hook install wrote the new `settings.json` / `settings.local.json` with default permissions, so a private (`0600`) file could become readable by others. The rewritten file now keeps the original's permission bits.

## [0.6.0] - 2026-12-23

### Changed
- `lean init` no longer silently sets up a tool that was found only because its folder exists in your home directory (for example `~/.codeium/windsurf`, which leftovers and other tools also create). A terminal asks once per project which detected tools to use; scripts get a notice naming the guessed tools. `lean doctor` lists the tools in use and the ones you skipped.

### Added
- `lean init --skip=<hosts>|none`: leave detected tools out of a project (for example `--skip=windsurf`). The choice is remembered in LeanToken's config folder, not in the repository. Files LeanToken wrote earlier for a skipped tool are removed when they hold nothing else.
- Opt-in Bash read guard: `lean init --bash-guard=on|off`. A lone `cat <file>` (no pipe, redirect, glob or second file) of a large file is answered once with the file's outline, like the Read guard; running the same cat again is allowed. The hook starts only for commands matching `cat *`. `lean audit` scores these denies in its read-guard section so the net can be checked.
- `lean init --global` in a terminal also runs `lean trim`, so unused plugins can be reviewed during setup.
- `lean trim`: lists enabled plugins and user-level MCP servers with no use in the newest 200 sessions (every enabled one adds listings to each session's starting context). A terminal asks which plugins to disable; `--disable=<ids>` does it directly. Nothing changes unasked, and one backup of `~/.claude/settings.json` is kept.
- `lean audit` context section lists what this machine loads into every session's starting context: memory file sizes (estimated tokens), enabled plugin count and user-level MCP server count, read from the local settings files.
- `lean init` detects the LeanToken directive in both `./CLAUDE.md` and `~/.claude/CLAUDE.md` (Claude Code loads both, so it is sent twice per session). It reports the size (estimated at 3.8 characters per token, as in `lean prune`), and removes one copy only on request: a terminal prompt (Enter keeps both) or `--dedupe=project|global|keep`.
- Public version log on the docs site (`docs/changelog.md`), generated from this file by `npm version`.

## [0.5.7] - 2026-12-22

### Fixed
- `lean doctor --report`: user and host names are masked as substrings again; under `~` and the temporary folder only exact LeanToken and AI-tool config files stay readable, and other paths are masked to the end of the path, spaces included.

## [0.5.6] - 2026-12-22

### Fixed
- `lean doctor --report` masks a folder name only at a path boundary and masks what follows `~` and `<tmp>` except LeanToken's and the AI tools' own dot-folders (`.claude`, `.gemini`, `.codeium`, `.lean`, `.config`).

## [0.5.5] - 2026-12-22

### Fixed
- `lean doctor --report` masks the project, home and temporary folders in full (spaces included) before UNC paths and short host and user names.

## [0.5.4] - 2026-12-22

### Fixed
- Security: the settings backup is skipped when anything, including a dangling link, is at the backup path (the exclusive copy alone still wrote through a link on Windows).

## [0.5.3] - 2026-12-22

### Fixed
- Security: `lean doctor --fix` accepts only the exact fixes `lean init`, `lean init --global` and `lean learn`; `lean remove` deletes the settings backup in every case; `lean doctor --report` masks UNC paths before other names.

## [0.5.2] - 2026-12-22

### Fixed
- Security: `lean init` no longer writes through a link planted at the settings backup path (`.leantoken.bak`).

## [0.5.1] - 2026-12-22

### Fixed
- Security: `lean doctor --fix` runs only `lean init` and `lean learn` fixes; the invalid-settings check no longer quotes the JSON parser message (it can contain file text, and fixes are read from check text). `lean doctor --report` also masks UNC paths, and `lean remove` deletes the `.leantoken.bak` settings copy.

## [0.5.0] - 2026-12-22

### Added
- `lean doctor --report [--json] [--out=<file>]` prints (or writes) a report that is safe to post in a public issue: LeanToken version and install kind, OS, Node.js, the check results and the measured counters. Project, user and host names, paths and e-mail addresses are masked (`<project>`, `<user>`, `<host>`, `<path>`, `<email>`), long token-like strings are removed, and nothing is read from session transcripts. The bug report template asks for it. See `docs/doctor-report.md`.
- Auto-learning, measured: `lean learn` (and the session-start refresh) now pauses the read guard for 14 days in a project where its measured net effect is negative (6+ denies, extra API call counted), then measures again; `.lean/MEMORY.md` gains "Commands that worked" (single-line test and build commands that succeeded 3+ times, secrets masked). `lean doctor` shows the guard state. See `docs/auto-learning.md`.
- `lean audit --since=YYYY-MM-DD` (also with `--all`) keeps only sessions modified on or after that date; a bad date is an error.
- `lean doctor` checks that `.claude/settings.local.json` and `~/.claude/settings.json` are valid JSON, counts the Claude Code sessions recorded for the project, shows the learned read guard state, and reports a check that could not run instead of stopping.
- `lean init` keeps one copy of an existing Claude Code settings file as `<file>.leantoken.bak` before first changing it (git-ignored, never overwritten, removed with the file by `lean remove`), runs the installed hook once and prints the measured round trip, and says why a hook was not installed when the settings file is invalid.
- `.gitattributes` (`* text=auto eol=lf`): no more line-ending warnings on Windows.
- `lean audit --all` prints one row per Claude Code project on this machine (cost in input-equivalent tokens and its share, starting context, share of cache reads above 200k, shell tokens, tokens pruned, cache rewrites, read guard denies), so the global view no longer needs a separate script. `--json` prints the rows.
- `lean audit` reports the cost mix (cache read, cache write, output, as input-equivalent tokens) and mid-session cache rewrites: calls where most of the context was written again instead of read, split by idle time before the call. On the recorded sessions of 25 projects since 2026-12-07 (21,288 API calls) they were 9.6% of the total, 6.5 points of it after more than 60 minutes idle.
- `lean audit` reports what agents did after each read-guard outline (whole file, a range of 70%+ of it, a smaller range, nothing) and the net effect in input-equivalent tokens, counting each deny as one extra API call plus the outline. Across all sessions recorded on one machine since 2026-11-25, 29 of 51 denies were followed by a whole-file read.
- `lean audit` reports the context at each session's first API call (median): instructions and tool, plugin and MCP listings, before any work.
- MCP results (Claude Code `PostToolUse` hook on `mcp__.*`): JSON of 1,500+ characters is rewritten without dropping data, showing arrays of objects as `{columns, rows}`, when that saves at least 15%. Replayed on the recorded sessions of four projects (193 large JSON results, ~372k tokens): about 74k tokens smaller, 84 results by 15% or more. Each MCP call now pays a hook start (Node.js start-up). `lean audit` has an "MCP tool output" section, and `lean stats` counts the route as `mcp-json`. Run `lean init --global` (or `lean init`) to install the new hook.

### Changed
- The CLI exits with a message instead of a stack trace (`LEAN_DEBUG=1` shows it), ignores a closed pipe (`lean audit | head`), stops with a clear message on Node.js older than 18, rejects an unknown command with a suggestion (exit 1; no command still prints help), and warns on stderr about an option a command does not know (`lean doctor --reprt`). `lean prune` splits `PATH` with the platform's separator.
- `lean audit` no longer advises capping context, using `/clear` or disabling plugins and MCP servers; it reports the measurements only. `lean statusline` shows `ctx 214k` without the `/compact or /clear` warning.
- The `SessionStart` hook runs with `async: true`, so a new chat does not wait for it to start Node.js. Run `lean init --global` (or `lean init`) to update installed hooks.
- Read guard: files from 10 KB (was 20 KB) are guarded, and so is a read from the top (`offset` 0 or 1) with a `limit` of 300 lines or more. Replayed on the recorded sessions of four projects: 56 whole-file reads returned 10k–20k characters (~207k tokens) and 6 large reads from the top ~47k tokens. These are the reads the change reaches, not savings: the outline and any follow-up read still cost tokens.
- Read guard and `lean symbols` outline JSON (top-level keys with line ranges), YAML (top-level keys), SQL (statements grouped by table) and `.log`/`.txt` (first and last lines). A one-line JSON file is not guarded.
- The pruning hook also accepts `rm`, `Remove-Item` and `git add` (without flags that print) as silent setup steps, and a final `| head`, `| tail` or `| Select-Object -First/-Last`. A test run cut this way is left untouched, so a cut-off failure is never reported as passed. On the recorded sessions of four projects this pruned no additional output: 98% of chained-command output came from chains with `cat`, `sed`, `grep` or `head`.

### Fixed
- Security: `lean init` and `lean doctor` looked for `lean` with a shell command (`lean --version`, `where lean`). On Windows `cmd.exe` tries the current folder first, so a `lean.cmd` committed to a cloned repository ran when `lean init` was run there. The lookup now reads PATH without running anything and skips relative PATH entries.
- CI: the test workflow runs with a read-only `GITHUB_TOKEN` (`permissions: contents: read`).
- Test output: a pytest summary such as `1 failed, 3 passed in 0.5s` is no longer removed, and a run is not reported as passed when the command failed or shows no pass summary.
- `git status` keeps `nothing to commit, working tree clean`; listing a `node_modules`, `dist` or `build` folder is no longer folded away; `lean prune git log` keeps 15 whole commits instead of 15 lines.
- `.lean/logs/` gets its own `.gitignore`, so raw output is not committed in projects that do not ignore `.lean/`.
- Security: the read guard acts only on files inside the project, and its outline no longer quotes file lines.
- Security: on Windows, `lean prune` no longer lets `cmd.exe` expand `%VAR%` inside an argument.
- Security: MCP compaction leaves an array as it is when its table would be very large or mostly empty.
- Windows: `lean init` no longer crashes with `EPERM` when a settings file is briefly open elsewhere; the write is retried.
- `lean prune` keeps arguments containing spaces, quotes or shell characters as single arguments.
- `lean symbols`: a one-line arrow function no longer gets a line range that runs to the next symbol.
- Shell hooks (`hooks.ps1`, `hooks.sh`): no wrappers inside Claude Code (`CLAUDECODE` set), where the `PostToolUse` hook already prunes, and the banner is printed only to a terminal.

## [0.4.2] - 2026-11-26

### Added
- `lean doctor --fix` runs each distinct `lean` fix command that doctor found (such as `lean init` or `lean init --global`), lists other fixes (such as `npm i -g`) for you to run, then runs doctor again.
- `lean doctor --json` prints the checks as JSON (`success`, `summary`, `checks` with section, level, text and fix).
- Colour in human-facing output (`help`, `doctor`, `init`, `remove`, `uninstall`, `learn`, `audit`, `stats`): green ✓, yellow !, red ✗, cyan commands, bold numbers. Colour is on only when stdout is a terminal, so piped output that agents read (`prune`, `hook`, `symbols`, `statusline`) stays plain and costs no extra tokens. `NO_COLOR` or `--no-color` turns it off and `FORCE_COLOR=1` turns it on. The text is identical with and without colour.

### Changed
- `lean doctor` groups checks into sections (Environment, AI tools and directives, Claude Code hook, This project) and ends with a pass/warning/fail summary and the commands to fix them. New checks:
  - all three Claude Code hook events (`PostToolUse`, `PreToolUse` read guard, `SessionStart` auto-learn), not only `PostToolUse`;
  - a test run of the installed hook with an output too small to prune. It reports the measured round trip, including Node.js start-up, and fails when the hook exits non-zero or prints non-JSON. For safety, doctor never runs the stored command through a shell. It runs the hook's `lean.js` with the current Node.js, and only when that file is part of a LeanToken install outside the project. Otherwise the test is skipped, so a cloned repository's `.claude/settings.local.json` cannot make `lean doctor` run its code;
  - how old `.lean/MEMORY.md` is, or a warning when it is missing;
  - this project's measured pruning totals from `.lean/stats.json`;
  - a warning when the project has a directive but is not in the uninstall registry.

## [0.4.1] - 2026-11-26

### Fixed
- macOS: the symlink check on `.lean` writes no longer rejects links at or above the project folder (macOS `/var` → `/private/var`, a project opened through a link). `lean learn` failed in macOS CI for this reason.

## [0.4.0] - 2026-11-26

### Added
- Read guard (Claude Code `PreToolUse` hook on `Read`). A whole-file Read of a code or Markdown file of 20 KB–4 MB gets the file's outline once, with each section's line range, instead of the file. Reading the same file whole again within 30 minutes is allowed, so edits (which need a full read) still work. A file read whole again twice after being guarded is never guarded again in that project. Guard state is kept in LeanToken's user config folder, not in the repository. Replayed on this machine's real sessions: 59 whole-file reads of large code/Markdown files, outlines of 13.4k tokens instead of 530.6k (2.5%). 25 of those 59 files were edited later in the same session; for those the guard costs the outline and one extra call. Measured cost: ~100–126 ms per Read, of which ~96 ms is Node.js start-up (`npm run benchmark`).
- Automatic learning: a Claude Code `SessionStart` hook refreshes `.lean/MEMORY.md` in the background when newer sessions exist and the map is over an hour old. It runs only in projects that have `.lean/`, and prints nothing, so it adds no context.
- `lean symbols` shows a line range for every symbol in all 11 code languages (`L13-314 class CommandPruner (~2.9k tok)`), as it already did for Markdown sections.
- `lean audit` has a "Context" section: API calls, average and largest context, the share of cache-read tokens from calls above 150k/200k/400k context, an upper bound for capping the context, the sessions with most cache reads, and tool output weighted by how many later calls re-read it.
- `lean statusline` reads the JSON Claude Code passes on stdin and shows the current context size, with a warning above 200k tokens (`ctx 214k ⚠ /compact or /clear`). Without input it prints the pruning counters as before.
- `lean init --global --context-cap=<tokens|off>` (opt-in): sets `CLAUDE_CODE_AUTO_COMPACT_WINDOW` in `~/.claude/settings.json`, so Claude Code compacts at that size (at least 100000) instead of near the model's full window. Across 323 sessions on one machine, 40% of cache-read tokens were context above 200k: an upper bound for what a 200k cap removes, at the price of more compactions.
- `lean stats` shows read-guard counters (outlines served, tokens of the files and of their outlines).
- Security tests (`test/security.test.js`).

### Changed
- `lean init` installs three Claude Code hook events (`PostToolUse`, `PreToolUse`, `SessionStart`); `lean remove` removes all three. Run `lean init --global` (or `lean init`) to upgrade an installed hook.
- `lean audit` and `lean learn` no longer count subagent (`isSidechain`) lines in model token totals.
- `lean learn` masks likely secrets (bearer tokens, `*_KEY=`/`*PASSWORD=` values, `-p<password>`, URL credentials, known key formats) in recorded commands and error lines. It maps only code and Markdown files inside the project, and quotes error lines as code.
- CI and release workflows use `actions/checkout@v5` and `actions/setup-node@v5`. The v4 actions targeted the deprecated Node.js 20 runtime.

### Fixed
- `lean symbols` crashed on JavaScript/TypeScript files containing `const x = () =>` (empty parameter list), so no outline was shown.
- Security: LeanToken no longer writes or deletes files through a `.lean` (or `.lean/logs`) folder that is a symlink or junction, which a cloned repository could use to redirect writes. Settings files are written atomically. Hook command parsing is bounded on very long commands (a crafted `source …activate…` command took 55 s). The statusline's stdin read has a size and time limit.

### Not built
- Compacting JSON output of MCP tools: measured on 1,213 real JSON outputs, minifying saves 0.6% of their characters (0.4% of all MCP output).

## [0.3.1] - 2026-11-26

### Added
- `--only` accepts `vscode` as a name for GitHub Copilot. The CLI help lists the accepted aliases.

### Fixed
- `lean <command> --help` (for example `lean init --help`) ran the command instead of printing help. `lean prune` still passes `--help` to the command it runs.
- `lean audit` told you to run `lean init` to get the v0.3 directive even when it was already installed. It now says the directive is in place and to re-audit after new sessions.

## [0.3.0] - 2026-11-26

### Added
- `lean audit [--sessions=N] [--json]`: measures a project's real Claude Code sessions (read from `~/.claude/projects/<project>/`). It reports model tokens, shell output pruned and skipped (with the reason for each), file reads, identical re-reads, large whole-file reads and the most-read files. On the first project audited (8 sessions), pruning saved 0.3% of shell output, while whole-file reads of large docs cost ~39k tokens. That finding drives the rest of this release.
- `lean symbols` / `lean outline` on Markdown: a heading tree with each section's line range and size (e.g. `L40-128 ## 4. Architecture (~2.8k tok)`), so agents read one section instead of the file. On a 50 KB spec: 738 tokens instead of 13.6k.
- Directive v0.3.0, section "Reads": outline files over ~300 lines first and read only the needed range, use `.lean/MEMORY.md` maps, don't re-read unchanged files, and keep search output small. The directive stays under its 350-token budget.
- `.github/workflows/release.yml`: every `package.json` version on `main` that is not on npm yet is published (with provenance), tagged `vX.Y.Z` and given a GitHub Release with its changelog entry. Supports npm trusted publishing or an `NPM_TOKEN` secret.
- CI fails pull requests that change `src/` or `bin/` without a `CHANGELOG.md` entry.
- `lean doctor` warns when the hook is installed both user-wide and in the project, and when its command filters are from an older version.

### Changed
- `lean learn` now reads Claude Code's real session files. It records in `.lean/MEMORY.md` the 10 files read most (3+ times), with a section map or signatures for files of 150+ lines, and the commands that failed 2+ times with their first error line. On the first audited project this is 5.5 KB, mapping a spec that costs 13.6k tokens to read whole. Before, it looked for `.claude/history.jsonl` in the project, which Claude Code never writes, so it found nothing.
- The hook now also prunes commands preceded by steps that print nothing: `cd`, `pushd`, `export X=..`, `$env:X = ..`, `mkdir`, `source .venv/bin/activate` (e.g. `cd api && npm test`). Steps that use `$(...)` or backticks still disable pruning.
- Hook command filters target only commands the pruner can shrink: `git status` and `git diff` instead of all of `git`, `python -m` instead of `python`, `go test`/`go build` and `docker build`/`docker compose`. Test runners were added: vitest, jest, phpunit, rspec, deno and mix. Other commands no longer start Node.js. Run `lean init --global` (or `lean init`) to update an installed hook.
- `lean init` in a project no longer installs a second hook when a user-wide one exists (both copies would run on every call), and removes a project copy it finds. The project directive still says pruning is automatic.
- The CLI loads only the modules a command needs. Measured with `npm run benchmark`: a hook call adds ~25 ms on top of Node.js start-up.
- `lean stats` shows only measured numbers, with a per-output-type breakdown, and points to `lean audit` for the whole-session view.
- `npm run benchmark` reports the engine time against its 5 ms budget, plus the end-to-end hook time and Node.js start-up separately. It no longer prints "Sub-3ms … confirmed" regardless of the result.

### Fixed
- Hook statistics were written to the hook process's working directory instead of the project in the hook payload, so they could land in the wrong project's `.lean/stats.json`. Writes are now atomic (temp file + rename).
- `lean stats` showed two numbers that were never measured: "Prompt Cache Breaks: 0" and "Output Shaper Reduction: ~40%".
- `.lean/stats.json` kept the version that created it; it now records the current version.
- `lean symbols <directory>` reported a fixed "85%" saving; it is now computed.

## [0.2.1] - 2026-11-26

### Fixed
- `lean remove` and `lean uninstall` left the `.gitignore` lines that `init` added, and an empty `.claude/` folder. `init` now writes its `.gitignore` lines under a `# LeanToken` marker, and `remove` deletes exactly those lines (and `.gitignore` itself if LeanToken created it). Lines written by 0.2.0 have no marker, so remove them by hand once.

## [0.2.0] - 2026-11-26

### Added
- `lean init` now auto-detects the AI tools a project and machine use, and configures only those. Supported: Claude Code, AGENTS.md readers (Codex, OpenCode, Copilot agent, Cursor, Zed, Antigravity, Gemini in Android Studio), Gemini CLI / Code Assist, GitHub Copilot (VS Code, Visual Studio, JetBrains IDEs including Android Studio), Cursor, Windsurf, Cline and JetBrains Junie. `--only=<hosts>` and `--all` override detection.
- Claude Code auto-prune hook. It uses `PostToolUse` to prune noisy shell output (test runs, builds and installs, `git status`, `git diff`, directory listings) before the agent reads it. It does not change commands or permissions, and it runs only for commands that can produce noise.
- Adaptive pruning: if an agent opens the raw log for the same kind of command twice, LeanToken stops pruning that command in that project.
- Build and install output pruning: progress, download and deprecation chatter is folded, repeated lines are collapsed with a count, and errors are always kept.
- `lean doctor`: checks Node.js, PATH, detected tools, directive versions, hook paths and log usage.
- `lean remove [--only=<hosts>] [--purge]`: undoes `init` in one project and restores files to their previous content.
- `lean uninstall [--purge]`: undoes `init` in every project it was set up in, then prints the command that removes the CLI itself.
- `--dry-run`, `--no-hooks` and `--global` options for `init`.
- `--global` also writes GitHub Copilot's user-level instructions (`~/.copilot/copilot-instructions.md`). `--only` accepts `opencode`, `codex` and `antigravity`, so `lean init --global --only=opencode` writes only OpenCode's file.
- `CHANGELOG.md` and release scripts. `npm version` stamps the changelog and tags the release, and `npm publish` is refused if the version has no changelog entry.

### Changed
- `init` upgrades existing directives in place, between `<!-- leantoken:start -->` / `<!-- leantoken:end -->` markers. Text around the block is kept, and repeat runs change nothing.
- Running `init` again deletes files that LeanToken created earlier for tools the project no longer uses. It never deletes files that contain anything else.
- `init` no longer creates `.lean/` up front. Raw logs are created only when output was actually pruned.
- Raw output is saved per run (`.lean/logs/<time>-<command>.log`) and capped at the 20 newest files, instead of one `last-command.log` overwritten on every run. The pruned output's footer names its log.
- Terminal output is normalized the same way on every OS: CRLF, ANSI colours and progress-bar redraws.
- The Claude Code hook calls Node.js by absolute path, so editors launched from the macOS Dock or the Windows Start menu work without a shell PATH.
- The directive now says what LeanToken actually does in each tool. It no longer claims pruning is automatic where no hook is installed.
- The npm package contains only the CLI, the source, the usage guide, the README, the licence and the changelog.

### Fixed
- Commands that merely mentioned "test" (such as `cat test/app.js` or `grep pytest src`) were treated as test runs, and their output was replaced with "ALL TESTS PASSED".
- Directory listings hid any entry whose name contained `build`, `dist` or `.git` (for example `.github` or `build-guide.md`).
- Mocha-style "N failing" results were not recognized as failures.
- `lean symbols <dir>` reported the number of files instead of the number of signatures.
- `lean prune` exited with code 0 when the command was killed by a signal.
- The Bash/Zsh shell hook did not work in zsh or in paths with spaces. The PowerShell hook did not work with PowerShell on macOS and Linux.

## [0.1.0] - 2026-11-25

### Added
- `lean prune`: deterministic pruning of command output (git status/diff/log, test runs, listings, JSON), with the raw output saved locally.
- `lean init`: writes the LeanToken agent directive to `CLAUDE.md`, `.cursorrules` and `AGENTS.md`.
- `lean symbols`: lightweight symbol outlines for 11 languages.
- `lean learn`: mines session transcripts for frequently read files and failing commands.
- `lean stats` and `lean statusline`: local token-savings telemetry.
- Opt-in Bash and PowerShell shell hooks.

[Unreleased]: https://github.com/arifahmedjoy/leantoken/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/arifahmedjoy/leantoken/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/arifahmedjoy/leantoken/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/arifahmedjoy/leantoken/compare/v0.5.7...v0.6.0
[0.5.7]: https://github.com/arifahmedjoy/leantoken/compare/v0.5.6...v0.5.7
[0.5.6]: https://github.com/arifahmedjoy/leantoken/compare/v0.5.5...v0.5.6
[0.5.5]: https://github.com/arifahmedjoy/leantoken/compare/v0.5.4...v0.5.5
[0.5.4]: https://github.com/arifahmedjoy/leantoken/compare/v0.5.3...v0.5.4
[0.5.3]: https://github.com/arifahmedjoy/leantoken/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/arifahmedjoy/leantoken/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/arifahmedjoy/leantoken/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/arifahmedjoy/leantoken/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/arifahmedjoy/leantoken/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/arifahmedjoy/leantoken/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/arifahmedjoy/leantoken/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/arifahmedjoy/leantoken/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/arifahmedjoy/leantoken/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/arifahmedjoy/leantoken/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/arifahmedjoy/leantoken/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/arifahmedjoy/leantoken/releases/tag/v0.1.0
