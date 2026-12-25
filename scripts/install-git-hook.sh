#!/usr/bin/env sh
# Put the post-commit hook into a repository you work in.
#   ./scripts/install-git-hook.sh /path/to/repo
set -eu
REPO="${1:-}"
if [ -z "$REPO" ] || [ ! -d "$REPO/.git" ]; then
  echo "Usage: $0 /path/to/a/git/repo" >&2
  exit 2
fi
HERE="$(cd "$(dirname "$0")" && pwd)"

# Git can be told to look somewhere else for hooks. Respect that instead of writing a file git will
# never run, and say so.
HOOKS_DIR="$(git -C "$REPO" config --get core.hooksPath || true)"
case "$HOOKS_DIR" in
  "")
    TARGET="$REPO/.git/hooks/post-commit"
    ;;
  /dev/null)
    echo "This git is configured with core.hooksPath=/dev/null, so no hook can run in it." >&2
    echo "Run: git -C \"$REPO\" config --unset core.hooksPath   (or set it to a real directory) first." >&2
    exit 1
    ;;
  /*)
    TARGET="$HOOKS_DIR/post-commit"
    ;;
  *)
    TARGET="$REPO/$HOOKS_DIR/post-commit"
    ;;
esac
mkdir -p "$(dirname "$TARGET")"
if [ -f "$TARGET" ] && ! grep -q collabboard "$TARGET"; then
  cp "$TARGET" "$TARGET.before-collabboard"
  echo "Kept the existing hook as post-commit.before-collabboard."
fi
cp "$HERE/git-hooks/post-commit" "$TARGET"
chmod +x "$TARGET"
echo "Installed. Now, inside $REPO:"
echo "  git config collabboard.url   http://127.0.0.1:7404/mcp"
echo "  git config collabboard.token <agent token>"
echo "  git config collabboard.task  <task id you claimed>"
