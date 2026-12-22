const fs = require('fs');
const path = require('path');
const { listTranscripts, readSession, fileReads, normalizeFile } = require('./transcripts');

const HOT_READS = 3;      // a file read this often across the scanned sessions is "hot"
const MAX_SESSIONS = 10;  // newest sessions scanned when no transcript is given
const MAP_LINES = 25;     // outline lines kept per hot file in MEMORY.md
const MAP_MIN_LINES = 150; // smaller files are cheap to read whole: no map
const MAX_HOT = 10;
const MIN_FAILS = 2;      // a command must fail this often to be worth remembering
const GUARD_SESSIONS = 30;   // newest sessions whose read-guard outcomes are measured
const GUARD_MIN_DENIES = 6;  // fewer denies are too few to judge
const GUARD_PAUSE_MS = 14 * 24 * 3600e3; // a paused guard is measured again after this long
const WORKED_MIN = 3;        // a build/test command that succeeded this often is listed
const WORKED_CMD = /\b(test|tests|build|lint|typecheck|tsc|pytest|vitest|jest|phpunit|cargo|make|composer|rspec|mvn|gradle)\b/i;

/**
 * SessionLearner: out-of-band transcript miner. Reads Claude Code's own session files
 * (~/.claude/projects/<project>/*.jsonl), finds files agents keep re-reading and commands
 * that keep failing, and writes them, with a section map per hot file, to .lean/MEMORY.md.
 * Agents read that map instead of re-reading whole files. Runs outside any agent turn.
 */
// Code and Markdown files get section maps; anything else (.env, .json, logs) could hold secrets
const MAP_EXT = /\.(js|jsx|ts|tsx|mjs|cjs|py|php|java|cs|go|rs|rb|kt|kts|swift|c|h|cc|cpp|cxx|hh|hpp|hxx|md|mdx|markdown)$/i;

/** Mask likely secrets before anything taken from a transcript is written to disk. */
function redact(text) {
  return String(text || '')
    .replace(/\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+\/=-]{8,}/gi, '$1 [REDACTED]')
    .replace(/\b([A-Za-z_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|AUTH)[A-Za-z_]*)\s*[=:]\s*("[^"]*"|'[^']*'|\S+)/gi, '$1=[REDACTED]')
    .replace(/(--?(?:password|passwd|token|secret|api-key|apikey)[= ])\S+/gi, '$1[REDACTED]')
    .replace(/(\s-p)(?!\s)\S+/g, '$1[REDACTED]')
    .replace(/:\/\/([^:\/\s@]+):[^@\s]+@/g, '://$1:[REDACTED]@')
    .replace(/\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g, '[REDACTED]');
}

/**
 * Decide the read guard's state from measured outcomes (audit().guard): each deny costs an extra API call plus the
 * outline and pays back only when the agent then reads a section. Where the measured net is negative the guard is
 * paused for GUARD_PAUSE_MS, then measured again. Returns { paused, until, denied, net }.
 */
function guardPolicy(g, prev = {}, now = Date.now()) {
  const net = Math.round(g.saved - g.cost);
  if (g.denied >= GUARD_MIN_DENIES && net < 0) return { paused: true, until: prev.paused && now < prev.until ? prev.until : now + GUARD_PAUSE_MS, denied: g.denied, net };
  if (prev.paused && now < prev.until) return { ...prev }; // measured outcomes of a paused guard are old: keep the pause until it expires
  return { paused: false, until: 0, denied: g.denied, net };
}

/** Text placed inside an inline code span: a backtick would end the span early. */
const tick = t => String(t).replace(/`/g, "'");

class SessionLearner {
  constructor(options = {}) {
    this.cwd = options.cwd || process.cwd();
    this.memoryPath = options.memoryPath || path.join(this.cwd, '.lean', 'MEMORY.md');
    this.home = options.home;
  }

  learn(transcriptPath) {
    const files = transcriptPath ? [transcriptPath] : listTranscripts(this.cwd, this.home).slice(0, MAX_SESSIONS);
    if (transcriptPath && !fs.existsSync(transcriptPath)) {
      return { success: false, message: `⚡ LeanToken Learn: transcript not found: ${transcriptPath}` };
    }
    if (!files.length) {
      return {
        success: true,
        hotFilesCount: 0,
        errorsCount: 0,
        message: '⚡ LeanToken Learn: no Claude Code sessions found for this project yet (~/.claude/projects/<project>/). Run a session, then `lean learn`.'
      };
    }

    const reads = {};
    const errors = {};
    const worked = {};
    for (const f of files) {
      const s = readSession(f);
      const calls = s.calls.length ? s.calls : this.legacyCalls(f);
      for (const c of calls) {
        for (const r of fileReads(c)) {
          const key = normalizeFile(r.file, this.cwd);
          reads[key] = (reads[key] || 0) + 1;
        }
        if (!c.isError && c.output && (c.name === 'Bash' || c.name === 'PowerShell')) {
          const cmd = redact(c.input.command || '').trim();
          if (cmd.length <= 100 && !/[\n]|&&|;|\||\[REDACTED\]/.test(cmd) && WORKED_CMD.test(cmd)) worked[cmd] = (worked[cmd] || 0) + 1;
        }
        if (c.isError && (c.name === 'Bash' || c.name === 'PowerShell')) {
          const cmd = redact((c.input.command || '').split('\n')[0]).slice(0, 100);
          const e = errors[cmd] || (errors[cmd] = { cmd, count: 0, error: '' });
          e.count++;
          e.error = (c.output || '').split('\n').find(l => l.trim() && !/^Exit code \d+$/.test(l.trim())) || '';
        }
      }
    }
    const commandErrors = Object.values(errors)
      .filter(e => e.count >= MIN_FAILS)
      .sort((a, b) => b.count - a.count)
      .map(e => ({ cmd: e.cmd, code: `${e.count}×`, error: redact(e.error).slice(0, 150) }));
    const commandsThatWorked = Object.entries(worked).filter(([, n]) => n >= WORKED_MIN).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const res = this.updateMemory(reads, commandErrors, files.length, commandsThatWorked);
    if (res.success) res.message += this.learnGuard(transcriptPath ? [transcriptPath] : listTranscripts(this.cwd, this.home).slice(0, GUARD_SESSIONS));
    return res;
  }

  /** Measure the read guard on these sessions and store its state in .lean/learned.json. Returns a message line ('' when nothing to say). */
  learnGuard(files) {
    try {
      const { audit } = require('./audit');
      const { loadLearned, saveLearned } = require('./hooks');
      const g = audit(this.cwd, { files }).guard;
      const data = loadLearned(this.cwd);
      const policy = guardPolicy(g, data.guard);
      data.guard = { ...policy, at: Date.now() };
      saveLearned(this.cwd, data);
      this.guard = policy;
      if (!g.denied && !policy.paused) return '';
      return `\n  ✓ Read guard: ${policy.paused ? `paused until ${new Date(policy.until).toISOString().slice(0, 10)}` : 'active'} (${g.denied} denies measured, net ${policy.net >= 0 ? '+' : '-'}${Math.abs(policy.net).toLocaleString()} input-equivalent tokens)`;
    } catch {
      return '';
    }
  }

  /** Older generic format: one JSON object per line with tool/name and args. */
  legacyCalls(file) {
    const calls = [];
    let text = '';
    try { text = fs.readFileSync(file, 'utf8'); } catch { return calls; }
    for (const line of text.split('\n')) {
      try {
        const e = JSON.parse(line);
        if (e.tool === 'read_file' || e.name === 'read_file') {
          const p = (e.args && e.args.Path) || (e.parameters && e.parameters.Path);
          if (p) calls.push({ name: 'Read', input: { file_path: p }, output: '', isError: false });
        }
        if (e.tool === 'run_command' && e.exitCode) {
          calls.push({ name: 'Bash', input: { command: (e.args && e.args.CommandLine) || '' }, output: (e.output || '').slice(0, 150), isError: true });
        }
      } catch {
        // skip unparseable lines
      }
    }
    return calls;
  }

  /** Section map / signatures for a hot file, or '' when it cannot be read. */
  mapFor(file) {
    try {
      const full = path.isAbsolute(file) ? file : path.join(this.cwd, file);
      // Only code and Markdown inside the project: a map of ~/.env or a generic file would copy its lines verbatim
      const rel = path.relative(this.cwd, full);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !MAP_EXT.test(full)) return '';
      if (!fs.statSync(full).isFile()) return '';
      if (fs.readFileSync(full, 'utf8').split('\n').length < MAP_MIN_LINES) return '';
      const { SymbolIndexer } = require('./symbol_indexer');
      const out = new SymbolIndexer().extract(full).output.split('\n').slice(1); // drop FILE: header
      const kept = out.slice(0, MAP_LINES);
      if (out.length > kept.length) kept.push(`  ... ${out.length - kept.length} more (lean symbols ${file})`);
      return kept.join('\n');
    } catch {
      return '';
    }
  }

  updateMemory(fileReads, commandErrors, sessions = 1, commandsThatWorked = []) {
    const hotFiles = Object.entries(fileReads)
      .filter(([_, count]) => count >= HOT_READS)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_HOT);

    let md = `# Project Memory (LeanToken)\n<!-- Written by \`lean learn\` from the last ${sessions} session(s). Re-run to refresh; edits here are overwritten. -->\n\n`;
    md += `## 1. Hot files: read a section, not the whole file\n`;
    if (hotFiles.length) {
      for (const [file, count] of hotFiles) {
        md += `- \`${file}\`: read ${count} times.\n`;
        const map = this.mapFor(file);
        if (map) md += '```\n' + map + '\n```\n';
      }
    } else {
      md += `- No file was read ${HOT_READS}+ times.\n`;
    }

    md += `\n## 2. Commands that failed\n`;
    if (commandErrors.length) {
      for (const err of commandErrors.slice(0, 8)) {
        md += `- \`${tick(err.cmd)}\` failed (${err.code})${err.error ? `, first error line: \`${tick(err.error)}\`` : ''}\n`;
      }
    } else {
      md += `- No shell command failed ${MIN_FAILS}+ times.\n`;
    }

    if (commandsThatWorked.length) {
      md += `\n## 3. Commands that worked (use these instead of guessing)\n`;
      for (const [cmd, n] of commandsThatWorked) md += `- \`${tick(cmd)}\` (succeeded ${n}×)\n`;
    }

    try {
      if (!require('./telemetry').safeDir(path.dirname(this.memoryPath), this.cwd)) throw new Error('.lean is a link');
      fs.mkdirSync(path.dirname(this.memoryPath), { recursive: true });
      fs.writeFileSync(this.memoryPath, md, 'utf8');
    } catch {
      return { success: false, hotFilesCount: hotFiles.length, errorsCount: commandErrors.length, message: `⚡ LeanToken Learn: could not write ${this.memoryPath}` };
    }

    return {
      success: true,
      hotFilesCount: hotFiles.length,
      errorsCount: commandErrors.length,
      message: `⚡ LeanToken Learn: scanned ${sessions} session(s)\n  ✓ Hot files recorded: ${hotFiles.length}\n  ✓ Failed commands recorded: ${commandErrors.length}\n  ✓ Saved to: ${path.relative(this.cwd, this.memoryPath) || this.memoryPath}`
    };
  }
}

module.exports = { SessionLearner, redact, guardPolicy };
