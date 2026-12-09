#!/usr/bin/env bash
# =============================================================================
#  Family Hub - host-side sync (v5.1.0)
# =============================================================================
#  Installs / refreshes the pieces of the LXC host setup that ship INSIDE the
#  app repo, so they arrive with a normal in-app Update instead of needing a
#  manual migration each time:
#
#    1. /opt/family-hub/state-helper.sh   <- lxc/state-helper.sh
#    2. Weekly maintenance reboot units:
#         family-hub-reboot-schedule.path     watches reboot-schedule.json
#         family-hub-reboot-schedule.service  runs `state-helper.sh reboot-apply`
#                                             (also at every boot, to refresh
#                                             the status the app shows)
#         family-hub-reboot.service           runs `state-helper.sh reboot-run`
#         family-hub-reboot.timer             written by reboot-apply
#
#  Called by:
#    - state-helper.sh `update`, after every successful update;
#    - Family-Hub-LXC's migrate-to-5.1.0.sh (one-time, existing CTs);
#    - Family-Hub-LXC's setup-docker.sh / setup-native.sh (new installs).
#
#  Idempotent: safe to run any number of times. Must run as root.
# =============================================================================
set -euo pipefail

INSTALL_DIR=/opt/family-hub
STATE_DIR=/var/lib/family-hub/state
STATE_HELPER="${INSTALL_DIR}/state-helper.sh"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

[[ $EUID -eq 0 ]] || { echo "host-sync.sh must run as root" >&2; exit 1; }
[[ -f "${SRC_DIR}/state-helper.sh" ]] || { echo "missing ${SRC_DIR}/state-helper.sh" >&2; exit 1; }
[[ -d "$STATE_DIR" ]] || { echo "missing ${STATE_DIR} - is this a Family-Hub-LXC install?" >&2; exit 1; }

echo "[host-sync] refreshing ${STATE_HELPER}"
# tmp + rename: the update flow calls us FROM a running state-helper.sh, and
# bash reads scripts lazily — overwriting the file in place could corrupt
# the copy that's still executing. A rename gives it a new inode instead.
tmp="$(mktemp "${INSTALL_DIR}/.state-helper.XXXXXX")"
cp "${SRC_DIR}/state-helper.sh" "$tmp"
chown root:root "$tmp"
chmod 755 "$tmp"
mv -f "$tmp" "$STATE_HELPER"

echo "[host-sync] writing weekly reboot units"
cat > /etc/systemd/system/family-hub-reboot-schedule.path <<'UNIT'
[Unit]
Description=Watch for Family Hub weekly-reboot schedule changes
Documentation=https://github.com/Reece-OG/Family-Hub

[Path]
PathChanged=/var/lib/family-hub/state/reboot-schedule.json

[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/systemd/system/family-hub-reboot-schedule.service <<UNIT
[Unit]
Description=Apply the Family Hub weekly-reboot schedule
Documentation=https://github.com/Reece-OG/Family-Hub
After=local-fs.target

[Service]
Type=oneshot
ExecStart=${STATE_HELPER} reboot-apply
TimeoutStartSec=60

[Install]
# Also run once per boot so reboot-status.json reports the fresh boot time.
WantedBy=multi-user.target
UNIT

cat > /etc/systemd/system/family-hub-reboot.service <<UNIT
[Unit]
Description=Family Hub weekly maintenance reboot
Documentation=https://github.com/Reece-OG/Family-Hub

[Service]
Type=oneshot
ExecStart=${STATE_HELPER} reboot-run
UNIT

systemctl daemon-reload
systemctl enable family-hub-reboot-schedule.path family-hub-reboot-schedule.service >/dev/null 2>&1
systemctl restart family-hub-reboot-schedule.path

# Apply now: creates/refreshes family-hub-reboot.timer from the app's
# schedule file (or the Sunday 03:00 default) and writes reboot-status.json.
"$STATE_HELPER" reboot-apply

echo "[host-sync] next reboot: $(systemctl show family-hub-reboot.timer -p NextElapseUSecRealtime --value 2>/dev/null || echo unknown)"
echo "[host-sync] done"
