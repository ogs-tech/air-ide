#!/usr/bin/env bash
set -euo pipefail

# Install (or remove) a double-clickable "AIR IDE.command" on the Desktop that runs
# scripts/dev-app.sh from this checkout. macOS only.
#   scripts/install-shortcut.sh            install / refresh
#   scripts/install-shortcut.sh --remove   delete the shortcut

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET="${AIR_IDE_SHORTCUT_DIR:-${HOME}/Desktop}/AIR IDE.command"
MARKER="# air-ide-shortcut"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "The shortcut is macOS only. See docs/product/get-started/how-to/create-app-shortcut.md." >&2
  exit 1
fi

# Never overwrite or delete a file the user made themselves.
if [[ -e "${TARGET}" ]] && ! grep -qF "${MARKER}" "${TARGET}"; then
  echo "${TARGET} exists and was not created by this script; leaving it alone." >&2
  exit 1
fi

if [[ "${1:-}" == "--remove" ]]; then
  rm -f "${TARGET}"
  echo "Removed ${TARGET}"
  exit 0
fi

mkdir -p "$(dirname "${TARGET}")"
printf '#!/bin/bash\n%s\nexec bash %q\n' "${MARKER}" "${SCRIPT_DIR}/dev-app.sh" > "${TARGET}"
chmod +x "${TARGET}"
echo "Installed ${TARGET}"
echo "Recreate it if you move or rename this folder: npm run install:shortcut"
