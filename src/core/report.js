const os = require('os');
const path = require('path');

/**
 * `lean doctor --report`: a health report that is safe to post publicly (a GitHub issue).
 * It holds versions, the OS, which checks passed and counters. It never holds file contents, commands,
 * project or user names, paths, e-mail addresses or anything that looks like a secret: every text is
 * passed through the sanitizer below, and nothing is read from session transcripts.
 */

const ISSUES_URL = 'https://github.com/arifahmedjoy/leantoken/issues/new?template=bug_report.yml';

/** A function that masks this machine's identifying strings and anything path-, mail- or secret-like. */
function makeSanitizer(cwd, env = {}) {
  const user = env.user || safe(() => os.userInfo().username, '');
  const longest = (a, b) => b[0].length - a[0].length;
  const keep = list => list.filter(([v]) => v && v.length >= 3).sort(longest);
  // Known folders first (in full, spaces included), then UNC paths, then the short host and user names
  const folders = keep([[cwd, '<project>'], [env.home || os.homedir(), '~'], [env.tmp || os.tmpdir(), '<tmp>']]);
  const names = keep([[env.host || safe(() => os.hostname(), ''), '<host>'], [user, '<user>']]);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A literal matches with either path separator and any case (Windows paths differ in both)
  const toRes = (list, tail = '') => list.map(([v, label]) => [new RegExp(v.split(/[\\/]+/).map(esc).join('[\\\\/]+') + tail, 'gi'), label]);
  const folderRes = toRes(folders, '(?![\\w-])'), nameRes = toRes(names); // names match as substrings
  return text => {
    let t = String(text == null ? '' : text);
    for (const [re, label] of folderRes) t = t.replace(re, label);
    // Under the home and temporary folders only these exact files and folders stay readable; the rest of the path
    // (spaces included, up to a comma, quote, bracket or line end) is masked
    t = t.replace(/(~|<tmp>)[\\/](?!(?:\.claude[\\/](?:settings(?:\.local)?\.json|CLAUDE\.md)|\.gemini[\\/]GEMINI\.md|\.codeium[\\/]windsurf|\.config[\\/]leantoken|\.claude|\.gemini|\.lean)(?=$|[\s"'`),;:]))(?:(?!, | \(|["'`)\r\n]).)*/g, '$1/<path>');
    t = t.replace(/\\\\[\w.$-]+\\[^\s"'`),;]*/g, '<path>');
    for (const [re, label] of nameRes) t = t.replace(re, label);
    return t
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '<email>')
      .replace(/(?<![\w~.<])(?:[A-Za-z]:[\\/]|\/)[\w.@+-]+(?:[\\/][^\s"'`),;]*)+/g, '<path>')
      .replace(/\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 <redacted>')
      .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '<redacted>');
  };
}

function safe(fn, fallback) {
  try { return fn(); } catch { return fallback; }
}

/** Build the report for `cwd`. Returns { data, markdown } where data is the JSON form. */
function buildReport(cwd = process.cwd(), options = {}) {
  const { doctor, installKind } = require('./lifecycle');
  const { Telemetry } = require('./telemetry');
  const { loadLearned } = require('./hooks');
  const PKG = require('../../package.json');
  const clean = makeSanitizer(path.resolve(cwd), options.env);
  const result = options.result || doctor(cwd);
  const stats = safe(() => Telemetry.typed(Telemetry.load(cwd)), null);
  const learned = safe(() => loadLearned(cwd), {});
  const guard = learned.guard || null;

  const data = {
    leantoken: PKG.version,
    install: safe(installKind, 'unknown'),
    os: `${process.platform} ${process.arch}`,
    osRelease: os.release(),
    node: process.versions.node,
    date: (options.now ? new Date(options.now) : new Date()).toISOString().slice(0, 10),
    summary: result.summary,
    checks: result.checks.map(c => ({ section: clean(c.section), level: c.level, text: clean(c.text), fix: c.fix ? clean(c.fix) : null })),
    counters: stats ? {
      prunes: stats.totalPrunes || 0,
      tokensSaved: stats.savedTokens || 0,
      readGuards: (stats.readGuard && stats.readGuard.guards) || 0
    } : null,
    readGuard: guard ? { state: guard.paused ? 'paused (net cost measured)' : 'active', denies: guard.denied || 0 } : null
  };

  const mark = { ok: '✓', warn: '!', bad: '✗' };
  const lines = [
    '# LeanToken doctor report', '',
    `- LeanToken ${data.leantoken} (${data.install} install)`,
    `- OS ${data.os} (release ${data.osRelease}), Node.js ${data.node}`,
    `- Date ${data.date}`,
    `- Result: ${data.summary.ok} passed, ${data.summary.warn} warning(s), ${data.summary.bad} failed`
  ];
  if (data.counters) lines.push(`- Counters: ${data.counters.prunes} prunes, ${data.counters.tokensSaved} tokens saved, ${data.counters.readGuards} read guards`);
  if (data.readGuard) lines.push(`- Read guard: ${data.readGuard.state}, ${data.readGuard.denies} denies measured`);
  for (const s of [...new Set(data.checks.map(c => c.section))]) {
    lines.push('', `## ${s}`, '', ...data.checks.filter(c => c.section === s).map(c => `- ${mark[c.level]} ${c.text}${c.level !== 'ok' && c.fix ? ` (fix: \`${c.fix}\`)` : ''}`));
  }
  lines.push('', '---',
    'This report holds versions, the OS, check results and counters. It has no file contents, commands, project, user or host names, paths or e-mail addresses (masked as `<project>`, `<user>`, `<path>`, `<email>`). Read it before you post it.',
    `Post it in a new issue: ${ISSUES_URL}`);
  return { data, markdown: lines.join('\n') };
}

module.exports = { buildReport, makeSanitizer, ISSUES_URL };
