#!/usr/bin/bash
set -euo pipefail

minimum_free_percent="${DISK_SPACE_ALERT_MINIMUM_FREE_PERCENT:-15}"

if [[ ! ${minimum_free_percent} =~ ^[0-9]{1,2}$ ]]; then
  printf 'invalid DISK_SPACE_ALERT_MINIMUM_FREE_PERCENT: %s\n' "${minimum_free_percent}" >&2
  exit 2
fi

minimum_free_percent=$((10#${minimum_free_percent}))

if ! usage=$(df -h --output=pcent,avail /); then
  printf 'could not read disk usage for /\n' >&2
  exit 1
fi

read -r used_field free_size extra_field <<< "$(tail -n 1 <<< "${usage}")"

# df -h prints sizes such as 6.5G, or 6,5G in locales with a decimal comma.
if [[ ! ${used_field} =~ ^[0-9]{1,3}%$ || ! ${free_size} =~ ^[0-9]+([.,][0-9]+)?[KMGTPEZY]?$ || -n ${extra_field} ]]; then
  printf 'could not read disk usage for /: %s\n' "${usage}" >&2
  exit 1
fi

used_percent=$((10#${used_field%\%}))

if ((used_percent > 100)); then
  printf 'could not read disk usage for /: %s\n' "${usage}" >&2
  exit 1
fi

free_percent=$((100 - used_percent))

if ((free_percent >= minimum_free_percent)); then
  exit 0
fi

# Prints the three largest folders among those that are easiest to clear. A scan that was cut off
# could miss the largest one, so it prints nothing.
largest_folders() {
  local sizes

  sizes=$(
    find /tmp /var/tmp "${HOME}/.cache" "${HOME}/.local/share/Trash/files" \
      -mindepth 1 -maxdepth 1 -type d -print0 2> /dev/null \
      | timeout 10m xargs -0 -r du -sxm -- 2> /dev/null
  ) || (($? != 124)) || return 0

  sort -rn <<< "${sizes}" | awk -F '\t' 'NR <= 3 { printf "%.0fG %s\n", $1 / 1024, $2 }'
}

folders=$(largest_folders) || folders=""

printf 'low disk space: %s free (%s%%)\n%s\n' "${free_size}" "${free_percent}" "${folders}"
notify-send --urgency=critical --app-name="Disk space" \
  "Low disk space" "${free_size} free on / (${free_percent}%)"$'\n'"${folders}"
