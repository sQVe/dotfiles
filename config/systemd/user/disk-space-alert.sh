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

printf 'low disk space: %s free (%s%%)\n' "${free_size}" "${free_percent}"
notify-send --urgency=critical --app-name="Disk space" \
  "Low disk space" "${free_size} free on / (${free_percent}%)"
