#!/usr/bin/env bash
set -euo pipefail

PLUGIN_NAME="agy-billion-panel"
TARGET_ROOT="${ANTIGRAVITY_GEMINI_DIR:-${HOME}/.gemini}/config/plugins"
TARGET_DIR="${TARGET_ROOT}/${PLUGIN_NAME}"
LEGACY_DIR="${TARGET_ROOT}/bili-panel"
REPO_URL="${AGY_BILLION_PANEL_REPO:-https://github.com/k-ying/agy-billion-panel.git}"

MODE="copy"
CUSTOM_TARGET=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --link)
      MODE="link"
      shift
      ;;
    --dir)
      CUSTOM_TARGET="${2:-}"
      shift 2
      ;;
    -h|--help)
      cat <<'EOF'
Usage: install.sh [--link] [--dir <target_plugins_dir>]

Options:
  --link                 Symlink local checkout into Antigravity plugins dir (for development)
  --dir <dir>            Override Antigravity plugins directory (default: ~/.gemini/config/plugins)
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -n "${CUSTOM_TARGET}" ]]; then
  TARGET_ROOT="${CUSTOM_TARGET}"
  TARGET_DIR="${TARGET_ROOT}/${PLUGIN_NAME}"
fi

# Pre-check Node.js >= 20
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  if [[ "${NODE_MAJOR}" -lt 20 ]]; then
    echo "Warning: Node.js >= 20 is required (detected $(node -v)). Please upgrade Node.js." >&2
  fi
else
  echo "Warning: node was not found in PATH. Antigravity sidecar requires Node.js >= 20." >&2
fi

SCRIPT_DIR=""
if [[ -n "${BASH_SOURCE[0]:-}" && -f "${BASH_SOURCE[0]}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

mkdir -p "${TARGET_ROOT}"

install_from_local() {
  local src="$1"
  if [[ "${MODE}" == "link" ]]; then
    if [[ -e "${TARGET_DIR}" || -L "${TARGET_DIR}" ]]; then
      rm -rf "${TARGET_DIR}"
    fi
    ln -s "${src}" "${TARGET_DIR}"
    echo "Linked ${TARGET_DIR} -> ${src}"
  else
    rm -rf "${TARGET_DIR}"
    mkdir -p "${TARGET_DIR}"
    local entries=(
      plugin.json
      mcp_config.json
      package.json
      assets
      sidecars
      scripts
      install.sh
      install.ps1
      README.md
      README.zh-CN.md
      AInstall.md
      CHANGELOG.md
      LICENSE
    )
    for entry in "${entries[@]}"; do
      if [[ -e "${src}/${entry}" ]]; then
        cp -R "${src}/${entry}" "${TARGET_DIR}/"
      fi
    done
    echo "Installed ${PLUGIN_NAME} -> ${TARGET_DIR}"
  fi
}

install_from_remote() {
  if ! command -v git >/dev/null 2>&1; then
    echo "Error: git is required for remote installation." >&2
    exit 1
  fi
  if [[ -d "${TARGET_DIR}/.git" ]]; then
    echo "Updating existing git install at ${TARGET_DIR}..."
    git -C "${TARGET_DIR}" pull --ff-only
  else
    rm -rf "${TARGET_DIR}"
    git clone --depth 1 "${REPO_URL}" "${TARGET_DIR}"
  fi
  echo "Installed ${PLUGIN_NAME} -> ${TARGET_DIR}"
}

if [[ -n "${SCRIPT_DIR}" && -f "${SCRIPT_DIR}/plugin.json" ]]; then
  install_from_local "${SCRIPT_DIR}"
else
  install_from_remote
fi

if [[ -d "${LEGACY_DIR}" || -L "${LEGACY_DIR}" ]]; then
  echo ""
  echo "Note: legacy plugin directory detected at ${LEGACY_DIR}."
  echo "You can uninstall it with: agy plugin uninstall bili-panel"
fi

if command -v agy >/dev/null 2>&1; then
  echo ""
  echo "Validating plugin with agy CLI..."
  agy plugin validate --strict "${TARGET_DIR}"
fi

echo ""
echo "Done! Open Antigravity and toggle 'agy-billion-panel' in the auxiliary sidebar."
if [[ "$(uname -s)" == "Darwin" ]]; then
  echo "Tip: Create the on-demand macOS launcher via Settings or: ${TARGET_DIR}/scripts/create-macos-launcher.sh"
elif [[ "$(uname -s)" == "Linux" ]]; then
  echo "Tip: Create the on-demand Linux launcher via Settings or: ${TARGET_DIR}/scripts/create-linux-launcher.sh"
fi
