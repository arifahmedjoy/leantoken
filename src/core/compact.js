// Lossless rewrite of large JSON tool results: an array of objects repeats every key in every item,
// so it is shown as {"columns": [...], "rows": [[...]]}. No item, key or value is dropped.

const MIN_CHARS = 1500;            // smaller results are not worth a rewrite
const MAX_CHARS = 2 * 1024 * 1024; // larger ones are left to the host's own limits
const MIN_SAVED_SHARE = 0.15;      // a small gain is not worth showing data in another shape
const ABSENT = '∅';                // marks "this item had no such key"
// Numbers JSON.parse cannot hold exactly (16+ digits, or an exponent): leave such results alone
const UNSAFE_NUMBER = /[:[,]\s*-?(?:[\d.]{16,}|[\d.]+[eE])/;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function tabulate(value, stats) {
  if (Array.isArray(value)) {
    if (value.length >= 3 && value.every(isObject)) {
      const columns = [...new Set(value.flatMap(Object.keys))];
      stats.tables++;
      return { columns, rows: value.map(o => columns.map(c => (Object.prototype.hasOwnProperty.call(o, c) ? tabulate(o[c], stats) : ABSENT))) };
    }
    return value.map(v => tabulate(v, stats));
  }
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tabulate(v, stats)]));
}

/** The compacted form of a JSON text with a one-line note, or null to leave it as it is. */
function compactJson(text) {
  try {
    if (typeof text !== 'string' || text.length < MIN_CHARS || text.length > MAX_CHARS) return null;
    const t = text.trim();
    if ((t[0] !== '{' && t[0] !== '[') || t.includes(ABSENT) || UNSAFE_NUMBER.test(t)) return null;
    const stats = { tables: 0 };
    const body = JSON.stringify(tabulate(JSON.parse(t), stats));
    if (!stats.tables) return null;
    const note = pct => `[LeanToken: -${pct}% tokens, no data dropped: arrays of objects are shown as {columns, rows}; ${ABSENT} = key absent]\n`;
    const saved = 1 - (note(99).length + body.length) / text.length;
    if (saved < MIN_SAVED_SHARE) return null;
    return note(Math.round(saved * 100)) + body;
  } catch {
    return null;
  }
}

/**
 * Compact an MCP tool_response, keeping its shape (a string, or an array of content blocks).
 * Returns { output, rawChars, sentChars } or null when nothing changed.
 */
function compactResponse(response) {
  let rawChars = 0;
  let sentChars = 0;
  const one = text => {
    const out = compactJson(text);
    if (out) { rawChars += text.length; sentChars += out.length; }
    return out;
  };
  let output = null;
  if (typeof response === 'string') {
    output = one(response);
  } else if (Array.isArray(response)) {
    const blocks = response.map(b => {
      const text = b && b.type === 'text' ? one(b.text) : null;
      return text ? { ...b, text } : b;
    });
    if (rawChars) output = blocks;
  }
  return output ? { output, rawChars, sentChars } : null;
}

module.exports = { compactJson, compactResponse, MIN_CHARS };
