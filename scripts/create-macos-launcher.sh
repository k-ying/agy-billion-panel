#!/usr/bin/env bash
set -euo pipefail

# Creates ~/Applications/Antigravity (CDP).app on macOS:
# - Starts an isolated billion-context proxy on demand (default 127.0.0.1:18789)
# - Launches Antigravity with CLOUD_CODE_URL + --remote-debugging-port=0
# - Automatically stops the isolated proxy after Antigravity exits

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This helper script is intended for macOS only." >&2
  exit 1
fi

APP_NAME="${AGY_LAUNCHER_NAME:-Antigravity (CDP).app}"
if [[ -n "${AGY_APP_PATH:-}" ]]; then
  TARGET_APP="${AGY_APP_PATH}"
elif [[ -d "/Applications/Antigravity.app" ]]; then
  TARGET_APP="/Applications/Antigravity.app"
elif [[ -d "${HOME}/Applications/Antigravity.app" ]]; then
  TARGET_APP="${HOME}/Applications/Antigravity.app"
else
  TARGET_APP="/Applications/Antigravity.app"
fi

OUT_APP="${HOME}/Applications/${APP_NAME}"
BILI_HOST="${BILI_HOST:-127.0.0.1}"
BILI_PORT="${BILI_PORT:-18789}"
BILI_PREFIX="${BILI_PREFIX:-${HOME}/.local}"

if [[ ! -d "${TARGET_APP}" ]]; then
  echo "Antigravity app not found at: ${TARGET_APP}" >&2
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

NODE_BIN="$(resolve_node_bin)"
BILI_BIN="${BILI_PREFIX}/bin/bili"
URL_HOST="${BILI_HOST}"
if [[ "${URL_HOST}" == "::1" ]]; then
  URL_HOST="[::1]"
fi
BUNDLE_EXEC=""
if [[ -f "${TARGET_APP}/Contents/Info.plist" ]]; then
  BUNDLE_EXEC="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "${TARGET_APP}/Contents/Info.plist" 2>/dev/null || true)"
fi
if [[ -z "${BUNDLE_EXEC}" ]]; then
  BUNDLE_EXEC="Antigravity"
fi
TARGET_MACOS_DIR="${TARGET_APP}/Contents/MacOS/"
TARGET_EXEC_BIN="${TARGET_MACOS_DIR}${BUNDLE_EXEC}"

mkdir -p "${OUT_APP}/Contents/MacOS" "${OUT_APP}/Contents/Resources"

cat > "${OUT_APP}/Contents/MacOS/launcher" <<EOF
#!/bin/sh
BILI_HOST="${BILI_HOST}"
BILI_PORT="${BILI_PORT}"
BILI_URL="http://${URL_HOST}:\${BILI_PORT}"
BILI_BIN="${BILI_BIN}"
NODE_BIN="${NODE_BIN}"
BILI_CONFIG="\${XDG_CONFIG_HOME:-\${HOME}/.config}/billion-context/antigravity.json"
BILI_SESSIONS="\${XDG_DATA_HOME:-\${HOME}/.local/share}/billion-context-antigravity"
BILI_STATE="\${XDG_STATE_HOME:-\${HOME}/.local/state}/billion-context-antigravity"
BILI_LOG="\${BILI_STATE}/bili.log"
BILI_PID_FILE="\${BILI_STATE}/bili.pid"
WATCHER_PID_FILE="\${BILI_STATE}/watcher.pid"

unset ELECTRON_RUN_AS_NODE
if [ ! -x "\$NODE_BIN" ]; then
  for _cand in "\$(command -v node 2>/dev/null || true)" /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "\${HOME}/.local/bin/node"; do
    if [ -n "\$_cand" ] && [ -x "\$_cand" ]; then
      NODE_BIN="\$_cand"
      break
    fi
  done
fi
/bin/mkdir -p "\$BILI_SESSIONS" "\$BILI_STATE"

if [ -x "\$BILI_BIN" ] || [ -f "\$BILI_BIN" ]; then
  if ! /usr/bin/curl -fsS --max-time 1 "\$BILI_URL/__bili/health" >/dev/null 2>&1; then
    PATH="${BILI_PREFIX}/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" \\
    BILI_CONFIG_FILE="\$BILI_CONFIG" \\
    BILI_SESSIONS_DIR="\$BILI_SESSIONS" \\
    ACP_LOG_FILE="\$BILI_LOG" \\
    /usr/bin/nohup "\$NODE_BIN" "\$BILI_BIN" start --host "\$BILI_HOST" --port "\$BILI_PORT" </dev/null >>"\$BILI_STATE/stdout.log" 2>&1 &
    echo \$! > "\$BILI_PID_FILE"

    i=0
    while [ \$i -lt 30 ]; do
      if /usr/bin/curl -fsS --max-time 1 "\$BILI_URL/__bili/health" >/dev/null 2>&1; then
        break
      fi
      /bin/sleep 0.1
      i=\$((i + 1))
    done
  fi
fi

if /usr/bin/curl -fsS --max-time 1 "\$BILI_URL/__bili/health" >/dev/null 2>&1; then
  /usr/bin/open --env "CLOUD_CODE_URL=\$BILI_URL/bili/https://daily-cloudcode-pa.googleapis.com" -a '${TARGET_APP}' --args --remote-debugging-port=0 "\$@"
else
  /usr/bin/open -a '${TARGET_APP}' --args --remote-debugging-port=0 "\$@"
  exit 0
fi

NEED_WATCHER=1
if [ -f "\$WATCHER_PID_FILE" ]; then
  OLD_WPID=\$(/usr/bin/tr -dc '0-9' < "\$WATCHER_PID_FILE" 2>/dev/null || true)
  if [ -n "\$OLD_WPID" ] && /bin/kill -0 "\$OLD_WPID" 2>/dev/null; then
    OLD_WCMD=\$(/bin/ps -p "\$OLD_WPID" -o args= 2>/dev/null || true)
    case "\$OLD_WCMD" in
      *agy-bili-watcher-v3*)
        NEED_WATCHER=0
        ;;
      *agy-bili-watcher*|*agy_alive*|*WATCHER_PID_FILE*)
        /bin/kill -TERM "\$OLD_WPID" 2>/dev/null || true
        ;;
    esac
  fi
fi

if [ "\$NEED_WATCHER" -eq 1 ]; then
  /usr/bin/nohup /bin/sh -c '
    BILI_PID_FILE="\$1"
    WATCHER_PID_FILE="\$2"
    TARGET_BIN="\$3"
    TARGET_MACOS_DIR="\$4"
    echo \$\$ > "\$WATCHER_PID_FILE"
    agy_alive() {
      BPID_CUR=""
      if [ -f "\$BILI_PID_FILE" ]; then
        BPID_CUR=\$(/usr/bin/tr -dc '\''0-9'\'' < "\$BILI_PID_FILE" 2>/dev/null || true)
      fi
      /bin/ps -Ao pid=,args= | /usr/bin/awk -v wpid="\$\$" -v bpid="\$BPID_CUR" -v target="\$TARGET_BIN" -v targetdir="\$TARGET_MACOS_DIR" '\''
        {
          pid = \$1
          if (pid == wpid || (bpid != "" && pid == bpid)) next
          cmd = \$0
          sub(/^[ \t]*[0-9]+[ \t]+/, "", cmd)
          if (index(cmd, "billion-context") > 0 || index(cmd, "antigravity-cdp") > 0 || index(cmd, "agy-bili-watcher") > 0) next
          if (cmd ~ /(^|[ \t\\/])bili([ \t]|\$)/) next
          if (target != "" && index(cmd, target) == 1) {
            nextch = substr(cmd, length(target) + 1, 1)
            if (nextch == "" || nextch ~ /[ \t]/) { found = 1; exit }
          }
          if (targetdir != "" && index(cmd, targetdir) == 1) {
            found = 1; exit
          }
        }
        END { exit !found }
      '\''
    }
    i=0
    while [ \$i -lt 30 ]; do
      if agy_alive; then
        break
      fi
      /bin/sleep 0.5
      i=\$((i + 1))
    done
    miss=0
    while true; do
      if agy_alive; then
        miss=0
        /bin/sleep 3
      else
        miss=\$((miss + 1))
        if [ "\$miss" -ge 2 ]; then
          break
        fi
        /bin/sleep 1.5
      fi
    done
    BPID=""
    if [ -f "\$BILI_PID_FILE" ]; then
      BPID=\$(/usr/bin/tr -dc '\''0-9'\'' < "\$BILI_PID_FILE" 2>/dev/null || true)
    fi
    if [ -n "\$BPID" ] && /bin/kill -0 "\$BPID" 2>/dev/null; then
      BCMD=\$(/bin/ps -p "\$BPID" -o args= 2>/dev/null || true)
      case "\$BCMD" in
        ""|*billion-context*|"bili "*|*"/bili "*|*" bili "*|*"/bili")
          /bin/kill -TERM "\$BPID" 2>/dev/null || true
          j=0
          while [ \$j -lt 20 ]; do
            if ! /bin/kill -0 "\$BPID" 2>/dev/null; then
              break
            fi
            /bin/sleep 0.1
            j=\$((j + 1))
          done
          if /bin/kill -0 "\$BPID" 2>/dev/null; then
            /bin/kill -KILL "\$BPID" 2>/dev/null || true
          fi
          ;;
      esac
    fi
    /bin/rm -f "\$BILI_PID_FILE" "\$WATCHER_PID_FILE"
  ' _ "\$BILI_PID_FILE" "\$WATCHER_PID_FILE" "${TARGET_EXEC_BIN}" "${TARGET_MACOS_DIR}" "agy-bili-watcher-v3" </dev/null >/dev/null 2>&1 &
fi
EOF

chmod +x "${OUT_APP}/Contents/MacOS/launcher"

if [[ -f "${TARGET_APP}/Contents/Resources/icon.icns" ]]; then
  cp "${TARGET_APP}/Contents/Resources/icon.icns" "${OUT_APP}/Contents/Resources/launcher.icns"
fi

cat > "${OUT_APP}/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>CFBundleIconFile</key>
  <string>launcher.icns</string>
  <key>CFBundleIdentifier</key>
  <string>com.agy-billion-panel.antigravity-cdp-launcher</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Antigravity (CDP)</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.5.6</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
EOF

plutil -lint "${OUT_APP}/Contents/Info.plist" >/dev/null
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "${OUT_APP}" >/dev/null 2>&1 || true

echo "Created macOS launcher: ${OUT_APP}"
