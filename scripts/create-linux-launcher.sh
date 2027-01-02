#!/usr/bin/env bash
set -euo pipefail

# Creates an independent Linux on-demand launcher:
#   - Wrapper binary:  ~/.local/bin/antigravity-cdp
#   - Desktop entry:   ~/.local/share/applications/antigravity-cdp.desktop
# Features:
#   - Starts an isolated billion-context proxy on demand (default 127.0.0.1:18789)
#   - Launches Antigravity with CLOUD_CODE_URL + --remote-debugging-port=0
#   - Cleans AppImage mount-point env pollution when needed
#   - Automatically stops the isolated proxy after Antigravity exits

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "This helper script is intended for Linux only." >&2
  exit 1
fi

BILI_HOST="${BILI_HOST:-127.0.0.1}"
BILI_PORT="${BILI_PORT:-18789}"
BILI_PREFIX="${BILI_PREFIX:-${HOME}/.local}"
XDG_DATA_HOME="${XDG_DATA_HOME:-${HOME}/.local/share}"
WRAPPER_BIN="${AGY_LINUX_LAUNCHER_BIN:-${HOME}/.local/bin/antigravity-cdp}"
DESKTOP_DIR="${XDG_DATA_HOME}/applications"
DESKTOP_FILE="${DESKTOP_DIR}/antigravity-cdp.desktop"

detect_antigravity_bin() {
  if [[ -n "${AGY_APP_BIN:-}" && -x "${AGY_APP_BIN}" ]]; then
    echo "${AGY_APP_BIN}"
    return 0
  fi

  local direct_candidates=(
    "/usr/bin/antigravity"
    "/usr/local/bin/antigravity"
    "/opt/Antigravity/antigravity-app"
    "/opt/Antigravity/antigravity"
    "/opt/antigravity/antigravity-app"
    "/opt/antigravity/antigravity"
    "${HOME}/.local/bin/antigravity"
  )
  for cand in "${direct_candidates[@]}"; do
    if [[ -x "${cand}" ]]; then
      echo "${cand}"
      return 0
    fi
  done

  if command -v antigravity >/dev/null 2>&1; then
    command -v antigravity
    return 0
  fi

  # Check AppImages in ~/Applications
  if [[ -d "${HOME}/Applications" ]]; then
    local appimg
    appimg="$(find "${HOME}/Applications" -maxdepth 2 -type f -iname '*antigravity*.appimage' 2>/dev/null | head -n 1 || true)"
    if [[ -n "${appimg}" && -x "${appimg}" ]]; then
      echo "${appimg}"
      return 0
    fi
  fi

  # Inspect existing .desktop entries (skipping our own antigravity-cdp.desktop)
  local desktop_dirs=("${XDG_DATA_HOME}/applications" "/usr/local/share/applications" "/usr/share/applications")
  for d in "${desktop_dirs[@]}"; do
    [[ -d "${d}" ]] || continue
    for f in "${d}"/*antigravity*.desktop "${d}"/*Antigravity*.desktop; do
      [[ -f "${f}" ]] || continue
      [[ "$(basename "${f}")" == "antigravity-cdp.desktop" ]] && continue
      local exec_line bin_path
      exec_line="$(grep -m 1 '^Exec=' "${f}" | sed 's/^Exec=//')"
      bin_path="$(printf '%s' "${exec_line}" | awk '{print $1}' | tr -d '"')"
      if [[ -n "${bin_path}" && -x "${bin_path}" ]]; then
        echo "${bin_path}"
        return 0
      fi
    done
  done

  return 1
}

detect_antigravity_icon() {
  local desktop_dirs=("${XDG_DATA_HOME}/applications" "/usr/local/share/applications" "/usr/share/applications")
  for d in "${desktop_dirs[@]}"; do
    [[ -d "${d}" ]] || continue
    for f in "${d}"/*antigravity*.desktop "${d}"/*Antigravity*.desktop; do
      [[ -f "${f}" ]] || continue
      [[ "$(basename "${f}")" == "antigravity-cdp.desktop" ]] && continue
      local icon
      icon="$(grep -m 1 '^Icon=' "${f}" | sed 's/^Icon=//' || true)"
      if [[ -n "${icon}" ]]; then
        echo "${icon}"
        return 0
      fi
    done
  done
  echo "antigravity"
}

TARGET_BIN="$(detect_antigravity_bin || true)"
if [[ -z "${TARGET_BIN}" ]]; then
  echo "Antigravity executable not found. Set AGY_APP_BIN=/path/to/antigravity and retry." >&2
  exit 1
fi

resolve_node_bin() {
  local cand="${AGY_NODE_BIN:-}"
  if [[ -n "${cand}" && -x "${cand}" ]]; then
    local base
    base="$(basename "${cand}")"
    if [[ "${base}" == "node" || "${base}" =~ ^node[0-9]+(\.[0-9]+)*$ ]]; then
      echo "${cand}"
      return 0
    fi
  fi
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  echo "${BILI_PREFIX}/bin/node"
}

ICON_NAME="$(detect_antigravity_icon)"
NODE_BIN="$(resolve_node_bin)"
BILI_BIN="${BILI_PREFIX}/bin/bili"
URL_HOST="${BILI_HOST}"
if [[ "${URL_HOST}" == "::1" ]]; then
  URL_HOST="[::1]"
fi

mkdir -p "$(dirname "${WRAPPER_BIN}")" "${DESKTOP_DIR}"

cat > "${WRAPPER_BIN}" <<EOF
#!/usr/bin/env bash
set -euo pipefail

BILI_HOST="${BILI_HOST}"
BILI_PORT="${BILI_PORT}"
BILI_URL="http://${URL_HOST}:\${BILI_PORT}"
BILI_BIN="${BILI_BIN}"
BILI_ENTRY="${BILI_PREFIX}/lib/node_modules/billion-context/dist/index.js"
NODE_BIN="${NODE_BIN}"
TARGET_BIN="${TARGET_BIN}"

if [[ ! -x "\${NODE_BIN}" ]]; then
  for _cand in "\$(command -v node 2>/dev/null || true)" "/usr/local/bin/node" "/usr/bin/node" "\${HOME}/.local/bin/node"; do
    if [[ -n "\${_cand}" && -x "\${_cand}" ]]; then
      NODE_BIN="\${_cand}"
      break
    fi
  done
fi

TARGET_REAL_BIN="\$(readlink -f "\${TARGET_BIN}" 2>/dev/null || printf '%s' "\${TARGET_BIN}")"
TARGET_BASE="\$(basename "\${TARGET_BIN}")"
TARGET_REAL_BASE="\$(basename "\${TARGET_REAL_BIN}")"

BILI_CONFIG="\${XDG_CONFIG_HOME:-\${HOME}/.config}/billion-context/antigravity.json"
BILI_SESSIONS="\${XDG_DATA_HOME:-\${HOME}/.local/share}/billion-context-antigravity"
BILI_STATE="\${XDG_STATE_HOME:-\${HOME}/.local/state}/billion-context-antigravity"
BILI_LOG="\${BILI_STATE}/bili.log"
BILI_PID_FILE="\${BILI_STATE}/bili.pid"
WATCHER_PID_FILE="\${BILI_STATE}/watcher.pid"

mkdir -p "\${BILI_SESSIONS}" "\${BILI_STATE}"

probe_health() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 1 "\${BILI_URL}/__bili/health" >/dev/null 2>&1
  else
    "\${NODE_BIN}" -e 'fetch(process.argv[1], { signal: AbortSignal.timeout(1000) }).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))' "\${BILI_URL}/__bili/health" >/dev/null 2>&1
  fi
}

BILI_SCRIPT=""
if [[ -f "\${BILI_ENTRY}" ]]; then
  BILI_SCRIPT="\${BILI_ENTRY}"
elif [[ -f "\${BILI_BIN}" || -x "\${BILI_BIN}" ]]; then
  BILI_SCRIPT="\${BILI_BIN}"
fi

if [[ -n "\${BILI_SCRIPT}" ]]; then
  if ! probe_health; then
    PATH="${BILI_PREFIX}/bin:\${HOME}/.local/bin:/usr/local/bin:/usr/bin:/bin" \\
    BILI_CONFIG_FILE="\${BILI_CONFIG}" \\
    BILI_SESSIONS_DIR="\${BILI_SESSIONS}" \\
    ACP_LOG_FILE="\${BILI_LOG}" \\
    nohup "\${NODE_BIN}" "\${BILI_SCRIPT}" start --host "\${BILI_HOST}" --port "\${BILI_PORT}" </dev/null >>"\${BILI_STATE}/stdout.log" 2>&1 &
    echo \$! > "\${BILI_PID_FILE}"

    for _ in \$(seq 1 30); do
      if probe_health; then
        break
      fi
      sleep 0.1
    done
  fi
fi

# Strip inherited AppImage / Electron-node env pollution so launched children run cleanly
if [[ "\${APPDIR:-}" == /tmp/.mount_* ]]; then unset APPDIR; fi
if [[ "\${APPIMAGE:-}" == /tmp/.mount_* ]]; then unset APPIMAGE; fi
unset ELECTRON_RUN_AS_NODE

PROXY_ACTIVE=0
if probe_health; then
  PROXY_ACTIVE=1
  export CLOUD_CODE_URL="\${BILI_URL}/bili/https://daily-cloudcode-pa.googleapis.com"
fi

nohup "\${TARGET_BIN}" --remote-debugging-port=0 "\$@" </dev/null >/dev/null 2>&1 &

if [[ "\${PROXY_ACTIVE}" -eq 0 ]]; then
  exit 0
fi

NEED_WATCHER=1
if [[ -f "\${WATCHER_PID_FILE}" ]]; then
  OLD_WPID="\$(tr -dc '0-9' < "\${WATCHER_PID_FILE}" 2>/dev/null || true)"
  if [[ -n "\${OLD_WPID}" ]] && kill -0 "\${OLD_WPID}" 2>/dev/null; then
    OLD_WCMD="\$(ps -p "\${OLD_WPID}" -o args= 2>/dev/null || true)"
    if [[ "\${OLD_WCMD}" == *"agy-bili-watcher-v3"* ]]; then
      NEED_WATCHER=0
    elif [[ "\${OLD_WCMD}" == *"agy-bili-watcher"* || "\${OLD_WCMD}" == *"agy_alive"* || "\${OLD_WCMD}" == *"WATCHER_PID_FILE"* ]]; then
      # Replace legacy or older watcher versions cleanly
      kill -TERM "\${OLD_WPID}" 2>/dev/null || true
    fi
  fi
fi

if [[ "\${NEED_WATCHER}" -eq 1 ]]; then
  nohup bash -c '
    BILI_PID_FILE="\$1"
    WATCHER_PID_FILE="\$2"
    TARGET_BIN="\$3"
    TARGET_BASE="\$4"
    TARGET_REAL_BIN="\$5"
    TARGET_REAL_BASE="\$6"
    echo \$\$ > "\$WATCHER_PID_FILE"
    agy_alive() {
      local bpid=""
      if [[ -f "\$BILI_PID_FILE" ]]; then
        bpid="\$(tr -dc '\''0-9'\'' < "\$BILI_PID_FILE" 2>/dev/null || true)"
      fi
      ps -eo pid=,args= | awk -v wpid="\$\$" -v bpid="\$bpid" -v tbin="\$TARGET_BIN" -v tbase="\$TARGET_BASE" -v treal="\$TARGET_REAL_BIN" -v trealbase="\$TARGET_REAL_BASE" '\''
        {
          pid = \$1
          if (pid == wpid || (bpid != "" && pid == bpid)) next
          cmd = \$0
          sub(/^[ \t]*[0-9]+[ \t]+/, "", cmd)
          if (index(cmd, "billion-context") > 0 || index(cmd, "antigravity-cdp") > 0 || index(cmd, "agy-bili-watcher") > 0) next
          if (cmd ~ /(^|[ \t\\/])bili([ \t]|\$)/) next
          if (tbin != "" && index(cmd, tbin) == 1) {
            nextch = substr(cmd, length(tbin) + 1, 1)
            if (nextch == "" || nextch ~ /[ \t]/) { found = 1; exit }
          }
          if (treal != "" && index(cmd, treal) == 1) {
            nextch = substr(cmd, length(treal) + 1, 1)
            if (nextch == "" || nextch ~ /[ \t]/) { found = 1; exit }
          }
          exe = \$2
          sub(/^.*\\//, "", exe)
          lexe = tolower(exe)
          lbase = tolower(tbase)
          lrealbase = tolower(trealbase)
          if (lbase != "" && (lexe == lbase || (lbase ~ /\.appimage\$/ && (lexe == "antigravity" || lexe == "antigravity-app")))) {
            found = 1; exit
          }
          if (lrealbase != "" && lexe == lrealbase) {
            found = 1; exit
          }
          if ((lbase == "antigravity" || lrealbase == "antigravity") && lexe == "antigravity-app") {
            found = 1; exit
          }
        }
        END { exit !found }
      '\''
    }
    for _ in \$(seq 1 30); do
      agy_alive && break
      sleep 0.5
    done
    miss=0
    while true; do
      if agy_alive; then
        miss=0
        sleep 3
      else
        miss=\$((miss + 1))
        if [[ "\$miss" -ge 2 ]]; then
          break
        fi
        sleep 1.5
      fi
    done
    BPID="\$(tr -dc '\''0-9'\'' < "\$BILI_PID_FILE" 2>/dev/null || true)"
    if [[ -n "\$BPID" ]] && kill -0 "\$BPID" 2>/dev/null; then
      BCMD="\$(ps -p "\$BPID" -o args= 2>/dev/null || true)"
      if [[ -z "\$BCMD" || "\$BCMD" == *"billion-context"* || "\$BCMD" == "bili "* || "\$BCMD" == *"/bili "* || "\$BCMD" == *" bili "* || "\$BCMD" == *"/bili" ]]; then
        kill -TERM "\$BPID" 2>/dev/null || true
        for _ in \$(seq 1 20); do
          kill -0 "\$BPID" 2>/dev/null || break
          sleep 0.1
        done
        kill -0 "\$BPID" 2>/dev/null && kill -KILL "\$BPID" 2>/dev/null || true
      fi
    fi
    rm -f "\$BILI_PID_FILE" "\$WATCHER_PID_FILE"
  ' _ "\${BILI_PID_FILE}" "\${WATCHER_PID_FILE}" "\${TARGET_BIN}" "\${TARGET_BASE}" "\${TARGET_REAL_BIN}" "\${TARGET_REAL_BASE}" "agy-bili-watcher-v3" </dev/null >/dev/null 2>&1 &
fi
EOF

chmod +x "${WRAPPER_BIN}"

cat > "${DESKTOP_FILE}" <<EOF
[Desktop Entry]
Type=Application
Name=Antigravity (CDP)
Comment=Launch Antigravity with isolated billion-context proxy and CDP debugging
Exec=${WRAPPER_BIN} %U
Icon=${ICON_NAME}
Terminal=false
Categories=Development;IDE;
StartupNotify=true
StartupWMClass=Antigravity
EOF

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "${DESKTOP_DIR}" >/dev/null 2>&1 || true
fi

echo "Created Linux launcher wrapper: ${WRAPPER_BIN}"
echo "Created desktop entry: ${DESKTOP_FILE}"
