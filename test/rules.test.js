const assert = require('assert');
const { CognitiveShaper } = require('../src/core/rules');
const fs = require('fs');
const path = require('path');

function testRulesContent() {
  const shaper = new CognitiveShaper();
  const rules = shaper.getRules();
  
  assert(rules.includes('Minimal Diffs (YAGNI)'), 'Must include minimal diff rule');
  assert(rules.includes('Dense Replies'), 'Must include concise speak rule');
  assert(rules.includes('Grounding'), 'Must include anti-hallucination rule');
  assert(rules.includes('lean symbols <file>'), 'Must steer large reads to section maps');
  
  const tokenEst = Math.ceil(rules.length / 3.8);
  assert(tokenEst < 350, `Rules must stay under 350 tokens, got ${tokenEst}`);
  console.log(`  ✓ Cognitive shaper generated: ${tokenEst} tokens (<350 budget)`);
}

function testRulesInit() {
  const shaper = new CognitiveShaper();
  const res = shaper.init({ dryRun: true });
  assert(res.success === true, 'Dry run should succeed');
  assert(res.message.includes('[Dry Run]'), 'Dry run should describe actions');
  console.log(`  ✓ Cognitive shaper dry-run initialization passed`);
}

function testMultiHostInit() {
  const os = require('os');
  const { HOSTS } = require('../src/core/rules');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-init-'));
  fs.mkdirSync(path.join(dir, '.git'));
  // Legacy v0.1.0 block inside user content must be upgraded in place
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), `# Project\nKeep me.\n\n# LeanToken Unified Agent Directive (v0.1.0)\n- old\n- Full unpruned command logs are stored at \`.lean/logs/last-command.log\`.\n\n## Footer\nKeep me too.\n`);
  fs.mkdirSync(path.join(dir, '.claude'));
  fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), JSON.stringify({ permissions: { allow: ['Bash(ls:*)'] } }));

  const cwd = process.cwd();
  const env = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-home-'));
  process.env.HOME = process.env.USERPROFILE = fakeHome; // hermetic: no host is "installed"
  process.chdir(dir);
  try {
    const shaper = new CognitiveShaper();
    const res = shaper.init({ all: true });
    assert(res.success, res.message);
    for (const host of Object.values(HOSTS)) {
      const text = fs.readFileSync(path.join(dir, host.repo), 'utf8');
      assert(text.includes('Unified Agent Directive (v0.4.0)'), `${host.repo} has directive`);
    }
    const claude = fs.readFileSync('CLAUDE.md', 'utf8');
    assert(claude.includes('Keep me.') && claude.includes('Keep me too.') && !claude.includes('v0.1.0'), 'legacy block upgraded, user content kept');
    assert(claude.includes('hook already prunes'), 'Claude directive reflects installed hook');
    assert(fs.readFileSync('AGENTS.md', 'utf8').includes('lean prune <command>'), 'non-hooked hosts told to use lean prune');
    assert(fs.readFileSync('.windsurf/rules/leantoken.md', 'utf8').startsWith('---\ntrigger: always_on'), 'windsurf frontmatter');
    const settings = JSON.parse(fs.readFileSync('.claude/settings.local.json', 'utf8'));
    assert.deepStrictEqual(settings.permissions, { allow: ['Bash(ls:*)'] }, 'existing settings preserved');
    const ourGroups = settings.hooks.PostToolUse;
    assert(ourGroups.every(g => g.hooks.every(h => h.command.includes('hook claude') && (h.if || g.matcher === 'mcp__.*'))), 'filtered hooks installed');
    assert(ourGroups.some(g => g.hooks.some(h => h.if === 'Bash(npm *)')) && !ourGroups.some(g => g.hooks.some(h => /cat|grep|sed/.test(h.if))), 'hook skips content-read commands');
    assert(ourGroups[0].hooks[0].command.startsWith(`"${process.execPath.split(path.sep).join('/')}"`), 'hook uses absolute node path');
    assert(/^\.lean\/$/m.test(fs.readFileSync('.gitignore', 'utf8')), '.lean/ ignored');
    assert(!fs.existsSync('.lean'), 'init creates no .lean/ up front');

    const again = shaper.init({ all: true });
    assert.deepStrictEqual(again.modified, [], 'second run is idempotent');
    assert.strictEqual(JSON.parse(fs.readFileSync('.claude/settings.local.json', 'utf8')).hooks.PostToolUse.length, ourGroups.length, 'hook not duplicated');

    // Auto-detect: only CLAUDE.md has user content -> LeanToken-only files of other hosts are deleted
    fs.writeFileSync('.github-keep.txt', 'x'); // unrelated file must survive
    const auto = shaper.init({});
    assert(auto.success, auto.message);
    for (const gone of ['.windsurf', '.clinerules', '.junie', '.cursorrules', 'GEMINI.md', '.github', 'AGENTS.md']) {
      assert(!fs.existsSync(gone), `${gone} removed when its tool is not used`);
    }
    assert(fs.existsSync('CLAUDE.md') && fs.existsSync('.github-keep.txt'), 'used host and unrelated files kept');

    // remove: strips the block, keeps user content, removes the hook but keeps user settings
    const rm = shaper.remove({ purge: true });
    assert(rm.success, rm.message);
    const after = fs.readFileSync('CLAUDE.md', 'utf8');
    assert(after.includes('Keep me.') && !after.includes('leantoken:start'), 'directive stripped, content kept');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync('.claude/settings.local.json', 'utf8')), { permissions: { allow: ['Bash(ls:*)'] } }, 'hook removed, settings kept');
    shaper.init({ only: ['claude'] });

    fs.writeFileSync('.claude/settings.local.json', '{ broken');
    assert.strictEqual(shaper.init({ only: ['claude'] }).success, false, 'unparseable settings reported');
    assert.strictEqual(fs.readFileSync('.claude/settings.local.json', 'utf8'), '{ broken', 'unparseable settings not overwritten');
    assert.strictEqual(shaper.init({ only: ['nope'] }).success, false, 'unknown host rejected');
  } finally {
    process.chdir(cwd);
    for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  console.log(`  ✓ Multi-host init: ${Object.keys(HOSTS).length} hosts, auto-detect + cleanup, remove, legacy upgrade, idempotent`);
}

function testDetection() {
  const os = require('os');
  const shaper = new CognitiveShaper();
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-det-repo-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-det-home-'));
  assert.deepStrictEqual(Object.keys(shaper.detectHosts(repo, home)), ['agents'], 'nothing detected -> AGENTS.md fallback');
  fs.mkdirSync(path.join(home, '.gemini'));
  fs.mkdirSync(path.join(repo, '.cursor'));
  fs.writeFileSync(path.join(repo, '.cursor', 'mcp.json'), '{}');
  const found = shaper.detectHosts(repo, home);
  assert(found.gemini && found.cursor && !found.windsurf && !found.junie, `detected ${JSON.stringify(found)}`);
  console.log('  ✓ Host detection from repo and machine signals');
}

function testOverlap() {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-overlap-'));
  const home = path.join(dir, 'home');
  const cwd = path.join(dir, 'proj');
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.mkdirSync(cwd);
  try {
    const shaper = new CognitiveShaper();
    const block = shaper.getRules();
    fs.writeFileSync(path.join(cwd, 'CLAUDE.md'), `# Mine\n\n${block}\n`);
    assert(shaper.detectOverlap(cwd, home) === null, 'One copy is not an overlap');
    fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), `# Global\n\n${block}\n`);
    const o = shaper.detectOverlap(cwd, home);
    assert(o && o.project.tokens > 0 && o.global.tokens > 0, 'Both copies are detected, with a size');
    assert(fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8').includes('# Global'), 'Detection changes nothing');
    assert(shaper.dedupe('global', o) === 'cleaned', 'Removing one copy keeps the rest of the file');
    const left = fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8');
    assert(left.includes('# Global') && !left.includes('leantoken:start'), 'Only the block is removed');
    assert(fs.readFileSync(path.join(cwd, 'CLAUDE.md'), 'utf8').includes('leantoken:start'), 'The other file is untouched');
    assert(shaper.detectOverlap(cwd, home) === null, 'No overlap after removal');
    const { PassThrough } = require('stream');
    const ask = async text => { const i = new PassThrough(); const o = new PassThrough(); const p = shaper.askDedupe({ project: { tokens: 1 } }, i, o); i.end(text); return p; };
    ask('2\n').then(r => assert(r === 'project', 'Choice 2 removes from the project'));
    ask('3\n').then(r => assert(r === 'global', 'Choice 3 removes from the global file'));
    ask('\n').then(r => assert(r === null, 'Enter keeps both'));
    ask('').then(r => assert(r === null, 'Closed input keeps both'));
    console.log('  ✓ Directive in both global and project CLAUDE.md is detected, then removed only on request');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function testTrim() {
  const os = require('os');
  const trim = require('../src/core/trim');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-trim-'));
  try {
    fs.mkdirSync(path.join(home, '.claude', 'projects', 'p'), { recursive: true });
    const settings = path.join(home, '.claude', 'settings.json');
    fs.writeFileSync(settings, JSON.stringify({ model: 'x', enabledPlugins: { 'used-one@m': true, 'idle-one@m': true, 'off@m': false } }));
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { 'my-srv': {}, 'idle-srv': {} } }));
    fs.writeFileSync(path.join(home, '.claude', 'projects', 'p', 's.jsonl'), [
      // Listings name everything that is available: they must not count as use
      JSON.stringify({ type: 'attachment', attachment: { type: 'skill_listing', content: '- idle-one:thing: x', names: ['idle-one:thing'] } }),
      JSON.stringify({ type: 'attachment', attachment: { type: 'deferred_tools_delta', addedNames: ['mcp__idle-srv__tool'], addedLines: ['mcp__idle-srv__tool'] } }),
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'used-one:thing' } }, { type: 'tool_use', name: 'mcp__my-srv__tool', input: {} }] } })
    ].join('\n'));
    if (process.platform !== 'win32') fs.chmodSync(settings, 0o600);
    const r = trim.detectUnused(home);
    assert.deepStrictEqual(r.unusedPlugins, ['idle-one@m'], 'Only the enabled plugin without a trace is listed');
    assert.deepStrictEqual(r.unusedServers, ['idle-srv'], 'Only the MCP server without a trace is listed');
    assert.strictEqual(fs.readFileSync(settings, 'utf8').includes('"idle-one@m": true') || fs.readFileSync(settings, 'utf8').includes('"idle-one@m":true'), true, 'Detection changes nothing');
    assert.deepStrictEqual(trim.disablePlugins(['idle-one@m', 'used-one@m', 'ghost@m'].slice(0, 1), home), ['idle-one@m']);
    const after = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert(after.enabledPlugins['idle-one@m'] === false && after.enabledPlugins['used-one@m'] === true && after.model === 'x', 'Only the chosen plugin is disabled');
    assert(fs.existsSync(`${settings}.leantoken.bak`), 'A backup is kept');
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(settings).mode & 0o777, 0o600, 'A private settings file stays private');
    assert.deepStrictEqual(trim.disablePlugins(['ghost@m'], home), [], 'Unknown ids change nothing');
    console.log('  ✓ trim: unused plugins and MCP servers detected without changes; disabling is explicit and backed up');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

function testBashGuardRegistration() {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-bg-'));
  const prev = process.env.LEANTOKEN_CONFIG_DIR;
  process.env.LEANTOKEN_CONFIG_DIR = dir;
  try {
    const shaper = new CognitiveShaper();
    const has = () => shaper.hookEvents().PreToolUse.some(g => g.matcher === 'Bash');
    assert(!has(), 'Off by default: no Bash group');
    shaper.setBashGuard('on');
    const g = shaper.hookEvents().PreToolUse.find(x => x.matcher === 'Bash');
    assert(g && g.hooks[0].if === 'Bash(cat *)', 'Opted in: only cat commands start the hook');
    shaper.setBashGuard('off');
    assert(!has(), 'Off again removes it');
    console.log('  ✓ Bash read guard is registered only when opted in, and only for cat');
  } finally {
    if (prev === undefined) delete process.env.LEANTOKEN_CONFIG_DIR; else process.env.LEANTOKEN_CONFIG_DIR = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function testHostChoices() {
  const os = require('os');
  const { PassThrough } = require('stream');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-hc-'));
  const proj = path.join(base, 'proj');
  const home = path.join(base, 'home');
  fs.mkdirSync(path.join(proj, '.git'), { recursive: true });
  const realProj = fs.realpathSync(proj); // macOS: /var/... is /private/var/... once process.cwd() resolves it
  fs.mkdirSync(path.join(home, '.codeium', 'windsurf'), { recursive: true }); // a leftover folder: the weak signal
  fs.mkdirSync(path.join(home, '.gemini'));
  const prev = { cfg: process.env.LEANTOKEN_CONFIG_DIR, h: process.env.HOME, u: process.env.USERPROFILE, cwd: process.cwd() };
  process.env.LEANTOKEN_CONFIG_DIR = path.join(base, 'cfg');
  process.env.HOME = process.env.USERPROFILE = home;
  process.chdir(proj);
  try {
    const shaper = new CognitiveShaper();
    assert(shaper.effectiveHosts(realProj, home).windsurf, 'Detected from the home folder');
    assert.deepStrictEqual(shaper.pendingHosts(realProj, home).map(([k]) => k).sort(), ['gemini', 'windsurf'], 'Both are new to the user');
    const ask = text => { const i = new PassThrough(); const p = shaper.askHosts([['gemini', 'x'], ['windsurf', 'y']], i, new PassThrough()); i.end(text); return p; };
    ask('2\n').then(r => assert.deepStrictEqual(r, ['windsurf'], 'Number 2 leaves Windsurf out'));
    ask('\n').then(r => assert.deepStrictEqual(r, [], 'Enter keeps all'));
    ask('').then(r => assert.deepStrictEqual(r, [], 'Closed input keeps all'));

    assert.strictEqual(shaper.init({ skip: ['bogus'] }).success, false, 'Unknown host names are rejected');
    assert(!fs.existsSync(shaper.choicesFile(realProj)), 'A rejected choice saves nothing');
    assert(shaper.init({ skip: ['windsurf'], hooks: false }).success);
    assert(!fs.existsSync(path.join(proj, '.windsurf')), 'The skipped tool gets no file');
    assert(fs.existsSync(path.join(proj, 'GEMINI.md')), 'The others are still set up');
    assert.deepStrictEqual(shaper.loadChoices(realProj).skip, ['windsurf'], 'The choice is remembered');
    assert(!shaper.effectiveHosts(realProj, home).windsurf, 'Skipped tool is no longer used');
    assert.deepStrictEqual(shaper.pendingHosts(realProj, home).map(([k]) => k), ['gemini'], 'Only the tool the user has not answered about is still asked');
    shaper.init({ hooks: false });
    assert(!fs.existsSync(path.join(proj, '.windsurf')), 'A later plain init keeps the choice');
    shaper.init({ skip: [], hooks: false });
    assert(fs.existsSync(path.join(proj, '.windsurf', 'rules', 'leantoken.md')), 'skip=none brings it back');
    console.log('  ✓ Detected tools can be left out per project, remembered, and undone');
  } finally {
    process.chdir(prev.cwd);
    for (const [k, v] of [['LEANTOKEN_CONFIG_DIR', prev.cfg], ['HOME', prev.h], ['USERPROFILE', prev.u]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(base, { recursive: true, force: true });
  }
}

function testSettingsKeepPermissions() {
  if (process.platform === 'win32') return; // permission bits are not meaningful there
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-perm-'));
  try {
    const file = path.join(dir, 'settings.json');
    fs.writeFileSync(file, JSON.stringify({ env: { TOKEN: 'x' } }));
    fs.chmodSync(file, 0o600);
    assert.strictEqual(new CognitiveShaper().installClaudeHook(file), 'added');
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600, 'A private settings file stays private after the hook is written');
    console.log('  ✓ Writing the hook keeps the settings file permissions');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = {
  run() {
    console.log('Testing CognitiveShaper:');
    testRulesContent();
    testRulesInit();
    testMultiHostInit();
    testDetection();
    testOverlap();
    testTrim();
    testBashGuardRegistration();
    testHostChoices();
    testSettingsKeepPermissions();
  }
};
