#!/usr/bin/bash
set -uo pipefail

failed_steps=()

run_step() {
  local name="$1"
  shift

  printf '==> %s\n' "${name}"

  if ! "$@"; then
    printf 'failed: %s\n' "${name}" >&2
    failed_steps+=("${name}")
  fi
}

t3_sessions_running() {
  local scopes

  scopes=$(systemctl --user list-units --state=active --plain --no-legend 't3code-*.scope')
  [[ -n ${scopes} ]]
}

update_t3() {
  if t3_sessions_running; then
    printf 'skipped t3: T3 sessions are running\n'
    return 0
  fi

  t3 update --yes
}

count_system_updates() {
  local repository_updates aur_updates

  # checkupdates exits 2 when nothing is pending.
  repository_updates=$(checkupdates 2> /dev/null)
  aur_updates=$(paru -Qua 2> /dev/null)
  printf '%s\n%s\n' "${repository_updates}" "${aur_updates}" | grep -c .
}

# The owner wants new releases as soon as they ship, so skip mise's release age delay.
run_step mise env MISE_MINIMUM_RELEASE_AGE=0 mise upgrade --yes
run_step claude claude update
run_step agy agy update
run_step t3 update_t3

system_update_count=$(count_system_updates)

if ((system_update_count > 0)); then
  printf '%s system packages can be upgraded\n' "${system_update_count}"
  notify-send --app-name="Tools update" "System updates" \
    "${system_update_count} pacman/AUR packages can be upgraded. Run paru."
fi

if ((${#failed_steps[@]} > 0)); then
  notify-send --urgency=critical --app-name="Tools update" "Tool update failed" \
    "Failed: ${failed_steps[*]}. See journalctl --user -u tools-update."
  exit 1
fi
