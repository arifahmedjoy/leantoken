---
title: Doctor report
description: Generate a health report you can post in a public issue, with no paths, names or e-mail addresses.
---

# Doctor report

`lean doctor --report` prints what a maintainer needs to reproduce a problem and
nothing that identifies you or your project.

```sh
lean doctor --report                    # Markdown on stdout
lean doctor --report --out=report.md    # write it to a file
lean doctor --report --json             # the same data as JSON
```

The exit code is the same as `lean doctor`: 1 when a check failed.

## What it holds

- LeanToken version and install kind (npm, checkout or npx), OS and architecture,
  OS release, Node.js version, the date.
- Every `lean doctor` check with its result (pass, warning, failed) and the fix
  that was suggested.
- Measured counters: prunes, tokens saved, read guards, and whether the read
  guard is active or paused.

## What it never holds

- File contents, commands, transcripts or `.lean/` logs: none of them is read.
- Your project path, home folder, temporary folder, user name or host name.
  They are replaced by `<project>`, `~`, `<tmp>`, `<user>` and `<host>`, with
  either path separator and any letter case.
- Any other absolute path (`<path>`), e-mail address (`<email>`), bearer or
  basic token, or a string of 32 or more token-like characters (`<redacted>`).

Read the report before you post it: the masking is automatic, and a path inside
a name you chose yourself can still read as a word.

## Post it

Open a [new issue](https://github.com/arifahmedjoy/leantoken/issues/new?template=bug_report.yml)
and paste the report. The bug report template asks for it.
