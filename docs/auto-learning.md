---
title: Auto-learning
description: What LeanToken learns from your own sessions, how it decides, and what it cannot change.
---

# Auto-learning

LeanToken learns from the Claude Code sessions recorded on your machine
(`~/.claude/projects/`). Nothing is sent anywhere, and nothing is added to the
agent's context while learning runs.

## What it learns

| What | Where it is kept | How it decides |
| :--- | :--- | :--- |
| Files read 3+ times | `.lean/MEMORY.md`, with a section map or signatures | Counted in the project's 10 newest sessions |
| Shell commands that failed | `.lean/MEMORY.md`, with how often and the first error line | Counted in the same sessions; secrets masked |
| Test and build commands that worked | `.lean/MEMORY.md`, "Commands that worked" | Single-line commands that succeeded 3+ times; secrets masked |
| Files that are needed whole | LeanToken's config folder (read guard state) | A file read whole again twice after an outline is never guarded again |
| Output the agent re-reads raw | `.lean/learned.json` | A command whose pruned output is followed by a raw-log read is no longer pruned |
| Whether the read guard pays | `.lean/learned.json` (`guard`) | `lean audit`'s measured net effect, below |

## The read guard decision

Each time the guard answers a large read with an outline, the agent pays one
extra API call plus the outline. It pays back only when the agent then reads a
section instead of the whole file. `lean learn` measures this on the project's 30 newest sessions:

- Fewer than 6 denies: no decision.
- Net effect negative (saved minus cost, in input-equivalent tokens): the guard
  is **paused for 14 days** in that project. `lean doctor` shows the date.
- After 14 days, or when the net is positive: the guard is active and measured
  again.

Across all sessions recorded on one machine since 2026-11-25, 29 of 51 denies
were followed by a whole-file read, and the net was between -0.82M and +0.14M
input-equivalent tokens (under 0.1% of spend either way). That is why the guard
now judges itself per project instead of staying on by default.

## What learning cannot change

Learning acts on shell output, file reads and MCP results. In 124 recorded
sessions those were 11.6% of spend; the context carried into each call is the
rest. Run `lean audit` (one project) or `lean audit --all` (every project on this
machine) for the same numbers on your own sessions.

## Refresh

`lean learn` refreshes it now. The `SessionStart` hook refreshes it in the
background when newer sessions exist and `.lean/MEMORY.md` is over an hour old.

## Privacy

Learning reads only the session files Claude Code already keeps on your
machine. Results stay in `.lean/` (git-ignored) and LeanToken's config folder.
Commands and error lines pass through a redactor for tokens, passwords, URL
credentials and known key formats before they are written, and commands that
still contain a masked value are not remembered at all.

## Check what it decided

```sh
lean doctor      # shows the read guard as active or paused, with the date
lean audit       # the read guard section: outcomes and net effect
```
