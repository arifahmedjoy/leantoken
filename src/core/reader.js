// `lean read`: several files in one call, so an agent does not chain cat/sed. A bare file gives its outline
// (small files are printed whole); `file:name` or `file:from-to` prints just those lines.
const fs = require('fs');
const path = require('path');
const { SymbolIndexer } = require('./symbol_indexer');

const SMALL_BYTES = 4000; // an outline of a file this small saves nothing

/** Split "path:selector"; a drive letter ("C:\x") is part of the path. */
function parseTarget(target) {
  const m = /^(.{2,}):([^:\\/]+)$/.exec(target);
  if (!m || fs.existsSync(target)) return { file: target, pick: null };
  return { file: m[1], pick: m[2] };
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readOne(target, indexer) {
  const { file, pick } = parseTarget(target);
  const content = fs.readFileSync(path.resolve(file), 'utf8');
  const lines = content.split('\n');
  if (content.endsWith('\n')) lines.pop();
  const slice = (from, to) => `== ${file} L${from}-${to} of ${lines.length}\n${lines.slice(from - 1, to).join('\n')}`;
  if (pick) {
    const range = /^(\d+)-(\d+)$/.exec(pick);
    if (range) return slice(Math.max(1, Number(range[1])), Math.min(lines.length, Number(range[2])));
    const symbols = indexer.symbolsFor(content, path.extname(file).toLowerCase());
    const name = new RegExp(`(^|[^\\w$])${esc(pick)}($|[^\\w$])`);
    const hits = symbols.map(s => /^\s*L(\d+)-(\d+) (.*)$/.exec(s)).filter(m => m && name.test(m[3].replace(/ \(~[^)]*tok\)$/, '')) && !m[3].startsWith('export '));
    if (!hits.length) throw new Error(`no symbol or heading named ${pick} in ${file} (run: lean read ${file})`);
    return hits.map(m => slice(Number(m[1]), Number(m[2]))).join('\n');
  }
  if (Buffer.byteLength(content) < SMALL_BYTES) return slice(1, lines.length);
  const res = indexer.outlineForGuard(path.resolve(file), 600);
  if (!res) return slice(1, lines.length); // no outline for this type: the content is what was asked for
  return `== ${file} (${res.lines} lines, ~${res.fullTokens} tok; outline)\n${res.output.split('\n').slice(1).join('\n')}`;
}

/** { output, failed }: a file that cannot be read is reported in place and the others are still printed. */
function read(targets) {
  const indexer = new SymbolIndexer();
  let failed = 0;
  const parts = targets.map(t => {
    try {
      return readOne(t, indexer);
    } catch (e) {
      failed++;
      return `== ${t}\nError: ${e.code === 'ENOENT' ? 'file not found' : e.message}`;
    }
  });
  return { output: parts.join('\n\n'), failed };
}

module.exports = { read, parseTarget };
