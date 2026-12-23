const fs = require('fs');
const os = require('os');
const path = require('path');
const { projectsRoot } = require('./transcripts');

const MAX_SESSIONS = 200; // newest transcripts scanned across all projects

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

/** Newest transcript files of every project, as paths. */
function recentTranscripts(home, limit = MAX_SESSIONS) {
  const root = projectsRoot(home);
  const files = [];
  try {
    for (const d of fs.readdirSync(root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      for (const f of fs.readdirSync(path.join(root, d.name))) {
        if (!f.endsWith('.jsonl')) continue;
        const p = path.join(root, d.name, f);
        try { files.push({ p, t: fs.statSync(p).mtimeMs }); } catch { /* vanished */ }
      }
    }
  } catch { /* no transcripts yet */ }
  return files.sort((a, b) => b.t - a.t).slice(0, limit).map(f => f.p);
}

/**
 * Enabled plugins and user-level MCP servers with no trace of use in the newest transcripts. Use is a plugin skill,
 * agent or command (`name:thing`) or a tool of its MCP server (`mcp__plugin_name_` / `mcp__server__`). Hook-only
 * plugins leave no such trace, so this is a list to review, never a verdict.
 */
function detectUnused(home = os.homedir()) {
  const enabled = readJson(path.join(home, '.claude', 'settings.json'))?.enabledPlugins || {};
  const plugins = Object.keys(enabled).filter(id => enabled[id]).map(id => ({ id, name: id.split('@')[0], uses: 0 }));
  const servers = Object.keys(readJson(path.join(home, '.claude.json'))?.mcpServers || {}).map(name => ({ name, uses: 0 }));
  const files = recentTranscripts(home);
  const pluginRe = plugins.map(p => new RegExp(`(?:["/>])${esc(p.name)}:[A-Za-z0-9_-]|mcp__plugin_${esc(p.name.replace(/[^A-Za-z0-9]/g, '_'))}_`, 'g'));
  const serverRe = servers.map(s => new RegExp(`mcp__${esc(s.name.replace(/[^A-Za-z0-9]/g, '_'))}__`, 'g'));
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    plugins.forEach((p, i) => { if (pluginRe[i].test(text)) p.uses++; pluginRe[i].lastIndex = 0; });
    servers.forEach((s, i) => { if (serverRe[i].test(text)) s.uses++; serverRe[i].lastIndex = 0; });
  }
  return { sessions: files.length, unusedPlugins: plugins.filter(p => !p.uses).map(p => p.id), unusedServers: servers.filter(s => !s.uses).map(s => s.name), plugins: plugins.length, servers: servers.length };
}

/** Set the given plugin ids to disabled in ~/.claude/settings.json; one backup is kept next to it. Returns the ids changed. */
function disablePlugins(ids, home = os.homedir()) {
  const file = path.join(home, '.claude', 'settings.json');
  const settings = readJson(file);
  if (!settings || !settings.enabledPlugins) return [];
  const changed = ids.filter(id => settings.enabledPlugins[id]);
  if (!changed.length) return [];
  const bak = `${file}.leantoken.bak`;
  if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
  for (const id of changed) settings.enabledPlugins[id] = false;
  const tmp = `${file}.${process.pid}.tmp`;
  // The rename replaces the file: create the copy with the original's permission bits (settings may hold tokens in `env`)
  const mode = fs.statSync(file).mode & 0o777;
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', { encoding: 'utf8', mode, flag: 'wx' });
  fs.renameSync(tmp, file);
  return changed;
}

module.exports = { detectUnused, disablePlugins, recentTranscripts };
