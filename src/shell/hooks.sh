#!/usr/bin/env bash
# LeanToken Bash/Zsh Integration Hook (Linux, macOS, Git Bash/WSL on Windows)
# Activate from the repository root:
# source ./src/shell/hooks.sh

# Resolve this file's directory in both bash and zsh
if [ -n "${BASH_SOURCE[0]:-}" ]; then
  __LEAN_HOOK_FILE="${BASH_SOURCE[0]}"
elif [ -n "${ZSH_VERSION:-}" ]; then
  __LEAN_HOOK_FILE="${(%):-%x}"
else
  __LEAN_HOOK_FILE="$0"
fi
__LEAN_JS="$(cd "$(dirname "$__LEAN_HOOK_FILE")/../.." && pwd)/bin/lean.js"
unset __LEAN_HOOK_FILE

__lean() { node "$__LEAN_JS" "$@"; }

# Inside Claude Code the PostToolUse hook already prunes: wrapping there only adds a Node start-up
if [ -z "${CLAUDECODE:-}" ]; then
  git() {
    case "$1" in
      status|st|diff|log) __lean prune git "$@" ;;
      *) command git "$@" ;;
    esac
  }

  pytest() {
    __lean prune pytest "$@"
  }

  # Banner for people only: captured output would carry it into an agent's context
  if [ -t 1 ]; then echo "⚡ LeanToken shell hooks active"; fi
fi
