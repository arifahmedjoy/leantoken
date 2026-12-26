// What fills a session's starting context, and whether it is ever used. Claude Code records the listings it sends
// (deferred tool names, MCP instructions, agent types, skills) as `attachment` entries in each session file.
const fs = require('fs');

const tok = chars => Math.ceil(chars / 3.8); // same estimate as the pruner

/** Server key as it appears in tool names (mcp__<key>__tool): "claude.ai AHS Coolify" -> claude_ai_AHS_Coolify. */
const serverKey = name => String(name).replace(/[^A-Za-z0-9_-]/g, '_');
const toolServer = name => { const m = /^mcp__(.+?)__/.exec(name); return m ? m[1] : null; };

/**
 * The listings of one session file, or null when it records none. Later "delta" entries add to and remove from
 * the earlier ones; re-announcing a name replaces it, so nothing is counted twice.
 */
function readListings(file) {
  const tools = new Map(), instructions = new Map(), agents = new Map();
  let skills = 0, skillCount = 0, found = false, text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const each = (names, lines, map) => (names || []).forEach((n, i) => map.set(n, String((lines && lines[i]) || n).length + 1));
  for (const line of text.split('\n')) {
    if (!line.includes('"attachment"')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const a = o.attachment;
    if (!a || o.isSidechain) continue;
    if (a.type === 'deferred_tools_delta') { found = true; each(a.addedNames, a.addedLines, tools); (a.removedNames || []).forEach(n => tools.delete(n)); }
    else if (a.type === 'mcp_instructions_delta') { found = true; each(a.addedNames, a.addedBlocks, instructions); (a.removedNames || []).forEach(n => instructions.delete(n)); }
    else if (a.type === 'agent_listing_delta') { found = true; each(a.addedTypes, a.addedLines, agents); (a.removedTypes || []).forEach(n => agents.delete(n)); }
    else if (a.type === 'skill_listing' && typeof a.content === 'string') {
      found = true;
      skills = a.isInitial ? a.content.length : skills + a.content.length;
      skillCount = a.isInitial ? a.skillCount || 0 : skillCount + (a.skillCount || 0);
    }
  }
  return found ? { tools, instructions, agents, skills, skillCount } : null;
}

/** Listings of the first file (newest first) that records any. */
function newestListings(files) {
  for (const f of files) {
    const l = readListings(f);
    if (l) return l;
  }
  return null;
}

/**
 * What was actually called in these session files: MCP server keys, agent types, and plugin names (a skill,
 * agent or slash command `plugin:thing`, or a tool of its MCP server). Only tool calls and typed commands count:
 * the listings in the same files name everything that is merely available.
 */
function scanUsage(files) {
  const servers = new Set(), agents = new Set(), names = new Set();
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      const command = line.includes('<command-name>');
      if (!command && !line.includes('"tool_use"')) continue;
      if (command) for (const m of line.matchAll(/<command-name>\/?([A-Za-z0-9_.-]+:[A-Za-z0-9_.:-]+)<\/command-name>/g)) names.add(m[1]);
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      const content = o && o.message && o.message.content;
      if (!Array.isArray(content)) continue;
      for (const b of content) {
        if (!b || b.type !== 'tool_use' || typeof b.name !== 'string') continue;
        const input = b.input || {};
        const server = toolServer(b.name);
        if (server) servers.add(server);
        if (b.name === 'Skill' && input.skill) names.add(String(input.skill));
        if ((b.name === 'Agent' || b.name === 'Task') && input.subagent_type) { agents.add(String(input.subagent_type)); names.add(String(input.subagent_type)); }
      }
    }
  }
  return { servers, agents, names };
}

/** How to stop a server from being loaded, by where it comes from. */
function howToRemove(key) {
  if (key.startsWith('claude_ai_')) return 'claude.ai connector settings';
  if (key.startsWith('plugin_')) return 'disable its plugin with /plugin';
  return 'claude mcp remove <name>';
}

/** Token estimates per MCP server, agent listing and skill listing, marked used or not against `usage`. */
function summarize(listings, usage) {
  const servers = new Map();
  const entry = key => servers.get(key) || servers.set(key, { server: key, tools: 0, tokens: 0 }).get(key);
  let builtIn = 0;
  for (const [name, chars] of listings.tools) {
    const key = toolServer(name);
    if (!key) { builtIn += chars; continue; }
    const e = entry(key);
    e.tools++;
    e.tokens += chars;
  }
  for (const [name, chars] of listings.instructions) entry(serverKey(name)).tokens += chars;
  const list = [...servers.values()]
    .map(e => ({ server: e.server, tools: e.tools, tokens: tok(e.tokens), used: usage.servers.has(e.server), remove: howToRemove(e.server) }))
    .sort((a, b) => b.tokens - a.tokens);
  let agentChars = 0, unusedAgentChars = 0, unusedAgents = 0;
  for (const [name, chars] of listings.agents) {
    agentChars += chars;
    if (!usage.agents.has(name)) { unusedAgents++; unusedAgentChars += chars; }
  }
  const unused = list.filter(e => !e.used);
  return {
    servers: list,
    builtInToolTokens: tok(builtIn),
    unusedServers: unused.length,
    unusedServerTokens: unused.reduce((n, e) => n + e.tokens, 0),
    agents: { types: listings.agents.size, tokens: tok(agentChars), unused: unusedAgents, unusedTokens: tok(unusedAgentChars) },
    skills: { count: listings.skillCount, tokens: tok(listings.skills) }
  };
}

module.exports = { readListings, newestListings, scanUsage, summarize, serverKey };
