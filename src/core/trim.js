const fs = require('fs');
const os = require('os');
const path = require('path');
const { projectsRoot, subagentFiles } = require('./transcripts');
const { scanUsage, newestListings, summarize, serverKey } = require('./context');

const MAX_SESSIONS = 200; // newest transcripts scanned across all projects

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
 * Enabled plugins and user-level MCP servers never called in the newest transcripts (subagents included), plus what
 * the newest session loaded that was never called: MCP servers of every source (connectors, plugins) and agent types.
 * Hook-only and language-server plugins leave no call by name, so this is a list to review, never a verdict.
 */
function detectUnused(home = os.homedir()) {
  const enabled = readJson(path.join(home, '.claude', 'settings.json'))?.enabledPlugins || {};
  const plugins = Object.keys(enabled).filter(id => enabled[id]).map(id => ({ id, name: id.split('@')[0] }));
  const servers = Object.keys(readJson(path.join(home, '.claude.json'))?.mcpServers || {});
  const files = recentTranscripts(home);
  const usage = scanUsage(files.concat(...files.map(subagentFiles)));
  const names = [...usage.names];
  const calledServers = [...usage.servers];
  const pluginUsed = p => names.some(n => n.startsWith(`${p.name}:`)) || calledServers.some(s => s.startsWith(`plugin_${serverKey(p.name)}_`));
  const listings = newestListings(files);
  return {
    sessions: files.length,
    unusedPlugins: plugins.filter(p => !pluginUsed(p)).map(p => p.id),
    unusedServers: servers.filter(s => !usage.servers.has(serverKey(s))),
    plugins: plugins.length,
    servers: servers.length,
    listing: listings ? summarize(listings, usage) : null
  };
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
