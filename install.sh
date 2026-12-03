#!/usr/bin/env bash
set -euo pipefail

PLUGIN_NAME="agy-billion-panel"
TARGET_ROOT="${HOME}/.gemini/config/plugins"
TARGET_DIR="${TARGET_ROOT}/${PLUGIN_NAME}"
LEGACY_DIR="${TARGET_ROOT}/bili-panel"
LINK_MODE=0
REPO_URL="${AGY_BILLION_PANEL_REPO:-https://github.com/k-ying/agy-billion-panel.git}"

usage() {
  cat <<EOF
Usage: ./install.sh [options]

Options:
  --link          Symlink local repository into ${TARGET_DIR} (recommended for development)
  --dir <path>    Override Antigravity plugins directory (default: ${TARGET_ROOT})
  -h, --help      Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --link)
      LINK_MODE=1
      shift
      ;;
    --dir)
      TARGET_ROOT="$2"
      TARGET_DIR="${TARGET_ROOT}/${PLUGIN_NAME}"
      LEGACY_DIR="${TARGET_ROOT}/bili-panel"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR=""
if [[ -n "${BASH_SOURCE[0]:-}" && -f "${BASH_SOURCE[0]}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

mkdir -p "${TARGET_ROOT}"

if [[ -n "${SCRIPT_DIR}" && -f "${SCRIPT_DIR}/plugin.json" ]]; then
  if [[ "${LINK_MODE}" -eq 1 ]]; then
    if [[ -e "${TARGET_DIR}" || -L "${TARGET_DIR}" ]]; then
      rm -rf "${TARGET_DIR}"
    fi
    ln -s "${SCRIPT_DIR}" "${TARGET_DIR}"
    echo "Linked ${TARGET_DIR} -> ${SCRIPT_DIR}"
  else
    if [[ "${SCRIPT_DIR}" == "${TARGET_DIR}" ]]; then
      echo "Already located at ${TARGET_DIR}"
    else
      rm -rf "${TARGET_DIR}"
      mkdir -p "${TARGET_DIR}"
      cp -R "${SCRIPT_DIR}/plugin.json" "${SCRIPT_DIR}/mcp_config.json" "${SCRIPT_DIR}/assets" "${SCRIPT_DIR}/sidecars" "${TARGET_DIR}/"
      if [[ -f "${SCRIPT_DIR}/README.md" ]]; then
        cp "${SCRIPT_DIR}/README.md" "${TARGET_DIR}/"
      fi
      echo "Installed ${PLUGIN_NAME} -> ${TARGET_DIR}"
    fi
  fi
else
  if ! command -v git >/dev/null 2>&1; then
    echo "git is required for remote installation." >&2
    exit 1
  fi
  if [[ -d "${TARGET_DIR}/.git" ]]; then
    git -C "${TARGET_DIR}" pull --ff-only
  else
    rm -rf "${TARGET_DIR}"
    git clone --depth 1 "${REPO_URL}" "${TARGET_DIR}"
  fi
  echo "Installed ${PLUGIN_NAME} from ${REPO_URL} -> ${TARGET_DIR}"
fi

if command -v agy >/dev/null 2>&1; then
  echo "Validating plugin bundle..."
  agy plugin validate --strict "${TARGET_DIR}"
fi

if [[ -d "${LEGACY_DIR}" ]]; then
  echo ""
  echo "Note: Legacy plugin directory detected at ${LEGACY_DIR}."
  echo "Uninstall 'bili-panel' in Antigravity Customizations (or run: agy plugin uninstall bili-panel)"
  echo "to avoid duplicate Billion Context entries in the sidebar."
fi

echo ""
echo "Done! Open Antigravity and toggle 'agy-billion-panel' in the auxiliary sidebar."
