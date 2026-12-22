const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const LEAN = path.join(__dirname, '..', 'bin', 'lean.js');
const tmp = prefix => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const lean = (args, cwd, home) => spawnSync(process.execPath, [LEAN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, NO_COLOR: '1' } });

function testGuardPolicy() {
  const { guardPolicy } = require('../src/core/learner');
  const day = 86400000, now = 1_000_000_000;
  assert.strictEqual(guardPolicy({ denied: 3, saved: 0, cost: 900 }, {}, now).paused, false, 'too few denies to judge');
  assert.strictEqual(guardPolicy({ denied: 10, saved: 5000, cost: 900 }, {}, now).paused, false, 'positive net stays active');
  const p = guardPolicy({ denied: 10, saved: 100, cost: 900 }, {}, now);
  assert(p.paused && p.until === now + 14 * day && p.net === -800, 'negative measured net pauses for 14 days');
  assert(guardPolicy({ denied: 10, saved: 5000, cost: 900 }, p, now + day).paused, 'an unexpired pause is kept');
  assert.strictEqual(guardPolicy({ denied: 10, saved: 5000, cost: 900 }, p, now + 15 * day).paused, false, 'after 14 days it is measured again');

  // The hook honors the pause
  const { claudePreToolUse, saveLearned } = require('../src/core/hooks');
  const cwd = tmp('lean-pause-');
  const body = Array.from({ length: 60 }, (_, i) => `function h${i}(a) {\n${'  const v = work(a);\n'.repeat(14)}  return v;\n}\n`).join('\n');
  fs.writeFileSync(path.join(cwd, 'big.js'), body);
  const statePath = path.join(tmp('lean-pstate-'), 'state.json');
  const read = at => claudePreToolUse({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: path.join(cwd, 'big.js') }, cwd }, { now: at, statePath });
  saveLearned(cwd, { guard: { paused: true, until: now + day, denied: 10, net: -800 } });
  assert.strictEqual(read(now), null, 'paused guard lets the whole file through');
  assert(read(now + 2 * day), 'guard is back once the pause expires');
  console.log('  ✓ read guard: paused when its measured net is negative, re-measured after 14 days');
}

function testReportIsSanitized() {
  const { makeSanitizer, buildReport } = require('../src/core/report');
  const clean = makeSanitizer('C:\\Users\\jdoe\\work\\secret-client', { home: 'C:\\Users\\jdoe', host: 'JDOE-PC', user: 'jdoe', tmp: 'C:\\Temp' });
  const out = clean('cwd c:/users/JDOE/work/secret-client/src host jdoe-pc mail jane.doe@corp.example key zq_abcdefghijklmnopqrstuvwxyz012345 /etc/passwd Bearer abcdefgh12345678');
  for (const leak of ['jdoe', 'JDOE', 'secret-client', 'corp.example', 'abcdefghijklmnopqrstuvwxyz012345', '/etc/passwd', 'abcdefgh12345678']) assert(!out.toLowerCase().includes(leak.toLowerCase()), `masked: ${leak} in ${out}`);
  const unc = makeSanitizer('\\\\fileserver\\share\\my client\\proj', { home: '\\\\fileserver\\home\\jane doe', host: 'fileserver', user: 'jdoe', tmp: 'C:\\Temp' });
  const uncOut = unc('at \\\\fileserver\\share\\my client\\proj\\src\\a.js and \\\\fileserver\\home\\jane doe\\.claude and \\\\other\\s\\x');
  for (const leak of ['fileserver', 'my client', 'jane doe', 'other']) assert(!uncOut.includes(leak), `UNC masked: ${leak} in ${uncOut}`);
  const sib = makeSanitizer('C:\\Users\\jdoe\\proj', { home: 'C:\\Users\\jdoe', host: 'zzhost', user: 'zzuser', tmp: 'C:\\Temp' })('C:\\Users\\jdoe\\Documents\\acme-secret\\a.js, C:\\Users\\jdoe2\\x, C:\\Users\\jdoe\\.claude\\settings.json');
  assert(!sib.includes('acme-secret') && !sib.includes('jdoe2') && sib.includes('~/.claude/settings.json'.replace(/\//g, '\\')) || sib.includes('~/.claude'), `home tail and sibling masked: ${sib}`);
  const sp = makeSanitizer('C:\\w\\p', { home: 'C:\\Users\\jdoe', host: 'zzhost', user: 'jdoe', tmp: 'C:\\Temp' })('C:\\Users\\jdoe\\OneDrive - Acme Corp\\x\\lean.js, C:\\Users\\jdoe\\.claude\\projects\\acme\\x, C:\\Users\\jdoe\\.claude\\settings.json, user xjdoex');
  assert(!/Acme|OneDrive|jdoe/i.test(sp) && sp.includes('settings.json'), `spaces, dot-folder subpaths, user substring masked: ${sp}`);
  const cwd = tmp('lean-rep-secret-client-');
  const { markdown, data } = buildReport(cwd, { result: { success: true, summary: { ok: 1, warn: 0, bad: 0 }, checks: [{ section: 'Environment', level: 'ok', text: `LeanToken at ${cwd}${path.sep}x, user ${os.userInfo().username}` }] } });
  assert(!markdown.includes(cwd) && !JSON.stringify(data).includes(cwd), 'project path is masked in both forms');
  assert(!markdown.includes(path.basename(cwd)), 'project name is masked');
  assert(/Read it before you post it/.test(markdown), 'tells the reader what is excluded');
  console.log('  ✓ doctor --report: paths, user, host, project and e-mails are masked');
}

function testCliErrorsAndFlags() {
  const home = tmp('lean-cli-home-'), cwd = tmp('lean-cli-cwd-');
  const bad = lean(['doctr'], cwd, home);
  assert(bad.status === 1 && /unknown command 'doctr'.*lean doctor/.test(bad.stderr), 'unknown command: message, suggestion, exit 1');
  assert.strictEqual(lean([], cwd, home).status, 0, 'no command prints help');
  const typo = lean(['audit', '--sesions=3', '--json'], cwd, home);
  assert(/does not know the option --sesions.*--sessions/.test(typo.stderr) && typo.status === 0, 'unknown option warns on stderr, does not fail');
  const since = lean(['audit', '--since=yesterday'], cwd, home);
  assert(since.status === 1 && /YYYY-MM-DD/.test(since.stderr), 'bad --since date is refused');
  assert.strictEqual(lean(['audit', '--since=2020-01-01', '--json'], cwd, home).status, 0, 'good --since date runs');
  const rep = lean(['doctor', '--report', '--out=report.md'], cwd, home);
  assert(fs.existsSync(path.join(cwd, 'report.md')) && /issues\/new/.test(rep.stdout), '--out writes the report and says where to post it');
  const md = fs.readFileSync(path.join(cwd, 'report.md'), 'utf8');
  assert(!md.includes(cwd) && !md.includes(home), 'written report holds neither the project nor the home path');
  console.log('  ✓ CLI: unknown command/option handled, --since validated, report written');
}

function testInitBackupAndBadSettings() {
  const home = tmp('lean-init-home-'), cwd = tmp('lean-init-cwd-');
  const file = path.join(cwd, '.claude', 'settings.local.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"permissions":{"allow":["Bash(ls)"]}}');
  const r = lean(['init', '--only=claude'], cwd, home);
  assert(/Hook test run: responded/.test(r.stdout), 'init proves the hook runs');
  const bak = `${file}.leantoken.bak`;
  assert.strictEqual(fs.readFileSync(bak, 'utf8'), '{"permissions":{"allow":["Bash(ls)"]}}', 'first change keeps a copy of the original');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Bash(ls)', 'Bash(pwd)'));
  lean(['init', '--only=claude'], cwd, home);
  assert(fs.readFileSync(bak, 'utf8').includes('Bash(ls)'), 'a later run never overwrites the backup');
  // A link planted at the backup path is never written through
  const victim = path.join(tmp('lean-bak-victim-'), 'victim.txt');
  fs.rmSync(bak);
  try {
    fs.symlinkSync(victim, bak);
    fs.writeFileSync(file, '{"permissions":{}}');
    lean(['init', '--only=claude'], cwd, home);
    assert(!fs.existsSync(victim), 'no file written through a link at the backup path');
    fs.unlinkSync(bak);
  } catch (e) { if (e.name === 'AssertionError') throw e; }
  fs.writeFileSync(file, '{bad');
  const broken = lean(['init', '--only=claude'], cwd, home);
  assert(/not valid JSON/.test(broken.stdout) && fs.readFileSync(file, 'utf8') === '{bad', 'invalid settings are reported and left untouched');
  const doc = lean(['doctor', '--json'], cwd, home);
  assert(JSON.parse(doc.stdout).checks.some(c => c.level === 'bad' && /not valid JSON/.test(c.text)), 'doctor flags the invalid file');
  console.log('  ✓ init: one-time settings backup, hook test run, invalid JSON left untouched; doctor flags it');
}

function testLearnerCommandsThatWorked() {
  const { SessionLearner } = require('../src/core/learner');
  const home = tmp('lean-learn-home-'), cwd = tmp('lean-learn-cwd-');
  const { projectsRoot, projectSlug } = require('../src/core/transcripts');
  const dir = path.join(projectsRoot(home), projectSlug(cwd));
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (let i = 0; i < 3; i++) {
    lines.push(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${i}`, name: 'Bash', input: { command: 'npm test' } }] } }));
    lines.push(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: 'ok', is_error: false }] } }));
  }
  fs.writeFileSync(path.join(dir, 's1.jsonl'), lines.join('\n'));
  const res = new SessionLearner({ cwd, home }).learn();
  const memory = fs.readFileSync(path.join(cwd, '.lean', 'MEMORY.md'), 'utf8');
  assert(res.success && /Commands that worked/.test(memory) && memory.includes('npm test'), 'a command that succeeded three times is remembered');
  console.log('  ✓ learn: commands that worked are remembered');
}

module.exports = {
  run() {
    console.log('Testing Report, Learning & CLI handling:');
    testGuardPolicy();
    testReportIsSanitized();
    testCliErrorsAndFlags();
    testInitBackupAndBadSettings();
    testLearnerCommandsThatWorked();
  }
};
