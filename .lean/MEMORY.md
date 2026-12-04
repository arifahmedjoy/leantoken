# Project Memory (LeanToken)
<!-- Written by `lean learn` from the last 4 session(s). Re-run to refresh; edits here are overwritten. -->

## 1. Hot files: read a section, not the whole file
- `src/core/rules.js`: read 50 times.
```
  L10-10 const fwd = (p) => ... (~13 tok)
  L13-92 function writeJsonAtomic(file, data) (~995 tok)
  L93-123 function expandOnly(names) (~449 tok)
  L124-551 class CognitiveShaper (~5.6k tok)
    L125-128 method constructor()
    L129-159 method buildRules(hooked)
    L160-164 method getRules()
    L165-177 method applyBlock(existing, block)
    L178-187 method findLegacy(text)
    L188-199 method stripBlock(text, front = '')
    L200-214 method hasForeignContent(p, depth = 0)
    L215-222 method homeHas(home, signal)
    L223-245 method detectHosts(cwd, home)
    L246-261 method hookGroups()
      L249-249 const handler = (rule) => ...
    L262-272 method hookEvents()
    L273-276 method isOurHook(h)
    L277-282 method withoutOurHooks(list)
    L283-287 method readSettings(settingsPath)
    L288-297 method hasClaudeHook(settingsPath)
    L298-309 method claudeHookCurrent(settingsPath)
      L299-299 const filters = (groups) => ...
    L310-333 method installClaudeHook(settingsPath)
    L334-353 method setContextCap(settingsPath, cap)
    L354-372 method removeClaudeHook(settingsPath)
  ... 11 more (lean symbols src/core/rules.js)
```
- `bin/lean.js`: read 27 times.
```
  L16-16 const paint = (text) => ... (~19 tok)
  L18-55 function printHelp() (~570 tok)
  L56-253 function parseOnly() (~2.1k tok)
    L128-253 const quote = (a) => ...
```
- `src/core/telemetry.js`: read 19 times.
```
  L10-179 class Telemetry (~1.9k tok)
    L155-179 const finish = () => ...
  L180-193 function safeDir(dir, base = path.dirname(dir) (~148 tok)
  L194-194 export Telemetry (~11 tok)
  L194-194 export safeDir (~11 tok)
```
- `src/core/hooks.js`: read 17 times.
```
  L33-42 function normalizeCommand(command) (~131 tok)
  L43-46 function learnedPath(cwd) (~23 tok)
  L47-59 function loadLearned(cwd) (~113 tok)
  L60-73 function saveLearned(cwd, data, file = learnedPath(cwd) (~108 tok)
  L74-81 function safeDir(dir) (~80 tok)
  L82-88 function guardPath(cwd) (~93 tok)
  L89-99 function recordRawRead(cwd, slug) (~101 tok)
  L100-154 function claudePostToolUse(payload, options = {}) (~622 tok)
  L155-167 function compactMcp(payload, cwd) (~187 tok)
  L168-189 function recordIfSetUp(cwd, record) (~346 tok)
  L190-256 function claudePreToolUse(payload, options = {}) (~1.1k tok)
    L239-239 const kTok = (n) => ...
  L257-281 function claudeSessionStart(payload, options = {}) (~288 tok)
  L282-282 export claudePostToolUse (~45 tok)
  L282-282 export claudePreToolUse (~45 tok)
  L282-282 export claudeSessionStart (~45 tok)
  L282-282 export normalizeCommand (~45 tok)
  L282-282 export AUTO_ROUTES (~45 tok)
  L282-282 export RAW_READS_TO_BACK_OFF (~45 tok)
  L282-282 export RETRIES_TO_BACK_OFF (~45 tok)
  L282-282 export GUARD_MIN_BYTES (~45 tok)
```
- `src/core/pruner.js`: read 17 times.
```
  L13-316 class CommandPruner (~2.9k tok)
    L14-18 method constructor(options = {})
    L19-35 method estimateTokens(text)
    L36-51 method spool(command, rawOutput)
    L52-109 method prune(command, rawOutput)
    L110-122 method normalizeTerminal(output)
    L123-135 method collapseRepeats(lines)
    L136-149 method pruneBuildOutput(output)
    L150-164 method route(command, rawOutput = '')
    L165-209 method pruneGitStatus(output)
    L210-236 method pruneGitDiff(output)
    L237-245 method pruneGitLog(output)
    L246-272 method pruneTestOutput(output)
    L273-293 method pruneDirectoryListing(output)
    L294-309 method pruneJson(output)
    L310-316 method pruneGeneric(output)
  L317-317 export CommandPruner (~13 tok)
  L317-317 export MAX_LOGS (~13 tok)
```
- `src/core/symbol_indexer.js`: read 16 times.
```
  L13-579 class SymbolIndexer (~6.0k tok)
    L14-18 method estimateTokens(text)
    L19-52 method extract(filePath)
    L53-65 method codeExtractorFor(ext)
    L66-82 method symbolsFor(content, ext)
    L83-129 method withLineRanges(content, extractor)
    L130-145 method isOneLineStatement(lines, i)
    L146-162 method extractCommonJsExports(code)
    L163-203 method outlineForGuard(filePath, maxTokens = 600)
      L179-179 const indentOf = (t) => ...
      L181-181 const size = (arr) => ...
        L191-191 const more = (n) => ...
    L204-245 method extractJavaScriptSymbols(code, skipExports = false)
    L246-268 method extractPythonSymbols(code)
    L269-293 method extractPhpSymbols(code)
    L294-314 method extractJavaLikeSymbols(code)
    L315-336 method extractGoSymbols(code)
    L337-357 method extractRustSymbols(code)
    L358-378 method extractRubySymbols(code)
    L379-399 method extractKotlinSymbols(code)
    L400-421 method extractSwiftSymbols(code)
    L422-444 method extractJsonSchema(code)
    L445-467 method jsonKeyLines(code)
    L468-473 method countLines(text)
    L474-477 method asRanges(entries, lineCount)
  ... 8 more (lean symbols src/core/symbol_indexer.js)
```
- `test/hooks.test.js`: read 15 times.
```
  L10-30 function testRoutingFalsePositives() (~380 tok)
  L31-43 function testBuildAndTerminal() (~249 tok)
  L44-58 function testBoundedLogs() (~224 tok)
  L59-95 function testClaudeHook() (~835 tok)
    L71-71 const readLog = () => ...
    L78-78 const call = (command) => ...
  L96-173 function testReadGuard() (~1.6k tok)
    L98-98 const fn = (i) => ...
    L104-104 const read = (input, now) => ...
    L123-123 const rows = (n) => ...
  L174-195 function testSessionStartLearn() (~359 tok)
  L196-226 function testInstallAllEventsAndCap() (~504 tok)
  L227-260 function testMcpCompaction() (~482 tok)
    L231-231 const call = (response) => ...
    L249-260 method run()
```
- `CHANGELOG.md`: read 13 times.
```
  L1-159 # Changelog (~4.7k tok)
    L8-23 ## [Unreleased] (~574 tok)
      L10-12 ### Added (~152 tok)
      L13-17 ### Changed (~282 tok)
      L18-23 ### Fixed (~137 tok)
    L24-38 ## [0.4.2] - 2026-11-26 (~496 tok)
      L26-30 ### Added (~205 tok)
      L31-38 ### Changed (~285 tok)
    L39-43 ## [0.4.1] - 2026-11-26 (~66 tok)
      L41-43 ### Fixed (~60 tok)
    L44-68 ## [0.4.0] - 2026-11-26 (~984 tok)
      L46-55 ### Added (~607 tok)
      L56-61 ### Changed (~190 tok)
      L62-65 ### Fixed (~140 tok)
      L66-68 ### Not built (~42 tok)
    L69-77 ## [0.3.1] - 2026-11-26 (~128 tok)
      L71-73 ### Added (~29 tok)
      L74-77 ### Fixed (~92 tok)
    L78-102 ## [0.3.0] - 2026-11-26 (~1.0k tok)
      L80-87 ### Added (~384 tok)
      L88-96 ### Changed (~475 tok)
      L97-102 ### Fixed (~138 tok)
    L103-107 ## [0.2.1] - 2026-11-26 (~101 tok)
      L105-107 ### Fixed (~94 tok)
    L108-139 ## [0.2.0] - 2026-11-26 (~974 tok)
  ... 5 more (lean symbols CHANGELOG.md)
```
- `README.md`: read 13 times.
```
  L1-171 # LeanToken (Token Optimization for AI Coding Agents) (~2.8k tok)
    L13-49 ## The Core Philosophy: Prevention > In-Flight Compression (~1.0k tok)
      L17-22 ### Trade-offs to Evaluate with In-Flight Compression: (~191 tok)
      L23-31 ### The LeanToken Strategy (~355 tok)
      L32-49 ### Measured results (~394 tok)
    L50-70 ## Repository Structure (~293 tok)
    L71-81 ## Quick Comparison (~289 tok)
    L82-127 ## Getting started (~446 tok)
    L128-161 ## Development (~399 tok)
    L162-171 ## Acknowledgments & Inspiration (~191 tok)
```
- `docs/usage.md`: read 13 times.
```
  L6-206 # Using LeanToken (~2.9k tok)
    L11-23 ## Run from a checkout (~85 tok)
    L24-178 ## Commands (~2.5k tok)
    L179-199 ## Optional shell hooks (~168 tok)
    L200-206 ## Local data (~85 tok)
```

## 2. Commands that failed
- `python - <<'EOF'` failed (2×), first error line: `/usr/bin/bash: -c: line 107: unexpected EOF while looking for matching '''`
