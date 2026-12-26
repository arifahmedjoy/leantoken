#!/usr/bin/env node

/**
 * LeanToken CLI entrypoint.
 * Modules are required inside each command: the Claude Code hook runs this file on every
 * matching shell call, so it must load only what the hook needs.
 */

if (Number(process.versions.node.split('.')[0]) < 18) {
  console.error(`LeanToken needs Node.js 18 or newer (this is ${process.versions.node}). Install a current Node.js from https://nodejs.org and run it again.`);
  process.exit(1);
}

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const isHook = args[0] === 'hook';
// A closed pipe (`lean audit | head`) is not an error
process.stdout.on('error', e => { if (e && e.code === 'EPIPE') process.exit(0); throw e; });
// Never a stack trace for people (LEAN_DEBUG=1 shows it); a hook must never fail the agent
process.on('uncaughtException', e => {
  if (isHook) process.exit(0);
  console.error(`Error: ${e && e.message ? e.message : e}`);
  if (process.env.LEAN_DEBUG) console.error(e && e.stack);
  else console.error('Run again with LEAN_DEBUG=1 for details, or report it: lean doctor --report');
  process.exit(1);
});
// `lean <cmd> --help` shows help instead of running <cmd>; prune and hook pass their arguments on untouched
const command = !['prune', 'hook'].includes(args[0]) && (args.includes('--help') || args.includes('-h')) ? 'help' : args[0];
// Colour for people at a terminal only; piped output (what agents read) stays plain
const paint = text => require('../src/core/style').make().paint(text);

function printHelp() {
  const { version } = require('../package.json');
  console.log(paint(`
⚡ LeanToken v${version} - token optimizer for AI coding agents

Quick start (in your project):
  lean init                  Set up the AI tools you use (auto-detected)
  lean doctor                Check that everything works
  lean uninstall             Remove LeanToken from every project it was set up in

Setup:
  lean init [--only=<hosts>|--all] [--no-hooks] [--dry-run] [--global] [--dedupe=project|global|keep]
                             hosts: claude,agents,gemini,copilot,cursor,windsurf,cline,junie
                             --dedupe: when ./CLAUDE.md and ~/.claude/CLAUDE.md both hold the directive
                             (Claude Code loads both), remove it from one; a terminal asks, nothing changes unasked
                             aliases: codex,opencode (agents), antigravity (gemini), vscode (copilot)
  lean init --skip=<hosts>|none
                             Leave detected tools out for this project (remembered; none undoes it). A terminal
                             asks about newly detected tools; a tool found only by its home folder is flagged
  lean init --bash-guard=on|off
                             Opt-in: a lone cat <file> of a large file is answered once with its outline
                             (like the Read guard); lean audit scores it
  lean init --global         Also runs lean trim in a terminal
  lean init --global --context-cap=<tokens|off>
                             Opt-in: Claude Code compacts at <tokens> (e.g. 200000) instead of near
                             the model's full window (sets CLAUDE_CODE_AUTO_COMPACT_WINDOW)
  lean remove [--only=<hosts>] [--purge] [--global]
                             Undo init in this project; --purge also deletes .lean/
  lean uninstall [--purge]   Undo init everywhere, then prints the command to remove the CLI
  lean trim [--disable=<plugin-id,...>]
                             Lists enabled plugins, MCP servers (connectors included) and agent types with no
                             use in your newest sessions
                             (they add listings to every session's starting context). A terminal asks
                             which plugins to disable; nothing changes unasked; one settings backup is kept
  lean doctor [--fix] [--json]
                             Diagnose Node, PATH, directives, hooks (with a live test run) and project
                             state; --fix runs the suggested lean commands, then checks again
  lean doctor --report [--json] [--out=<file>]
                             A report safe to post in a public issue: versions, OS, check results,
                             counters. Paths, user/host/project names and e-mails are masked

Daily use:
  lean prune <command...>    Run a command and prune its output (raw log kept in .lean/logs/)
  lean read <file[:name|:from-to]>...
                             Several outlines in one call; with :name or :from-to, only those lines
  lean symbols <file|dir>    Signatures (code) or headings (Markdown), each with its line range
  lean outline <file|dir>    Same as symbols
  lean learn [transcript]    Map hot files and failing commands from Claude Code sessions into .lean/MEMORY.md
                             (the Claude Code hook also refreshes it at session start)
  lean audit [--sessions=N] [--since=YYYY-MM-DD] [--json] [--fail-on=name=max,...]
                             Measure real sessions: starting context (unused MCP servers and agents), pruning,
                             reads, subagents, tasks. --fail-on exits 1 above a limit (start-context, avg-context,
                             whole-reads, rewrite-share, unused-listing)
  lean audit --all           One row per Claude Code project on this machine: cost, start context, shell, cache rewrites
  lean stats | statusline    Measured pruning counters for this project
  lean --version | help

Errors show a message only; LEAN_DEBUG=1 adds the stack trace.
Colour: on in a terminal only; NO_COLOR=1 or --no-color turns it off, FORCE_COLOR=1 forces it.
`));
}

const COMMANDS = ['init', 'trim', 'remove', 'uninstall', 'doctor', 'prune', 'hook', 'read', 'symbols', 'outline', 'learn', 'audit', 'stats', 'statusline', 'help', '--help', '-h', '--version', '-v'];
const FLAGS = {
  init: ['--only', '--all', '--no-hooks', '--dry-run', '--global', '-g', '--context-cap', '--dedupe', '--bash-guard', '--skip'],
  trim: ['--disable'],
  remove: ['--only', '--purge', '--global', '-g'],
  uninstall: ['--purge'],
  doctor: ['--fix', '--json', '--report', '--out'],
  audit: ['--sessions', '--all', '--json', '--since', '--fail-on']
};
const GLOBAL_FLAGS = ['--no-color', '--help', '-h'];

function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** Warn (on stderr, never fatal) about options a command does not know: a typo must not pass silently. */
function warnUnknownFlags(cmd) {
  const known = FLAGS[cmd];
  if (!known) return;
  for (const a of args.slice(1)) {
    if (!a.startsWith('-')) continue;
    const name = a.split('=')[0];
    if (known.includes(name) || GLOBAL_FLAGS.includes(name)) continue;
    const near = known.filter(k => editDistance(k, name) <= 2)[0];
    console.error(`Warning: lean ${cmd} does not know the option ${name}${near ? ` (did you mean ${near}?)` : ''}; it is ignored. See: lean help`);
  }
}

function parseOnly() {
  const onlyArg = args.find(a => a.startsWith('--only='));
  return onlyArg ? onlyArg.slice('--only='.length).split(',').map(s => s.trim()).filter(Boolean) : null;
}

if (command && !COMMANDS.includes(command)) {
  const near = COMMANDS.filter(c => !c.startsWith('-') && editDistance(c, command) <= 2)[0];
  console.error(`Error: unknown command '${command}'${near ? ` (did you mean 'lean ${near}'?)` : ''}. Run 'lean help' for the list.`);
  process.exit(1);
}
warnUnknownFlags(command);

switch (command) {
  case 'init': {
    const isGlobal = args.includes('--global') || args.includes('-g');
    const dryRun = args.includes('--dry-run');
    const { CognitiveShaper } = require('../src/core/rules');
    const shaper = new CognitiveShaper();
    const bg = (args.find(a => a.startsWith('--bash-guard=')) || '').split('=')[1];
    if (bg && !['on', 'off'].includes(bg)) { console.error('Error: --bash-guard takes on or off.'); process.exit(1); }
    const dedupeArg = (args.find(a => a.startsWith('--dedupe=')) || '').split('=')[1];
    if (dedupeArg && !['project', 'global', 'keep'].includes(dedupeArg)) { console.error('Error: --dedupe takes project, global or keep.'); process.exit(1); }
    const interactive = !dedupeArg && !dryRun && !isGlobal && process.stdin.isTTY && process.stdout.isTTY;
    const skipArg = (args.find(a => a.startsWith('--skip=')) || '').split('=')[1];
    const toSkip = skipArg === undefined ? undefined : skipArg === 'none' ? [] : skipArg.split(',').filter(Boolean);
    const runInit = (skip, reviewed) => {
      const result = shaper.init({ global: isGlobal, dryRun, only: parseOnly(), all: args.includes('--all'), hooks: !args.includes('--no-hooks'),
        contextCap: (args.find(a => a.startsWith('--context-cap=')) || '').split('=')[1], bashGuard: (args.find(a => a.startsWith('--bash-guard=')) || '').split('=')[1], skip, reviewed, dedupe: interactive ? 'ask' : dedupeArg });
      if (!result.success) process.exitCode = 1;
      else if (!isGlobal && !dryRun) require('../src/core/lifecycle').trackProject(process.cwd()); // so `lean uninstall` can find it
      console.log(paint(result.message));
      if (isGlobal && !dryRun && result.success && process.stdin.isTTY && process.stdout.isTTY) {
        // User-wide setup: also show unused plugins/MCP servers (read-only scan) and let the user choose what to disable
        require('child_process').spawnSync(process.execPath, [__filename, 'trim'], { stdio: 'inherit' });
      }
      const overlap = interactive && result.success && shaper.loadChoices(process.cwd()).dedupe !== 'keep' ? shaper.detectOverlap() : null;
      if (overlap) {
        // Detected first, changed only on the user's answer; Enter keeps both files as they are
        shaper.askDedupe(overlap).then(scope => {
          if (!scope) shaper.saveChoices(process.cwd(), { ...shaper.loadChoices(process.cwd()), dedupe: 'keep' });
          console.log(scope ? (shaper.dedupe(scope, overlap) ? `Removed from the ${scope} file.` : 'Could not remove it.') : 'Kept both.');
        });
      }
    };
    // Tools found by auto-detection are confirmed with the user once per project (terminal only); a tool found only by
    // its home folder is the weak case. Scripts keep the old behaviour and get a notice with the --skip flag instead.
    const askHosts = toSkip === undefined && !dryRun && !isGlobal && !parseOnly() && !args.includes('--all') && process.stdin.isTTY && process.stdout.isTTY;
    const pending = askHosts ? shaper.pendingHosts(process.cwd(), require('os').homedir()) : [];
    if (pending.length) shaper.askHosts(pending).then(left => runInit([...shaper.loadChoices(process.cwd()).skip, ...left], pending.map(([k]) => k)));
    else runInit(toSkip);
    break;
  }

  case 'remove': {
    const isGlobal = args.includes('--global') || args.includes('-g');
    const only = parseOnly();
    const { CognitiveShaper } = require('../src/core/rules');
    const result = new CognitiveShaper().remove({ global: isGlobal, only, purge: args.includes('--purge') });
    if (!result.success) process.exitCode = 1;
    else if (!isGlobal && !only) require('../src/core/lifecycle').untrackProject(process.cwd());
    console.log(paint(result.message));
    break;
  }

  case 'uninstall': {
    console.log(paint(require('../src/core/lifecycle').uninstall({ purge: args.includes('--purge') }).message));
    break;
  }

  case 'trim': {
    const trim = require('../src/core/trim');
    const r = trim.detectUnused();
    const out = [`Scanned ${r.sessions} newest session(s) across projects: ${r.plugins} enabled plugin(s), ${r.servers} user-level MCP server(s).`];
    out.push(r.unusedPlugins.length ? `No use seen for ${r.unusedPlugins.length} plugin(s):\n${r.unusedPlugins.map((id, i) => `  [${i + 1}] ${id}`).join('\n')}` : 'Every enabled plugin shows use.');
    if (r.unusedServers.length) out.push(`No use seen for MCP server(s): ${r.unusedServers.join(', ')} (change those with: claude mcp remove <name>)`);
    out.push('Hook-only and language-server plugins leave no trace by name, so review the list before disabling.');
    const flag = (args.find(a => a.startsWith('--disable=')) || '').split('=')[1];
    const done = ids => console.log(ids.length ? `Disabled: ${ids.join(', ')} (backup: ~/.claude/settings.json.leantoken.bak; restart Claude Code to apply)` : 'Nothing changed.');
    const li = r.listing;
    if (li) {
      const idle = li.servers.filter(x => !x.used);
      if (idle.length) out.push(`Loaded into the newest session and never called: ${idle.length} MCP server(s), ~${li.unusedServerTokens.toLocaleString()} tokens (estimated):\n${idle.map(x => `  ~${String(x.tokens).padStart(6)} tok  ${x.server} (${x.remove})`).join('\n')}`);
      if (li.agents.unused) out.push(`Agent types never called: ${li.agents.unused} of ${li.agents.types}, ~${li.agents.unusedTokens.toLocaleString()} tokens (remove the plugin or the files in ~/.claude/agents that add them).`);
    }
    console.log(paint(out.join('\n')));
    if (flag) done(trim.disablePlugins(flag.split(',').filter(Boolean)));
    else if (r.unusedPlugins.length && process.stdin.isTTY && process.stdout.isTTY) {
      const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
      rl.question('Disable which? numbers separated by commas, Enter for none: ', answer => {
        rl.close();
        done(trim.disablePlugins(answer.split(',').map(n => r.unusedPlugins[Number(n.trim()) - 1]).filter(Boolean)));
      });
    }
    break;
  }

  case 'doctor': {
    const { doctor } = require('../src/core/lifecycle');
    let result = doctor();
    if (args.includes('--report')) {
      const { buildReport } = require('../src/core/report');
      const report = buildReport(process.cwd(), { result });
      const text = args.includes('--json') ? JSON.stringify(report.data, null, 2) : report.markdown;
      const outArg = args.find(a => a.startsWith('--out='));
      if (outArg) {
        const file = path.resolve(outArg.slice('--out='.length));
        try {
          fs.writeFileSync(file, text + '\n');
          console.log(paint(`⚡ LeanToken doctor report written to ${file}\n  Read it, then post it in a new issue: ${require('../src/core/report').ISSUES_URL}`));
        } catch (e) {
          console.error(`Error: cannot write ${file}: ${e.code || e.message}`);
          process.exitCode = 1;
        }
      } else console.log(text);
      if (!result.success) process.exitCode = 1;
      break;
    }
    if (args.includes('--fix')) {
      // Run each distinct `lean ...` fix once (in this same install), then check again
      const fixes = [...new Set(result.checks.filter(c => c.level !== 'ok' && c.fix).map(c => c.fix))];
      // Only these lean commands: a fix is derived from check text, so it must never reach `lean prune` or `lean hook`
      const runnable = fixes.filter(f => ['lean init', 'lean init --global', 'lean learn'].includes(f));
      if (!runnable.length) console.log(paint(fixes.length ? '⚡ LeanToken doctor --fix: nothing it can run itself' : '⚡ LeanToken doctor --fix: nothing to fix'));
      for (const f of runnable) {
        console.log(paint(`\n⚡ LeanToken doctor --fix: running ${f}`));
        const r = require('child_process').spawnSync(process.execPath, [__filename, ...f.split(/\s+/).slice(1)], { stdio: 'inherit' });
        if (r.status !== 0) console.log(paint(`  ✗ ${f} exited with ${r.status}`));
      }
      for (const f of fixes.filter(x => !runnable.includes(x))) console.log(paint(`  ! Run this yourself: ${f}`));
      if (runnable.length) { console.log(''); result = doctor(); }
    }
    if (!result.success) process.exitCode = 1;
    if (args.includes('--json')) console.log(JSON.stringify({ success: result.success, summary: result.summary, checks: result.checks }, null, 2));
    else console.log(paint(result.message));
    break;
  }

  case 'prune': {
    if (args.length < 2) {
      console.error('Error: specify a command to prune (e.g. lean prune git status)');
      process.exit(1);
    }
    const { CommandPruner } = require('../src/core/pruner');
    const { Telemetry } = require('../src/core/telemetry');
    const { spawnSync } = require('child_process');
    const targetCmd = args.slice(1);
    const pruner = new CommandPruner();
    
    // Execute target command synchronously with high precision
    const start = process.hrtime.bigint();
    // The shell gets one string: quote arguments it would split or interpret.
    // A single argument is a whole command line and is passed as it is.
    // On Windows a real .exe takes the arguments directly, with no cmd.exe to expand them.
    // cmd.exe is still needed for .cmd/.bat shims and builtins.
    const win = process.platform === 'win32';
    const findExe = name => {
      const exts = path.extname(name) ? [''] : (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';');
      const dirs = /[\\/]/.test(name) ? [''] : ['.', ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)];
      for (const dir of dirs) {
        for (const ext of exts) {
          const file = path.resolve(dir, name + ext);
          try { if (fs.statSync(file).isFile()) return /\.(exe|com)$/i.test(file) ? file : null; } catch { /* next */ }
        }
      }
      return null;
    };
    const exe = win && targetCmd.length > 1 ? findExe(targetCmd[0]) : null;
    if (win && !exe && targetCmd.length > 1 && targetCmd.some(a => /[\r\n]/.test(a))) {
      console.error('Error: cmd.exe cannot pass an argument containing a line break');
      process.exit(1);
    }
    // %%cd:~,% is a literal % to cmd.exe: no variable is expanded from an argument
    const quote = a => (win
      ? (/^[\w@+=:,./\\-]+$/.test(a) ? a : `"${a.replace(/(\\*)"/g, '$1$1""').replace(/(\\+)$/, '$1$1').replace(/%/g, '%%cd:~,%')}"`)
      : (/^[\w@%+=:,./\\-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`));
    const options = { encoding: 'utf-8', maxBuffer: 50 * 1024 * 1024 };
    const proc = exe
      ? spawnSync(exe, targetCmd.slice(1), options)
      : spawnSync(targetCmd.length === 1 ? targetCmd[0] : targetCmd.map(quote).join(' '), { ...options, shell: true });
    const execDurationMs = Number(process.hrtime.bigint() - start) / 1e6;

    const rawOutput = (proc.stdout || '') + (proc.stderr || '');
    const cmdStr = targetCmd.join(' ');
    
    // Prune output
    const pruneRes = pruner.prune(cmdStr, rawOutput, { failed: proc.status !== 0 });

    // Save telemetry
    if (pruneRes.savedTokens > 0) Telemetry.recordPrune({
      route: pruneRes.route,
      cwd: process.cwd(),
      rawTokens: pruneRes.rawTokens,
      prunedTokens: pruneRes.prunedTokens,
      savedTokens: pruneRes.savedTokens,
      latencyMs: pruneRes.pruneDurationMs
    });

    // Output to stdout
    process.stdout.write(pruneRes.pruned);

    // Append summary footer
    if (pruneRes.savedTokens > 0) {
      process.stdout.write(`\n[LeanToken: pruned ${pruneRes.linesSaved} lines (-${pruneRes.savedPct}% tokens in ${pruneRes.pruneDurationMs.toFixed(2)}ms) | Raw: ${pruneRes.spoolPath || "not saved"}]\n`);
    }

    process.exit(proc.status ?? 1); // killed by a signal or failed to start: report failure
    break;
  }

  case 'hook': {
    // Called by agent hosts (e.g. Claude Code PostToolUse). Always exits 0: a hook must never block the agent.
    if (args[1] === 'claude') {
      try {
        const hooks = require('../src/core/hooks');
        const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
        const event = payload && payload.hook_event_name;
        const out = event === 'PreToolUse' ? hooks.claudePreToolUse(payload)
          : event === 'SessionStart' ? (hooks.claudeSessionStart(payload), null)
            : hooks.claudePostToolUse(payload);
        if (out) process.stdout.write(JSON.stringify(out));
      } catch {
        // fail-open
      }
    }
    process.exit(0);
    break;
  }

  case 'read': {
    const targets = args.slice(1).filter(a => !a.startsWith('--'));
    if (!targets.length) {
      console.error('Error: specify files (e.g. lean read src/a.js src/b.js:funcName src/c.js:40-80)');
      process.exit(1);
    }
    const r = require('../src/core/reader').read(targets);
    console.log(r.output);
    if (r.failed) process.exitCode = 1;
    break;
  }

  case 'symbols':
  case 'outline': {
    const { SymbolIndexer } = require('../src/core/symbol_indexer');
    const targetPath = args[1];
    if (!targetPath) {
      console.error('Error: specify file or directory (e.g. lean symbols src/index.js)');
      process.exit(1);
    }
    try {
      const indexer = new SymbolIndexer();
      const res = indexer.extract(targetPath);
      console.log(res.output);
      console.log(`\n[LeanToken Symbols: ${res.symbolCount} signatures | ${res.tokens} tokens (saved ${res.savedPct}% vs full source)]`);
    } catch (err) {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    }
    break;
  }

  case 'learn': {
    const transcriptPath = args[1];
    const { SessionLearner } = require('../src/core/learner');
    const res = new SessionLearner().learn(transcriptPath);
    if (!res.success) process.exitCode = 1;
    console.log(paint(res.message));
    break;
  }

  case 'audit': {
    const { audit, format, auditAll, formatAll } = require('../src/core/audit');
    const n = Number((args.find(a => a.startsWith('--sessions=')) || '').split('=')[1]) || 20;
    const sinceArg = (args.find(a => a.startsWith('--since=')) || '').split('=')[1];
    let since = 0;
    if (args.some(a => a.startsWith('--since='))) {
      since = /^\d{4}-\d{2}-\d{2}$/.test(sinceArg || '') ? Date.parse(`${sinceArg}T00:00:00`) : NaN;
      if (Number.isNaN(since)) { console.error('Error: --since needs a date as YYYY-MM-DD (for example --since=2026-12-01)'); process.exit(1); }
    }
    if (args.includes('--all')) {
      const all = auditAll({ sessions: n, since });
      console.log(args.includes('--json') ? JSON.stringify(all, null, 2) : paint(formatAll(all)));
      break;
    }
    const report = audit(process.cwd(), { sessions: n, since });
    const failOn = (args.find(a => a.startsWith('--fail-on=')) || '').slice('--fail-on='.length);
    let checks = null;
    try {
      if (failOn) checks = require('../src/core/audit').checkThresholds(report, failOn);
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    if (args.includes('--json')) console.log(JSON.stringify(checks ? { ...report, thresholds: checks } : report, null, 2));
    else {
      console.log(paint(format(report)));
      for (const c of checks || []) console.log(paint(`  ${c.ok ? '✓' : '✗'} ${c.name} ${c.value} (limit ${c.max})`));
    }
    if (checks && checks.some(c => !c.ok)) process.exitCode = 1;
    break;
  }

  case 'stats': {
    const { Telemetry } = require('../src/core/telemetry');
    const stats = Telemetry.getStats();
    console.log(paint(stats.formatted));
    break;
  }

  case 'statusline': {
    // Claude Code pipes a JSON payload on stdin; a TTY or silence falls back to the counters
    const { Telemetry } = require('../src/core/telemetry');
    Telemetry.readStdin(200)
      .then(input => console.log(Telemetry.statusline(input)))
      .catch(() => console.log(Telemetry.getStats().statusline));
    break;
  }

  case '--version':
  case '-v': {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
    console.log(`LeanToken v${pkg.version}`);
    break;
  }

  case 'help':
  case '--help':
  case '-h':
  default: {
    printHelp();
    break;
  }
}
