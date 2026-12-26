const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = prefix => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const usage = (cw, cr, out) => ({ input_tokens: 0, cache_creation_input_tokens: cw, cache_read_input_tokens: cr, output_tokens: out });
const asst = (id, time, u, content = []) => JSON.stringify({ type: 'assistant', timestamp: time, message: { id, usage: u, content } });
const att = attachment => JSON.stringify({ type: 'attachment', attachment });
const prompt = text => JSON.stringify({ type: 'user', message: { content: text } });

function testAuditContextSubagentsTasks() {
  const { audit, format, checkThresholds } = require('../src/core/audit');
  const project = tmp('lean-ctx-');
  const home = tmp('lean-ctxh-');
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = path.join(home, '.claude');
  try {
    const dir = path.join(home, '.claude', 'projects', path.resolve(project).replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(path.join(dir, 's1', 'subagents'), { recursive: true });
    fs.writeFileSync(path.join(dir, 's1.jsonl'), [
      att({ type: 'deferred_tools_delta', addedNames: ['Cron', 'mcp__used__a', 'mcp__claude_ai_Idle__b'], addedLines: ['Cron', 'mcp__used__a', 'mcp__claude_ai_Idle__b'] }),
      att({ type: 'mcp_instructions_delta', addedNames: ['claude.ai Idle'], addedBlocks: ['x'.repeat(3800)] }),
      att({ type: 'agent_listing_delta', addedTypes: ['Plan', 'Poet'], addedLines: ['- Plan: p', `- Poet: ${'y'.repeat(380)}`] }),
      att({ type: 'skill_listing', isInitial: true, skillCount: 2, content: 'z'.repeat(380) }),
      prompt('do it'),
      asst('m1', '2026-01-01T10:00:00Z', usage(50000, 0, 10), [{ type: 'tool_use', id: 't1', name: 'mcp__used__a', input: {} }, { type: 'tool_use', id: 't2', name: 'Agent', input: { subagent_type: 'Plan' } }]),
      prompt('again'),
      asst('m2', '2026-01-01T12:00:00Z', usage(90000, 0, 10))
    ].join('\n'));
    fs.writeFileSync(path.join(dir, 's1', 'subagents', 'agent-1.jsonl'), [asst('a1', '2026-01-01T10:00:30Z', usage(1000, 2000, 100)), asst('a1', '2026-01-01T10:00:30Z', usage(1000, 2000, 100))].join('\n'));

    const r = audit(project, { home });
    const byName = Object.fromEntries(r.listing.servers.map(s => [s.server, s]));
    assert.strictEqual(byName.used.used, true);
    assert.strictEqual(byName.claude_ai_Idle.used, false, 'a listed but never called server is unused');
    assert(byName.claude_ai_Idle.tokens >= 1000, 'instructions count with the server that sends them');
    assert.strictEqual(r.listing.unusedServers, 1);
    assert.deepStrictEqual([r.listing.agents.types, r.listing.agents.unused], [2, 1]);
    assert.strictEqual(r.listing.skills.tokens, 100);
    assert.strictEqual(r.subagents.calls, 1, 'subagent usage is counted once per message');
    assert.strictEqual(r.subagents.cost, 1000 * 1.25 + 2000 * 0.1 + 100 * 5);
    assert.strictEqual(r.usage.cacheWrite, 140000, 'subagents stay out of the main totals');
    assert.strictEqual(r.tasks.count, 2);
    assert.deepStrictEqual([r.idleRewrite.calls, r.idleRewrite.tokens], [1, 40000]);
    const out = format(r, project);
    assert(/claude_ai_Idle .*claude\.ai connector settings/.test(out) && out.includes('Subagents (their own API calls') && out.includes('Tasks (one per typed prompt'), out);

    const checks = checkThresholds(r, 'start-context=40000,avg-context=1000000,unused-listing=1');
    assert.deepStrictEqual(checks.map(c => c.ok), [false, true, false]);
    assert.throws(() => checkThresholds(r, 'nope=1'), /--fail-on/);
    assert.throws(() => checkThresholds(r, 'start-context='), /--fail-on/);
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved;
  }
  console.log('  ✓ audit: unused listings, subagent usage, tasks, idle rewrites and --fail-on limits');
}

function testLeanRead() {
  const { read, parseTarget } = require('../src/core/reader');
  const dir = tmp('lean-read-');
  const js = path.join(dir, 'a.js');
  const filler = Array.from({ length: 200 }, (_, i) => `  const v${i} = ${i}; // filler line`).join('\n');
  fs.writeFileSync(js, `function first() {\n${filler}\n}\nfunction second() {\n  return 2;\n}\n`);
  const small = path.join(dir, 'b.txt');
  fs.writeFileSync(small, 'hello\n');

  const outline = read([js, small]);
  assert(/outline\)\n\s+L1-202 /.test(outline.output) && !outline.output.includes('const v7'), outline.output.slice(0, 300));
  assert(outline.output.includes('hello'), 'a small file is printed whole');
  const pick = read([`${js}:second`]);
  assert(pick.output.includes('return 2;') && !pick.output.includes('const v7'), pick.output);
  assert.strictEqual(read([`${js}:2-3`]).output.split('\n').length, 3);
  const bad = read([`${js}:missing`, path.join(dir, 'none.js'), small]);
  assert(bad.failed === 2 && bad.output.includes('hello'), 'one bad target does not hide the others');
  assert.deepStrictEqual(parseTarget('C:\\x\\a.js'), { file: 'C:\\x\\a.js', pick: null });
  console.log('  ✓ lean read: several outlines, one symbol, a line range, bad targets reported');
}

function testStatsSkipUntyped() {
  const { Telemetry } = require('../src/core/telemetry');
  const project = tmp('lean-stats-');
  fs.mkdirSync(path.join(project, '.lean'));
  fs.writeFileSync(Telemetry.getStatsPath(project), JSON.stringify({ totalPrunes: 79, rawTokens: 18673, prunedTokens: 1238, savedTokens: 17435, totalLatencyMs: 79, byRoute: { 'git-status': { prunes: 1, rawTokens: 177, savedTokens: 98 } } }));
  const s = Telemetry.getStats(project);
  assert.deepStrictEqual([s.data.totalPrunes, s.data.savedTokens, s.data.untypedPrunes], [1, 98, 78]);
  assert(s.formatted.includes('Not counted: 78') && !s.formatted.includes('17,435') && s.statusline.includes('98 tokens saved'), s.formatted);
  console.log('  ✓ stats: prunes recorded without an output type are reported apart, not counted');
}

function testRoutesAndLosslessJson() {
  const { CommandPruner } = require('../src/core/pruner');
  const p = new CommandPruner({ logDir: tmp('lean-route-') });
  const routes = { 'git -C d:/x status': 'git-status', 'git --no-pager diff': 'git-diff', 'timeout 60 npm test': 'test', 'php artisan test': 'test', './vendor/bin/phpunit': 'test', 'npm run lint': 'build' };
  for (const [cmd, route] of Object.entries(routes)) assert.strictEqual(p.route(cmd), route, cmd);
  const items = Array.from({ length: 20 }, (_, i) => ({ id: i }));
  assert.deepStrictEqual(JSON.parse(p.pruneJson(JSON.stringify(items, null, 2))), items, 'no item is dropped');
  assert.strictEqual(p.pruneJson('{ "n": 12345678901234567890 }'), '{ "n": 12345678901234567890 }');
  console.log('  ✓ routes: git global options, timeout, artisan, vendor/bin, lint; JSON minified without loss');
}

module.exports = { run() { console.log('Testing context, lean read and stats:'); testAuditContextSubagentsTasks(); testLeanRead(); testStatsSkipUntyped(); testRoutesAndLosslessJson(); } };
