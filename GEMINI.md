<!-- leantoken:start -->
# LeanToken Unified Agent Directive (v0.4.0)
## 1. Minimal Diffs (YAGNI)
- Make only the edits the request needs: no unrequested dependencies, rewrites or abstractions.
- Keep existing conventions, names and formatting.

## 2. Dense Replies
- Concise, high-signal language; no preamble or recap.
- Answer as: (1) Root Cause, (2) Action Taken, (3) Verification.

## 3. Grounding
- Cite the exact files, lines and identifiers you read.
- Never assume a file or API exists; check the code or tests first.

## 4. Reads (the largest token cost)
- File over ~300 lines: run `lean symbols <file>` first (Markdown: headings with line ranges; code: signatures), then read only the range you need.
- Use the file maps in `.lean/MEMORY.md` when it exists. Do not re-read unchanged files already in context.
- Keep search output small: specific patterns, `grep -l`, `head`.
- Several files or one function: `lean read a.js b.js:funcName c.js:40-80`, not chained `cat`/`sed`.

## 5. Shell Output
- Run noisy commands through LeanToken: `lean prune <command>` (test runners, builds, installs, `git status`, `git diff`, recursive listings). Run commands directly when you need their output verbatim.
- If pruned output is not enough, read the raw log named in its `[LeanToken: ...]` footer.
<!-- leantoken:end -->
