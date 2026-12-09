#!/usr/bin/env bash
# =============================================================================
#  Family Hub - state helper (privileged update-check + update runner)
# =============================================================================
#  This script is the *privileged* side of the in-app update feature. The
#  unprivileged web app can't run git, docker, systemctl or update.sh on
#  its own; instead it writes a sentinel file into /var/lib/family-hub/state/
#  and the systemd path units installed alongside this helper call back here
#  as root.
#
#  Layout of the state directory (owned by familyhub:familyhub, 755):
#     check-requested      - touched by the app to request a version check
#     update-requested     - touched by the app to request an update
#     version.json         - written by `state-helper.sh check`
#     update-status.json   - written by `state-helper.sh update`
#
#  Wire-up (installed by setup-native.sh / setup-docker.sh):
#     family-hub-check.path       -> family-hub-check.service -> `check`
#     family-hub-update.path      -> family-hub-update.service -> `update`
#     family-hub-auto-check.timer -> family-hub-auto-check.service
#                                      which just touches the trigger file
#
#  v5.1.0 — weekly maintenance reboot (installed by lxc/host-sync.sh, which
#  ships in the APP repo and is re-run after every successful update):
#     reboot-schedule.json  - written by the app: {"day":0-6,"time":"HH:MM",
#                             "timezone":"Area/City"}
#     reboot-status.json    - written by `state-helper.sh reboot-apply|run`
#     family-hub-reboot-schedule.path    -> .service -> `reboot-apply`
#       (the .service is also WantedBy=multi-user so status refreshes at boot)
#     family-hub-reboot.timer (written by reboot-apply) -> .service
#                                        -> `reboot-run` -> systemctl reboot
#
#  Canonical copy: /opt/family-hub/lxc/state-helper.sh in the app repo.
#  host-sync.sh installs it to /opt/family-hub/state-helper.sh, so host-side
#  changes now arrive through the normal in-app Update.
#
#  The helper itself never talks to the web app; it only reads the trigger
#  files (to clean them up) and writes status files the app can poll.
# =============================================================================
set -euo pipefail

STATE_DIR=/var/lib/family-hub/state
INSTALL_DIR=/opt/family-hub
WEB_DIR=${INSTALL_DIR}/web
SERVICE_USER=familyhub
VERSION_FILE="${STATE_DIR}/version.json"
UPDATE_STATUS_FILE="${STATE_DIR}/update-status.json"
UPDATE_LOG=/var/log/family-hub-update.log
REBOOT_SCHEDULE_FILE="${STATE_DIR}/reboot-schedule.json"
REBOOT_STATUS_FILE="${STATE_DIR}/reboot-status.json"
REBOOT_LAST_RUN_FILE="${STATE_DIR}/.reboot-last-run"
REBOOT_LAST_SKIP_FILE="${STATE_DIR}/.reboot-last-skip"
REBOOT_TIMER_UNIT=/etc/systemd/system/family-hub-reboot.timer
DEFAULT_REBOOT_DAY=0          # Sunday
DEFAULT_REBOOT_TIME="03:00"
REBOOT_DAY_NAMES=(Sun Mon Tue Wed Thu Fri Sat)

[[ $EUID -eq 0 ]] || { echo "state-helper.sh must run as root" >&2; exit 1; }

mkdir -p "$STATE_DIR"
chgrp "$SERVICE_USER" "$STATE_DIR" 2>/dev/null || true
chmod 775 "$STATE_DIR"

# v4.7.5 — every git command in this script runs as the repo OWNER, not as
# root. Earlier versions ran git as root with safe.directory=$INSTALL_DIR to
# bypass Git 2.35+'s dubious-ownership check, but that left root-owned
# writes inside .git (most visibly .git/FETCH_HEAD). The next time
# update.sh's `do_git_pull` ran as the service user it would fail with
# "cannot open '.git/FETCH_HEAD': Permission denied".
#
# Resolving the owner from the .git directory itself works for both the
# native install (familyhub) and the docker host (root) without hard-coding
# either. If the repo isn't a git checkout yet (fresh clone halted), we
# fall back to root + safe.directory so cmd_check can still emit a
# meaningful version.json error.
GIT_RUN_AS_USER=""
if [[ -d "${INSTALL_DIR}/.git" ]]; then
  GIT_RUN_AS_USER="$(stat -c '%U' "${INSTALL_DIR}/.git" 2>/dev/null || true)"
  if [[ "$GIT_RUN_AS_USER" == "root" ]]; then
    GIT_RUN_AS_USER=""
  fi
fi

# Reclaim any files that prior root-as-git invocations left behind in .git.
# Cheap and idempotent: chown -R only writes when a row's owner differs.
# Without this, a CT that ran on an older state-helper still has root-owned
# FETCH_HEAD / refs from before the upgrade and update.sh would keep
# bouncing off the same permission error.
fix_git_ownership() {
  if [[ -n "$GIT_RUN_AS_USER" ]] && [[ -d "${INSTALL_DIR}/.git" ]]; then
    chown -R "${GIT_RUN_AS_USER}:${GIT_RUN_AS_USER}" "${INSTALL_DIR}/.git" 2>/dev/null || true
  fi
}

git_inst() {
  if [[ -n "$GIT_RUN_AS_USER" ]]; then
    sudo -u "$GIT_RUN_AS_USER" -- git -C "$INSTALL_DIR" "$@"
  else
    git -c safe.directory="$INSTALL_DIR" -C "$INSTALL_DIR" "$@"
  fi
}

# --- Small JSON-writer helpers ------------------------------------------------
# We avoid taking a hard dep on jq: the only user-controlled strings we ever
# embed are short status labels, SHAs (hex), and truncated log tails. For the
# log tail we strip backslashes, double-quotes and newlines so the emitted
# JSON stays valid without needing a full escaper.

json_escape() {
  # Strip the three characters that would break our minimal JSON writer, then
  # collapse whitespace to single spaces. Good enough for a truncated log tail.
  tr -d '"\\' | tr '\r\n\t' '   ' | sed 's/  */ /g'
}

write_file_atomic() {
  # Write stdin to the target file atomically (tmp + rename) and set mode 644,
  # group=familyhub so the web app (running as familyhub) can read it.
  local target="$1"
  local tmp
  tmp="$(mktemp "${STATE_DIR}/.tmp.XXXXXX")"
  cat > "$tmp"
  chmod 644 "$tmp"
  chgrp "$SERVICE_USER" "$tmp" 2>/dev/null || true
  mv "$tmp" "$target"
}

now_iso() { date -Is; }

# --- check --------------------------------------------------------------------
# Fetches origin/<current-branch> and compares to HEAD. Writes version.json
# with localSha / remoteSha / updateAvailable / commitsBehind. Never throws —
# on failure we write a version.json with error=... so the UI can show it.

cmd_check() {
  local started
  started="$(now_iso)"
  local err=""
  local branch local_sha remote_sha commits_behind pkg_version

  # First-thing: reclaim any root-owned .git artefacts a prior version of
  # this helper may have left behind, so the about-to-run fetch (as the
  # repo owner) can write FETCH_HEAD without bouncing off EACCES.
  fix_git_ownership

  if ! branch="$(git_inst rev-parse --abbrev-ref HEAD 2>/dev/null)"; then
    err="not a git checkout at $INSTALL_DIR"
    branch="main"
  fi

  # Fetch without pulling. Credential store at /root/.git-credentials or the
  # deploy key at /root/.ssh/id_ed25519 is picked up automatically for root.
  if [[ -z "$err" ]]; then
    if ! git_inst fetch --quiet origin "$branch" 2>>"$UPDATE_LOG"; then
      err="git fetch failed (see $UPDATE_LOG)"
    fi
  fi

  local_sha="$(git_inst rev-parse HEAD 2>/dev/null || echo '')"
  remote_sha=""
  commits_behind=0
  if [[ -z "$err" ]]; then
    remote_sha="$(git_inst rev-parse "origin/${branch}" 2>/dev/null || echo '')"
    if [[ -n "$local_sha" ]] && [[ -n "$remote_sha" ]]; then
      commits_behind="$(git_inst rev-list --count "HEAD..origin/${branch}" 2>/dev/null || echo 0)"
    fi
  fi

  pkg_version="$(node -p "require('${WEB_DIR}/package.json').version" 2>/dev/null || echo '')"

  local update_available=false
  if [[ "${commits_behind:-0}" -gt 0 ]]; then update_available=true; fi

  local err_field="null"
  if [[ -n "$err" ]]; then
    err_field="\"$(printf '%s' "$err" | json_escape)\""
  fi

  write_file_atomic "$VERSION_FILE" <<JSON
{
  "branch": "${branch}",
  "localSha": "${local_sha}",
  "localShaShort": "${local_sha:0:7}",
  "remoteSha": "${remote_sha}",
  "remoteShaShort": "${remote_sha:0:7}",
  "version": "${pkg_version}",
  "updateAvailable": ${update_available},
  "commitsBehind": ${commits_behind:-0},
  "checkedAt": "${started}",
  "error": ${err_field}
}
JSON
}

# --- update -------------------------------------------------------------------
# Writes update-status.json=running, shells out to /opt/family-hub/update.sh
# (the in-place updater written by setup-*.sh), then writes success|failed.
# We intentionally don't duplicate update.sh's logic — the shell updater is
# already battle-tested and used manually from `pct exec ... update`.

cmd_update() {
  local started
  started="$(now_iso)"

  # Same defensive ownership reclaim as cmd_check — update.sh will run git
  # as the service user and fall over if root-owned files are still in .git.
  fix_git_ownership

  write_file_atomic "$UPDATE_STATUS_FILE" <<JSON
{"state":"running","startedAt":"${started}","finishedAt":null,"error":null}
JSON

  # Tee to the log so `journalctl -u family-hub-update` and tail the log file
  # both work for post-mortems.
  local rc=0
  if ! "${INSTALL_DIR}/update.sh" >>"$UPDATE_LOG" 2>&1; then
    rc=$?
  fi

  local finished
  finished="$(now_iso)"
  if [[ $rc -eq 0 ]]; then
    write_file_atomic "$UPDATE_STATUS_FILE" <<JSON
{"state":"success","startedAt":"${started}","finishedAt":"${finished}","error":null}
JSON
  else
    local tail_err
    tail_err="$(tail -20 "$UPDATE_LOG" 2>/dev/null | json_escape)"
    write_file_atomic "$UPDATE_STATUS_FILE" <<JSON
{"state":"failed","startedAt":"${started}","finishedAt":"${finished}","error":"${tail_err}"}
JSON
  fi

  # After a successful update, re-run check so the UI flips from "Update
  # available" to "Up to date" without waiting for the next daily timer.
  if [[ $rc -eq 0 ]]; then
    cmd_check || true
  fi

  # v5.1.0 — refresh the host-side pieces that ship inside the app repo
  # (this helper, reboot units, ...). Lets future host changes arrive via
  # the normal Update button instead of a manual migration script.
  if [[ $rc -eq 0 ]] && [[ -f "${INSTALL_DIR}/lxc/host-sync.sh" ]]; then
    bash "${INSTALL_DIR}/lxc/host-sync.sh" >>"$UPDATE_LOG" 2>&1 || \
      echo "[state-helper] host-sync failed (see above)" >>"$UPDATE_LOG"
  fi
}

# --- weekly reboot (v5.1.0) ---------------------------------------------------
# The app owns reboot-schedule.json. We never trust it blindly: every field is
# validated, and anything off falls back to the previous good value (or the
# Sunday 03:00 default) so a bad write can't disable the reboot or move it
# into the daytime.

json_field() {
  # json_field <key> <file> — first value for "key": "str" or "key": 123 on a
  # single-line JSON object. No jq dependency.
  sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"\{0,1\}\([^\",}]*\)\"\{0,1\}.*/\1/p" "$2" 2>/dev/null | head -1
}

valid_reboot_time() {
  # 02:00-03:59 in any minute, or exactly 04:00. The app only offers
  # 15-minute steps but we accept any minute in the window.
  [[ "$1" =~ ^0[23]:[0-5][0-9]$ ]] || [[ "$1" == "04:00" ]]
}

last_boot_iso() {
  # /proc/uptime is virtualised per-container by lxcfs, so this is the CT's
  # own boot time rather than the Proxmox node's.
  local up
  up="$(cut -d' ' -f1 /proc/uptime 2>/dev/null | cut -d. -f1)"
  if [[ -n "$up" ]]; then
    date -Is -d "@$(( $(date +%s) - up ))"
  fi
  return 0
}

json_str_or_null() {
  if [[ -n "${1:-}" ]]; then
    printf '"%s"' "$(printf '%s' "$1" | json_escape)"
  else
    printf 'null'
  fi
}

write_reboot_status() {
  # write_reboot_status <day> <time> <tz> <oncalendar> <error>
  local last_run="" skip_at="" skip_reason=""
  [[ -f "$REBOOT_LAST_RUN_FILE" ]] && last_run="$(head -1 "$REBOOT_LAST_RUN_FILE")"
  if [[ -f "$REBOOT_LAST_SKIP_FILE" ]]; then
    skip_at="$(sed -n 1p "$REBOOT_LAST_SKIP_FILE")"
    skip_reason="$(sed -n 2p "$REBOOT_LAST_SKIP_FILE")"
  fi
  write_file_atomic "$REBOOT_STATUS_FILE" <<JSON
{"day":$1,"time":"$2","timezone":$(json_str_or_null "$3"),"onCalendar":$(json_str_or_null "$4"),"appliedAt":"$(now_iso)","lastBoot":$(json_str_or_null "$(last_boot_iso)"),"lastScheduledReboot":$(json_str_or_null "$last_run"),"lastSkippedAt":$(json_str_or_null "$skip_at"),"lastSkipReason":$(json_str_or_null "$skip_reason"),"error":$(json_str_or_null "$5")}
JSON
}

cmd_reboot_apply() {
  local day="$DEFAULT_REBOOT_DAY" time="$DEFAULT_REBOOT_TIME" tz="" err=""

  # Start from whatever the timer currently says, so an invalid schedule
  # file keeps the last good slot rather than snapping back to Sunday.
  if [[ -f "$REBOOT_STATUS_FILE" ]]; then
    local pd pt
    pd="$(json_field day "$REBOOT_STATUS_FILE")"
    pt="$(json_field time "$REBOOT_STATUS_FILE")"
    [[ "$pd" =~ ^[0-6]$ ]] && day="$pd"
    valid_reboot_time "$pt" && time="$pt"
    tz="$(json_field timezone "$REBOOT_STATUS_FILE")"
    [[ "$tz" == "null" ]] && tz=""
  fi

  if [[ -f "$REBOOT_SCHEDULE_FILE" ]]; then
    local d t z
    d="$(json_field day "$REBOOT_SCHEDULE_FILE")"
    t="$(json_field time "$REBOOT_SCHEDULE_FILE")"
    z="$(json_field timezone "$REBOOT_SCHEDULE_FILE")"
    if [[ "$d" =~ ^[0-6]$ ]]; then day="$d"; else err="ignored invalid day '${d}'"; fi
    if valid_reboot_time "$t"; then time="$t"; else err="${err:+$err; }ignored time '${t}' (must be 02:00-04:00)"; fi
    if [[ -n "$z" ]]; then
      if [[ "$z" =~ ^[A-Za-z0-9_+/-]+$ ]] && [[ -f "/usr/share/zoneinfo/$z" ]]; then
        tz="$z"
      else
        err="${err:+$err; }unknown timezone '${z}', using the container clock"
        tz=""
      fi
    fi
  fi

  local spec="${REBOOT_DAY_NAMES[$day]} *-*-* ${time}:00"
  if [[ -n "$tz" ]]; then
    # Timezone suffixes need systemd >= 235; fall back to CT local time.
    if systemd-analyze calendar "${spec} ${tz}" >/dev/null 2>&1; then
      spec="${spec} ${tz}"
    else
      err="${err:+$err; }this systemd can't use '${tz}' in timers, using the container clock"
      tz=""
    fi
  fi

  cat > "$REBOOT_TIMER_UNIT" <<UNIT
# Managed by /opt/family-hub/state-helper.sh reboot-apply — edits are
# overwritten. Change the slot in Family Hub: Settings -> Weekly maintenance
# reboot.
[Unit]
Description=Weekly Family Hub maintenance reboot

[Timer]
OnCalendar=${spec}
AccuracySec=1min
# Never "catch up" a missed reboot at boot — that would reboot right after
# the CT comes back from an unrelated restart.
Persistent=false

[Install]
WantedBy=timers.target
UNIT

  systemctl daemon-reload
  systemctl enable family-hub-reboot.timer >/dev/null 2>&1 || true
  systemctl restart family-hub-reboot.timer

  write_reboot_status "$day" "$time" "$tz" "$spec" "$err"
}

cmd_reboot_run() {
  # Never pull the rug out from under a rebuild. The update service is the
  # source of truth; update-status.json can be stale after a crash.
  if systemctl is-active --quiet family-hub-update.service; then
    printf '%s\n%s\n' "$(now_iso)" "an update was running" > "$REBOOT_LAST_SKIP_FILE"
    cmd_reboot_apply
    return 0
  fi
  now_iso > "$REBOOT_LAST_RUN_FILE"
  cmd_reboot_apply
  sync
  systemctl reboot
}

case "${1:-}" in
  check)
    cmd_check
    rm -f "${STATE_DIR}/check-requested"
    ;;
  update)
    cmd_update
    rm -f "${STATE_DIR}/update-requested"
    ;;
  reboot-apply)
    cmd_reboot_apply
    ;;
  reboot-run)
    cmd_reboot_run
    ;;
  *)
    echo "Usage: $0 {check|update|reboot-apply|reboot-run}" >&2
    exit 2
    ;;
esac
