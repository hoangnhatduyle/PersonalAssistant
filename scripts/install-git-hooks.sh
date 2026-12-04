#!/bin/sh
# Installs the harness pre-commit gate (scripts/harness-gate.js) into .git/hooks.
# Git hooks live outside version control, so this needs re-running after a
# fresh clone. Wired as the npm "prepare" script so `npm install` does it
# automatically.
set -e
# An upload without .git (a direct `vercel deploy`) has no hooks to install.
if ! ROOT="$(git rev-parse --show-toplevel 2>/dev/null)"; then
  echo "[install-git-hooks] not a git checkout, skipping."
  exit 0
fi
cp "$ROOT/scripts/pre-commit-template.sh" "$ROOT/.git/hooks/pre-commit"
chmod +x "$ROOT/.git/hooks/pre-commit"
echo "[install-git-hooks] pre-commit gate installed."
