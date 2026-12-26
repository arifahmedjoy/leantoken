const path = require('path');
const { listTranscripts, readSession, rereads, fileReads, normalizeFile, projectsRoot, subagentFiles, subagentUsage } = require('./transcripts');
const { newestListings, scanUsage, summarize } = require('./context');
const { recentTranscripts } = require('./trim');
const { normalizeCommand, AUTO_ROUTES } = require('./hooks');
const { CommandPruner } = require('./pruner');

const tok = s => Math.ceil((s || '').length / 3.8); // same estimate as the pruner
// Only the hook's own footer at the very end of an output (not footer text quoted in source or logs)
const FOOTER = /\[LeanToken: -(\d+)% tokens \| full output: [^\]\n]+\]\s*$/;
const BIG = 400; // the hook's MIN_RAW_CHARS
const MCP_NOTE = /^\[LeanToken: -(\d+)% tokens, no data dropped:/; // compact.js's note
const LARGE_READ = 8000; // a whole-file read above this many characters should have been a section read
const CTX_THRESHOLDS = [150000, 200000, 400000];
const CTX_CAPS = [150000, 200000];
const COST = { write: 1.25, read: 0.1, output: 5 }; // price relative to uncached input, as in ROADMAP.md
const GUARD_DENY = /LeanToken: .* is (\d+) lines \(~([\d.]+)(k?) tokens/; // the read guard's deny reason (hooks.js)
const MISS_MIN_CONTEXT = 30000;
const inputEquivalent = u => u.input + u.cacheWrite * COST.write + u.cacheRead * COST.read + u.output * COST.output;

/** What a tool call acted on, for the report: file, command or pattern (80 chars). */
function callTarget(c) {
  const i = c.input || {};
  const v = i.file_path || i.command || i.pattern || i.url || i.query || i.path || i.description || '';
  const one = String(v).replace(/\s+/g, ' ').trim();
  return one.length > 80 ? `${one.slice(0, 77)}...` : one;
}

/**
 * What this machine loads into every session's starting context, read from its own files: the memory files
 * (token estimate), enabled plugins and user-level MCP servers (counts only: their listings are not measurable here).
 */
function startingSources(cwd, home = require('os').homedir()) {
  const fs = require('fs');
  const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
  const memory = [path.join(home, '.claude', 'CLAUDE.md'), path.join(cwd, 'CLAUDE.md')]
    .map(f => { try { return { file: f, tokens: tok(fs.readFileSync(f, 'utf8')) }; } catch { return null; } }).filter(Boolean);
  const plugins = Object.values(readJson(path.join(home, '.claude', 'settings.json')).enabledPlugins || {}).filter(Boolean).length;
  const mcp = Object.keys(readJson(path.join(home, '.claude.json')).mcpServers || {}).length;
  return { memory, plugins, mcp };
}

/** True when this project or the user-wide Claude Code file already carries the current directive. */
function directiveCurrent(cwd) {
  const fs = require('fs');
  const os = require('os');
  const { DIRECTIVE_VERSION } = require('./rules');
  const mark = `Unified Agent Directive (v${DIRECTIVE_VERSION})`;
  return [path.join(cwd, 'CLAUDE.md'), path.join(cwd, 'AGENTS.md'), path.join(os.homedir(), '.claude', 'CLAUDE.md')]
    .some(f => { try { return fs.readFileSync(f, 'utf8').includes(mark); } catch { return false; } });
}

/**
 * Score one read-guard deny. The deny costs an extra API call (it must answer the agent) plus the outline it sends;
 * it saves tokens only when the agent then reads a section or never reads the file again.
 */
function guardOutcome(g, s, c, lines, fileTokens) {
  // The denied call is a Read, or (opt-in Bash guard) a lone `cat <file>`; the follow-up may use either tool
  const { catTarget } = require('./hooks');
  const norm = f => String(f || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const file = norm(c.name === 'Bash' ? catTarget(c.input.command) : c.input.file_path);
  const same = f => { const g = norm(f); return !!g && !!file && (g.endsWith(file) || file.endsWith(g)); };
  const next = s.calls.slice(s.calls.indexOf(c) + 1).find(x => (x.name === 'Read' && same(x.input.file_path)) || (x.name === 'Bash' && file && norm(x.input.command).includes(file)));
  const held = n => COST.write + COST.read * n; // one write, then re-read by every later call
  g.denied++;
  g.fileTokens += fileTokens;
  g.cost += (s.cacheReads[c.apiIndex] || 0) * COST.read + tok(c.output) * held(rereads(s, c));
  if (!next) { g.none++; g.saved += fileTokens * held(rereads(s, c)); return; }
  if (next.name === 'Bash') { // cat again = needed whole; sed/head/tail = a range
    if (catTarget(next.input.command)) { g.whole++; return; }
    g.range++;
    g.saved += Math.max(0, fileTokens - tok(next.output)) * held(rereads(s, next));
    return;
  }
  const { offset, limit } = next.input;
  if (offset == null && limit == null) { g.whole++; return; }
  if (Number(offset || 0) <= 1 && (limit || lines) / lines >= 0.7) { g.nearWhole++; return; }
  g.range++;
  g.saved += Math.max(0, fileTokens - tok(next.output)) * held(rereads(s, next));
}

/**
 * Audit Claude Code sessions for one project, from the transcripts Claude Code keeps.
 * Everything is measured from the transcripts; token counts use the pruner's ~3.8 chars/token estimate.
 */
function audit(cwd = process.cwd(), options = {}) {
  const files = options.files || listTranscripts(cwd, options.home, options.since || 0).slice(0, options.sessions || 20);
  const route = new CommandPruner({ logDir: path.join(cwd, '.lean', 'logs') });
  const r = {
    sessions: 0, first: null, last: null, compactions: 0,
    usage: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 },
    toolCalls: 0, shellCalls: 0, shellTokens: 0,
    mcp: { calls: 0, tokens: 0, compacted: 0, savedTokens: 0 },
    pruned: { count: 0, sentTokens: 0, savedTokens: 0, byRoute: {} },
    skipped: {}, // reason -> { count, tokens }
    reads: { total: 0, tokens: 0, repeated: 0, repeatedTokens: 0, wholeLarge: 0, wholeLargeTokens: 0, files: {} },
    errors: 0,
    // Every API call re-reads the whole context: sizes and cache reads are measured API usage
    context: {
      calls: 0, avg: 0, max: 0, cacheRead: 0,
      shareAbove: Object.fromEntries(CTX_THRESHOLDS.map(t => [t, 0])),
      capSavings: Object.fromEntries(CTX_CAPS.map(t => [t, 0])),
      topSessions: [],
      start: 0 // median context of each session's first API call: instructions and tool listings
    },
    // Tool output weighted by re-reads: tokens × later API calls in the same compaction epoch
    toolCost: { byTool: {}, top: [] },
    // Cache rewrites in the middle of a session (most of the context written again instead of read), by idle time before the call
    cacheMiss: { calls: 0, written: 0, extra: 0, idle: { over60: 0, mid: 0, under5: 0 } },
    // What the agent did after the read guard answered a whole-file read with an outline
    guard: { denied: 0, fileTokens: 0, whole: 0, nearWhole: 0, range: 0, none: 0, cost: 0, saved: 0 },
    // Subagents run their own API calls, outside every total above
    subagents: { files: 0, calls: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, cost: 0 },
    // One task per typed prompt: the API calls until the next one
    tasks: { count: 0, medianCost: 0, top3Share: 0 },
    // History written again after more than an hour idle, beyond what a new session would have written
    idleRewrite: { calls: 0, tokens: 0, extra: 0 },
    leanRead: { calls: 0, tokens: 0 },
    listing: null // what fills the starting context (context.js)
  };
  const taskCosts = [];
  const seenSub = new Set();
  const ctxSum = { total: 0, above: Object.fromEntries(CTX_THRESHOLDS.map(t => [t, 0])), capped: Object.fromEntries(CTX_CAPS.map(t => [t, 0])) };
  const sessionsCtx = [];
  const starts = [];
  const skip = (reason, t) => { const s = r.skipped[reason] || (r.skipped[reason] = { count: 0, tokens: 0 }); s.count++; s.tokens += t; };

  for (const file of files) {
    const s = readSession(file);
    if (!s.calls.length && !s.first) continue;
    r.sessions++;
    r.compactions += s.compactions;
    if (s.first && (!r.first || s.first < r.first)) r.first = s.first;
    if (s.last && (!r.last || s.last > r.last)) r.last = s.last;
    for (const k of Object.keys(r.usage)) r.usage[k] += s.usage[k];
    r.toolCalls += s.calls.length;
    let sRead = 0;
    let sMax = 0;
    if (s.contexts.length) starts.push(s.contexts[0]);
    for (const sub of subagentFiles(file)) {
      const u = subagentUsage(sub, seenSub);
      if (!u.calls) continue;
      r.subagents.files++;
      for (const k of ['calls', 'input', 'cacheWrite', 'cacheRead', 'output']) r.subagents[k] += u[k];
    }
    s.promptStarts.forEach((from, i) => {
      const to = s.promptStarts[i + 1] ?? s.contexts.length;
      let cost = 0;
      for (let j = from; j < to; j++) {
        cost += s.cacheReads[j] * COST.read + s.cacheWrites[j] * COST.write + s.outputs[j] * COST.output +
          (s.contexts[j] - s.cacheReads[j] - s.cacheWrites[j]);
      }
      if (to > from) taskCosts.push(cost);
    });
    const epochFirst = new Set([0, ...s.epochStarts]); // first call of a session or after a compaction: the write is expected
    s.contexts.forEach((ctx, i) => {
      const cr = s.cacheReads[i];
      const cw = s.cacheWrites[i];
      if (!epochFirst.has(i) && ctx > MISS_MIN_CONTEXT && cw > ctx / 2) {
        const m = r.cacheMiss;
        const idle = (s.times[i] - s.times[i - 1]) / 60000;
        m.calls++;
        m.written += cw;
        m.extra += cw * (COST.write - COST.read);
        m.idle[idle > 60 ? 'over60' : idle >= 5 ? 'mid' : 'under5']++;
        if (idle > 60) {
          const excess = Math.max(0, cw - s.contexts[0]);
          r.idleRewrite.calls++;
          r.idleRewrite.tokens += excess;
          r.idleRewrite.extra += excess * COST.write;
        }
      }
      r.context.calls++;
      ctxSum.total += ctx;
      r.context.cacheRead += cr;
      sRead += cr;
      sMax = Math.max(sMax, ctx);
      for (const t of CTX_THRESHOLDS) if (ctx > t) ctxSum.above[t] += cr;
      for (const cap of CTX_CAPS) ctxSum.capped[cap] += Math.min(cr, Math.max(0, ctx - cap));
    });
    r.context.max = Math.max(r.context.max, sMax);
    sessionsCtx.push({ id: s.id, calls: s.contexts.length, cacheRead: sRead, maxContext: sMax });
    const seen = new Map(); // file -> compaction count at last read

    for (const c of s.calls) {
      if (c.isError) r.errors++;
      const t = tok(c.output);
      const rr = rereads(s, c);
      const deny = c.name === 'Read' || c.name === 'Bash' ? GUARD_DENY.exec(c.output) : null;
      if (deny) guardOutcome(r.guard, s, c, Number(deny[1]), Math.round(Number(deny[2]) * (deny[3] ? 1000 : 1)));
      const bt = r.toolCost.byTool[c.name] || (r.toolCost.byTool[c.name] = { calls: 0, tokens: 0, weighted: 0 });
      bt.calls++;
      bt.tokens += t;
      bt.weighted += t * rr;
      if (t * rr > 0) {
        r.toolCost.top.push({ tool: c.name, what: callTarget(c), tokens: t, rereads: rr, weighted: t * rr });
        r.toolCost.top.sort((a, b) => b.weighted - a.weighted);
        r.toolCost.top.length = Math.min(r.toolCost.top.length, 5);
      }

      // File reads (Read tool or cat/sed/head in a shell)
      for (const fr of fileReads(c)) {
        const f = normalizeFile(fr.file, cwd);
        const e = r.reads.files[f] || (r.reads.files[f] = { reads: 0, maxPerSession: 0, tokens: 0, _s: {} });
        e.reads++;
        e._s[s.id] = (e._s[s.id] || 0) + 1;
        e.maxPerSession = Math.max(e.maxPerSession, e._s[s.id]);
        r.reads.total++;
      }
      const reads = fileReads(c);
      if (reads.length) {
        r.reads.tokens += t;
        for (const fr of reads) r.reads.files[normalizeFile(fr.file, cwd)].tokens += Math.round(t / reads.length);
        const key = `${c.name}:${JSON.stringify(c.input)}`; // identical read; a different line range is not a repeat
        if (seen.has(key) && seen.get(key) === c.compactionsBefore) { r.reads.repeated++; r.reads.repeatedTokens += t; }
        seen.set(key, c.compactionsBefore);
        if (reads.some(x => x.whole) && c.output.length > LARGE_READ) { r.reads.wholeLarge++; r.reads.wholeLargeTokens += t; }
      }

      if (c.name.startsWith('mcp__')) {
        r.mcp.calls++;
        r.mcp.tokens += t;
        const note = MCP_NOTE.exec(c.output);
        if (note && Number(note[1]) < 100) {
          r.mcp.compacted++;
          r.mcp.savedTokens += Math.round(t / (1 - Number(note[1]) / 100)) - t;
        }
      }
      if (c.name !== 'Bash' && c.name !== 'PowerShell') continue;
      r.shellCalls++;
      r.shellTokens += t;
      if (/(^|[;&|]\s*)lean(\.js)?\s+read\s/.test(c.input.command || '')) { r.leanRead.calls++; r.leanRead.tokens += t; }
      const footer = FOOTER.exec(c.output);
      if (footer) {
        const pct = Number(footer[1]) / 100;
        const raw = pct < 1 ? Math.round(t / (1 - pct)) : t;
        r.pruned.count++;
        r.pruned.sentTokens += t;
        r.pruned.savedTokens += raw - t;
        const k = route.route(normalizeCommand(c.input.command) || '', '');
        r.pruned.byRoute[k] = (r.pruned.byRoute[k] || 0) + (raw - t);
        continue;
      }
      if (c.output.length < BIG) { skip('small output (<400 chars)', t); continue; }
      const cmd = normalizeCommand(c.input.command);
      if (!cmd) { skip('compound command (pipes, ;, &&)', t); continue; }
      const k = route.route(cmd, c.output);
      if (!AUTO_ROUTES.has(k)) { skip(`content output (${k}): left verbatim on purpose`, t); continue; }
      skip(`prunable (${k}) but not pruned: hook filter, back-off or <20 tokens to save`, t);
    }
  }

  for (const e of Object.values(r.reads.files)) delete e._s;
  const cr = r.context.cacheRead;
  r.context.start = starts.sort((a, b) => a - b)[Math.floor(starts.length / 2)] || 0;
  r.context.avg = r.context.calls ? Math.round(ctxSum.total / r.context.calls) : 0;
  for (const t of CTX_THRESHOLDS) r.context.shareAbove[t] = cr ? ctxSum.above[t] / cr : 0;
  for (const cap of CTX_CAPS) r.context.capSavings[cap] = cr ? ctxSum.capped[cap] / cr : 0;
  r.context.topSessions = sessionsCtx.filter(x => x.calls).sort((a, b) => b.cacheRead - a.cacheRead).slice(0, 3);
  r.subagents.cost = inputEquivalent(r.subagents);
  if (taskCosts.length) {
    taskCosts.sort((a, b) => b - a);
    const total = taskCosts.reduce((a, b) => a + b, 0);
    r.tasks = { count: taskCosts.length, medianCost: taskCosts[Math.floor(taskCosts.length / 2)], top3Share: total ? taskCosts.slice(0, 3).reduce((a, b) => a + b, 0) / total : 0 };
  }
  // Skipped for --all rows: it reads many files
  if (options.listing !== false) {
    const listings = newestListings(files);
    if (listings) {
      const recent = recentTranscripts(options.home);
      const seen = recent.concat(...recent.map(subagentFiles), files);
      r.listing = summarize(listings, scanUsage([...new Set(seen)]));
    }
  }
  return r;
}

// Metrics for `lean audit --fail-on=name=max`: fail a script or CI job when a number goes above its limit
const METRICS = {
  'start-context': r => r.context.start,
  'avg-context': r => r.context.avg,
  'whole-reads': r => r.reads.wholeLarge,
  'rewrite-share': r => { const eq = inputEquivalent(r.usage); return eq ? (r.cacheMiss.extra / eq) * 100 : 0; },
  'unused-listing': r => (r.listing ? r.listing.unusedServerTokens + r.listing.agents.unusedTokens : 0)
};

/** Parse "name=max,..." and check it against a report. Throws on a bad name or number. */
function checkThresholds(report, spec) {
  return String(spec).split(',').filter(Boolean).map(part => {
    const [name, raw] = part.split('=');
    const max = Number(raw);
    if (!METRICS[name] || raw === undefined || raw === '' || !Number.isFinite(max)) throw new Error(`--fail-on takes name=number with a name of: ${Object.keys(METRICS).join(', ')}`);
    const value = Math.round(METRICS[name](report) * 10) / 10;
    return { name, max, value, ok: value <= max };
  });
}

const fmt = n => n.toLocaleString();
/**
 * One row per Claude Code project on this machine (the newest `sessions` sessions of each), for `lean audit --all`.
 * Cost is input-equivalent tokens (see COST); rows are sorted by it.
 */
function auditAll(options = {}) {
  const fs = require('fs');
  const root = projectsRoot(options.home);
  let names = [];
  try { names = fs.readdirSync(root); } catch { /* no Claude Code data */ }
  const rows = [];
  for (const name of names) {
    let files = [];
    try {
      const dir = path.join(root, name);
      files = fs.readdirSync(dir).filter(n => n.endsWith('.jsonl')).map(n => path.join(dir, n))
        .map(f => ({ f, t: fs.statSync(f).mtimeMs })).filter(x => x.t >= (options.since || 0)).sort((a, b) => b.t - a.t).slice(0, options.sessions || 20).map(x => x.f);
    } catch { continue; }
    const r = files.length ? audit(options.cwd || process.cwd(), { files, listing: false }) : null;
    if (!r || !r.sessions) continue;
    rows.push({
      project: name, sessions: r.sessions, calls: r.context.calls, cost: inputEquivalent(r.usage), startContext: r.context.start,
      shareAbove200k: r.context.shareAbove[200000], shellTokens: r.shellTokens, prunedTokens: r.pruned.savedTokens,
      readTokens: r.reads.tokens, subagentCost: r.subagents.cost, cacheRewriteCost: r.cacheMiss.extra, guardDenied: r.guard.denied, guardWhole: r.guard.whole
    });
  }
  rows.sort((a, b) => b.cost - a.cost);
  const sum = k => rows.reduce((a, x) => a + x[k], 0);
  const total = { sessions: sum('sessions'), calls: sum('calls'), cost: sum('cost'), shellTokens: sum('shellTokens'), prunedTokens: sum('prunedTokens'), readTokens: sum('readTokens'), cacheRewriteCost: sum('cacheRewriteCost'), guardDenied: sum('guardDenied'), guardWhole: sum('guardWhole'), subagentCost: sum('subagentCost') };
  return { projects: rows, total };
}

function formatAll(a) {
  if (!a.projects.length) return '⚡ LeanToken audit: no Claude Code sessions found (looked in ~/.claude/projects or $CLAUDE_CONFIG_DIR).';
  const t = a.total;
  const M = n => `${(n / 1e6).toFixed(1)}M`;
  const lines = ['════════════════════════════════════════════════════════════',
    `  LeanToken audit, all projects: ${a.projects.length} projects, ${fmt(t.sessions)} sessions, ${fmt(t.calls)} API calls`,
    '════════════════════════════════════════════════════════════',
    `  Cost is input-equivalent tokens (cache read ×${COST.read}, cache write ×${COST.write}, output ×${COST.output}): ${M(t.cost)} in total`,
    '',
    '  project'.padEnd(46) + 'sess'.padStart(5) + 'calls'.padStart(7) + 'cost'.padStart(9) + 'share'.padStart(7) + 'start'.padStart(7) + '>200k'.padStart(7) + 'shell'.padStart(8) + 'pruned'.padStart(8) + 'rewrite'.padStart(8)];
  for (const x of a.projects) {
    lines.push(`  ${x.project.slice(0, 42).padEnd(44)}${String(x.sessions).padStart(5)}${fmt(x.calls).padStart(7)}${M(x.cost).padStart(9)}${pct(x.cost, t.cost).padStart(7)}` +
      `${`${Math.round(x.startContext / 1000)}k`.padStart(7)}${pct(x.shareAbove200k, 1).padStart(7)}${`${Math.round(x.shellTokens / 1000)}k`.padStart(8)}${fmt(x.prunedTokens).padStart(8)}${pct(x.cacheRewriteCost, x.cost).padStart(8)}`);
  }
  lines.push('', `  subagents (not in the cost column): ${M(t.subagentCost)} more input-equivalent tokens, ${pct(t.subagentCost, t.cost)} on top`,
    `  shell output ~${fmt(t.shellTokens)} tokens, pruned ~${fmt(t.prunedTokens)} saved (${pct(t.prunedTokens, t.shellTokens + t.prunedTokens)}); file reads ~${fmt(t.readTokens)} tokens`,
    `  mid-session cache rewrites: ${pct(t.cacheRewriteCost, t.cost)} of cost | read guard: ${fmt(t.guardDenied)} denied, ${fmt(t.guardWhole)} followed by a whole-file read`,
    '  start = median context at a session\'s first call; >200k = share of cache reads from calls above 200k context; rewrite = cache rewrite cost / project cost.',
    '  Run `lean audit` inside a project for its full report.');
  return lines.join('\n');
}

const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '0%');

function format(r, cwd = process.cwd()) {
  if (!r.sessions) {
    return `⚡ LeanToken audit: no Claude Code sessions found for ${cwd}.\n  Sessions are read from ~/.claude/projects/<project>/ (or $CLAUDE_CONFIG_DIR).`;
  }
  const lines = [];
  const L = s => lines.push(s);
  L('════════════════════════════════════════════════════════════');
  L(`  LeanToken audit: ${r.sessions} Claude Code session(s)`);
  L(`  ${(r.first || '').slice(0, 16).replace('T', ' ')} → ${(r.last || '').slice(0, 16).replace('T', ' ')} UTC`);
  L('════════════════════════════════════════════════════════════');
  L(`  Model tokens: input ${fmt(r.usage.input)} | cache write ${fmt(r.usage.cacheWrite)} | cache read ${fmt(r.usage.cacheRead)} | output ${fmt(r.usage.output)}`);
  L(`  Tool calls: ${fmt(r.toolCalls)} (shell ${fmt(r.shellCalls)}, errors ${fmt(r.errors)}), compactions: ${r.compactions}`);
  L('');
  const cx = r.context;
  const k = n => `${Math.round(n / 1000)}k`;
  const p = x => `${(x * 100).toFixed(1)}%`;
  if (cx.calls) {
    L('  Context (the largest cost: every call re-reads it)');
    L(`    API calls: ${fmt(cx.calls)}, context avg ${k(cx.avg)}, max ${k(cx.max)} tokens; cache read ${fmt(cx.cacheRead)} tokens`);
    L(`    context at a session's first call (median): ${k(cx.start)} tokens, before any work`);
    const src = startingSources(cwd);
    L(`    loaded into that start: memory files ${src.memory.map(m => `${m.file.startsWith(cwd) ? './' : '~/.claude/'}CLAUDE.md ~${fmt(m.tokens)}`).join(', ') || 'none'} (estimated tokens); ${src.plugins} enabled plugins and ${src.mcp} user-level MCP servers`);
    L(`    share of cache reads from calls with context over ${CTX_THRESHOLDS.map(t => `${k(t)}: ${p(cx.shareAbove[t])}`).join(' | ')}`);
    L(`    upper bound if context were capped (cache read above the cap): ${CTX_CAPS.map(c => `${k(c)}: ${p(cx.capSavings[c])}`).join(' | ')}`);
    if (cx.topSessions.length) {
      L('    sessions with the most cache read:');
      for (const t of cx.topSessions) L(`      ${t.id.slice(0, 8)}  ${fmt(t.calls)} calls, max context ${k(t.maxContext)}, cache read ${fmt(t.cacheRead)}`);
    }
    const tools = Object.entries(r.toolCost.byTool).filter(([, v]) => v.weighted > 0).sort((a, b) => b[1].weighted - a[1].weighted).slice(0, 6);
    if (tools.length) {
      L('    tool output, raw vs weighted by re-reads (~tokens × later calls before the next compaction):');
      for (const [n, v] of tools) L(`      ${n.padEnd(12)} raw ~${fmt(v.tokens).padStart(9)}  weighted ~${fmt(v.weighted).padStart(12)}  (avg ${(v.weighted / Math.max(1, v.tokens)).toFixed(0)}×)`);
    }
    if (r.toolCost.top.length) {
      L('    costliest single outputs (weighted):');
      for (const t of r.toolCost.top) L(`      ~${fmt(t.weighted).padStart(11)} = ~${fmt(t.tokens)} tok × ${t.rereads} re-reads  ${t.tool}  ${t.what}`);
    }
    L('');
    // Cost mix and cache rewrites: measured with the price ratios of COST (input-equivalent tokens)
    const u = r.usage;
    const eq = inputEquivalent(u);
    L(`  Cost mix (input-equivalent tokens: cache read ×${COST.read}, cache write ×${COST.write}, output ×${COST.output})`);
    L(`    cache read ${p(u.cacheRead * COST.read / eq)} | cache write ${p(u.cacheWrite * COST.write / eq)} | output ${p(u.output * COST.output / eq)} | uncached input ${p(u.input / eq)}`);
    const m = r.cacheMiss;
    L(`    mid-session cache rewrites: ${fmt(m.calls)} calls wrote ${fmt(m.written)} tokens again; extra cost vs reading ${p(m.extra / eq)} of the total`);
    L(`      idle before the call: over 60 min ${m.idle.over60} | 5-60 min ${m.idle.mid} | under 5 min ${m.idle.under5}`);
    L('');
  }
  const li = r.listing;
  if (li) {
    L('  Starting context listings (newest session that records them; estimated tokens; used = called in the 200 newest sessions)');
    L(`    MCP servers: ${li.servers.length}, ~${fmt(li.servers.reduce((n, x) => n + x.tokens, 0))} tok of tool names and instructions; never used: ${li.unusedServers}, ~${fmt(li.unusedServerTokens)} tok`);
    for (const x of li.servers.filter(y => !y.used).slice(0, 8)) L(`      ~${fmt(x.tokens).padStart(6)} tok  ${x.server} (${x.tools} tools; ${x.remove})`);
    L(`    agent types: ${li.agents.types}, ~${fmt(li.agents.tokens)} tok; never used: ${li.agents.unused}, ~${fmt(li.agents.unusedTokens)} tok`);
    L(`    skills: ${li.skills.count}, ~${fmt(li.skills.tokens)} tok | built-in deferred tool names ~${fmt(li.builtInToolTokens)} tok`);
    L('');
  }
  if (r.subagents.files) {
    const sa = r.subagents;
    L('  Subagents (their own API calls, not in the totals above)');
    L(`    ${fmt(sa.files)} subagent(s), ${fmt(sa.calls)} API calls: cache write ${fmt(sa.cacheWrite)} | cache read ${fmt(sa.cacheRead)} | output ${fmt(sa.output)}`);
    L(`    ~${fmt(Math.round(sa.cost))} input-equivalent tokens, ${pct(sa.cost, inputEquivalent(r.usage))} on top of the main sessions`);
    L('');
  }
  if (r.tasks.count) {
    L('  Tasks (one per typed prompt, input-equivalent tokens)');
    L(`    ${fmt(r.tasks.count)} tasks, median ~${fmt(Math.round(r.tasks.medianCost))}; the 3 costliest are ${p(r.tasks.top3Share)} of task cost`);
    if (r.idleRewrite.calls) L(`    after over 60 min idle, ${fmt(r.idleRewrite.calls)} call(s) wrote ~${fmt(r.idleRewrite.tokens)} tokens of history beyond a new session's start: ~${fmt(Math.round(r.idleRewrite.extra))} input-equivalent`);
    L('');
  }
  const g = r.guard;
  if (g.denied) {
    L('  Read guard (whole-file reads answered with an outline)');
    L(`    denied ${g.denied} reads of ~${fmt(g.fileTokens)} file tokens; the agent then read: whole file ${g.whole} | range covering 70%+ of it ${g.nearWhole} | smaller range ${g.range} | not again ${g.none}`);
    const net = g.saved - g.cost;
    L(`    net effect: ${net >= 0 ? '+' : '-'}${fmt(Math.round(Math.abs(net)))} input-equivalent tokens (saved ${fmt(Math.round(g.saved))}, cost ${fmt(Math.round(g.cost))}: each deny is one extra API call plus the outline)`);
    L('');
  }
  if (r.mcp.calls) {
    L('  MCP tool output (large JSON is compacted without dropping data)');
    L(`    ${fmt(r.mcp.calls)} calls, ~${fmt(r.mcp.tokens)} tokens sent; compacted: ${fmt(r.mcp.compacted)} outputs, ~${fmt(r.mcp.savedTokens)} tokens saved`);
    L('');
  }
  L('  Shell output');
  L(`    total:   ~${fmt(r.shellTokens)} tokens`);
  L(`    pruned:  ${fmt(r.pruned.count)} outputs, ~${fmt(r.pruned.savedTokens)} tokens saved (${pct(r.pruned.savedTokens, r.shellTokens + r.pruned.savedTokens)} of shell output)`);
  for (const [k, v] of Object.entries(r.pruned.byRoute).sort((a, b) => b[1] - a[1])) L(`      ${k}: ~${fmt(v)}`);
  L('    not pruned:');
  for (const [k, v] of Object.entries(r.skipped).sort((a, b) => b[1].tokens - a[1].tokens)) L(`      ${String(v.count).padStart(4)} × ~${fmt(v.tokens).padStart(7)} tok  ${k}`);
  L('');
  L('  File reads (the largest lever: content is never pruned, only read less)');
  L(`    reads: ${fmt(r.reads.total)}, ~${fmt(r.reads.tokens)} tokens`);
  if (r.leanRead.calls) L(`    lean read: ${fmt(r.leanRead.calls)} calls, ~${fmt(r.leanRead.tokens)} tokens`);
  L(`    identical re-reads before any compaction: ${fmt(r.reads.repeated)} (~${fmt(r.reads.repeatedTokens)} tokens)`);
  L(`    whole-file reads over ${LARGE_READ / 1000}k chars: ${fmt(r.reads.wholeLarge)} (~${fmt(r.reads.wholeLargeTokens)} tokens): use \`lean symbols <file>\`, then read one range`);
  const hot = Object.entries(r.reads.files).filter(([, e]) => e.reads >= 3).sort((a, b) => b[1].tokens - a[1].tokens).slice(0, 10);
  if (hot.length) {
    L('    most-read files:');
    for (const [f, e] of hot) L(`      ${String(e.reads).padStart(4)} reads (max ${e.maxPerSession}/session) ~${fmt(e.tokens)} tok  ${f}`);
  }
  L('');
  L('  Next steps');
  const tips = [];
  if (r.reads.wholeLarge) {
    tips.push(directiveCurrent(cwd)
      ? 'Large whole-file reads: the current directive (outline first, read one range) is installed; sessions before it still count. Re-run `lean audit` after a few new sessions.'
      : 'Large whole-file reads: the directive (v0.3+) tells agents to outline first; run `lean init` to upgrade it.');
  }
  if (hot.length) tips.push('Run `lean learn` to record hot files and their section maps in .lean/MEMORY.md.');
  const compound = r.skipped['compound command (pipes, ;, &&)'];
  if (compound && compound.tokens > r.shellTokens * 0.2) tips.push('Most shell output came from chained commands, which the hook never touches; most are file reads (see above).');
  const missed = Object.entries(r.skipped).find(([k, v]) => k.startsWith('prunable') && v.tokens > 1000);
  if (missed) tips.push('Some prunable outputs were not pruned: check `lean doctor` (hook filters) and .lean/learned.json (back-off).');
  if (!tips.length) tips.push('No waste pattern above the thresholds.');
  for (const t of tips) L(`    - ${t}`);
  return lines.join('\n');
}

module.exports = { audit, format, auditAll, formatAll, checkThresholds };
