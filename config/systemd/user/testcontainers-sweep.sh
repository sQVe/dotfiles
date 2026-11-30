#!/usr/bin/bash
set -euo pipefail

max_age_seconds="${TESTCONTAINERS_SWEEP_MAX_AGE_SECONDS:-7200}"
dry_run=false

log() {
  printf '%s\n' "${*}"
}

log_summary() {
  if (( skipped_probe_failed > 0 )); then
    log "skipped after probe failure ${skipped_probe_failed}"
  fi

  log "removed ${removed}, skipped as too young ${skipped_young}, skipped as connected ${skipped_connected}"
}

# Prints the host port that has an established connection. Returns 0 when connected, 1 when not
# connected, and 2 when the probe itself fails.
find_connected_port() {
  local port_list="${1}"
  local ports=()
  local port
  local connections

  read -r -a ports <<< "${port_list//,/ }"

  for port in "${ports[@]}"; do
    if ! connections=$(ss -Htn state established "( dport = :${port} )"); then
      printf '%s\n' "${port}"
      return 2
    fi

    if [[ -n ${connections} ]]; then
      printf '%s\n' "${port}"
      return 0
    fi
  done

  return 1
}

is_acknowledged() {
  local requested_id="${1}"
  local acknowledged_id

  for acknowledged_id in "${acknowledged_ids[@]}"; do
    if [[ ${acknowledged_id} == "${requested_id}"* ]] || [[ ${requested_id} == "${acknowledged_id}"* ]]; then
      return 0
    fi
  done

  return 1
}

for argument in "${@}"; do
  case "${argument}" in
    --dry-run)
      dry_run=true
      ;;
    *)
      log "unknown argument: ${argument}" >&2
      exit 2
      ;;
  esac
done

if [[ ! ${max_age_seconds} =~ ^[0-9]+$ ]]; then
  log "invalid TESTCONTAINERS_SWEEP_MAX_AGE_SECONDS: ${max_age_seconds}" >&2
  exit 2
fi

max_age_significant=$(printf '%s\n' "${max_age_seconds}" | sed 's/^0*//')

if [[ -z ${max_age_significant} ]]; then
  max_age_significant=0
fi

max_age_too_large=false

if (( ${#max_age_significant} > 19 )); then
  max_age_too_large=true
fi

if (( ${#max_age_significant} == 19 )); then
  largest_value=$(printf '%s\n%s\n' "9223372036854775807" "${max_age_significant}" | sort -n | tail -n 1)

  if [[ ${largest_value} != "9223372036854775807" ]]; then
    max_age_too_large=true
  fi
fi

if [[ ${max_age_too_large} == true ]]; then
  log "invalid TESTCONTAINERS_SWEEP_MAX_AGE_SECONDS: ${max_age_seconds}" >&2
  exit 2
fi

max_age_seconds=$((10#${max_age_seconds}))

if ! timeout 20 docker info >/dev/null 2>&1; then
  log "docker not reachable, skipping"
  exit 0
fi

if ! candidate_listing=$(docker ps -aq --filter label=org.testcontainers=true); then
  log "docker ps failed, skipping"
  exit 1
fi

candidate_ids=()
while IFS= read -r container_id; do
  if [[ -n ${container_id} ]]; then
    candidate_ids+=("${container_id}")
  fi
done <<< "${candidate_listing}"

if (( ${#candidate_ids[@]} == 0 )); then
  exit 0
fi

inspect_errors_file=$(mktemp)
if inspect_output=$(docker inspect --format '{{json .}}' "${candidate_ids[@]}" 2>"${inspect_errors_file}"); then
  inspect_status=0
else
  inspect_status=$?
fi
inspect_errors=$(cat "${inspect_errors_file}")
rm -f "${inspect_errors_file}"

if (( inspect_status != 0 )); then
  if [[ -z ${inspect_errors} ]]; then
    log "docker inspect failed without a diagnostic"
    exit 1
  fi

  missing_object_errors=$(printf '%s\n' "${inspect_errors}" | grep -ci 'no such object' || true)
  total_errors=$(printf '%s\n' "${inspect_errors}" | grep -c . || true)

  if (( missing_object_errors != total_errors )); then
    log "docker inspect failed: ${inspect_errors}"
    exit 1
  fi

  if [[ -n ${inspect_output} ]]; then
    log "some containers disappeared before inspect, continuing with the rest"
  fi
fi

if [[ -z ${inspect_output} ]]; then
  log "all listed containers disappeared before inspect, nothing to remove"
  exit 0
fi

if ! container_records=$(printf '%s\n' "${inspect_output}" | jq -r '
  [
    .Id,
    (.Name | ltrimstr("/")),
    .State.Status,
    .Created,
    .Config.Image,
    (.Config.Labels["org.testcontainers.session-id"] // "-"),
    ([.NetworkSettings.Ports // {} | to_entries[] | (.value // [])[] | .HostPort] | join(","))
  ] | @tsv
'); then
  log "failed to parse docker inspect output"
  exit 1
fi

if [[ -z ${container_records} ]]; then
  log "no container records to process, nothing to remove"
  exit 0
fi

now=$(date +%s)
remove_ids=()
remove_lines=()
removed=0
failed_ids=()
skipped_young=0
skipped_connected=0
skipped_probe_failed=0

while IFS=$'\t' read -r container_id name state created image session ports; do
  created_seconds=$(date -d "${created}" +%s)
  age_seconds=$((now - created_seconds))

  if (( age_seconds < max_age_seconds )); then
    skipped_young=$((skipped_young + 1))
    continue
  fi

  if [[ ${state} == "running" ]]; then
    probe_status=0

    if connected_port=$(find_connected_port "${ports}"); then
      log "skip ${container_id:0:12} ${name} image=${image} state=${state} connected on host port ${connected_port}"
      skipped_connected=$((skipped_connected + 1))
      continue
    else
      probe_status=$?
    fi

    if (( probe_status == 2 )); then
      log "skip ${container_id:0:12} ${name} image=${image} state=${state} ss probe failed on host port ${connected_port}"
      skipped_probe_failed=$((skipped_probe_failed + 1))
      continue
    fi
  fi

  age_minutes=$((age_seconds / 60))
  remove_ids+=("${container_id}")
  remove_lines+=("remove ${container_id:0:12} ${name} image=${image} state=${state} age=${age_minutes}m session=${session}")
done <<< "${container_records}"

if [[ ${dry_run} == true ]]; then
  for remove_line in "${remove_lines[@]}"; do
    log "dry-run: would ${remove_line}"
  done
  log "dry-run: would remove ${#remove_ids[@]}"
  log_summary
  exit 0
fi

if (( ${#remove_ids[@]} > 0 )); then
  removal_output_file=$(mktemp)
  removal_errors_file=$(mktemp)
  if docker rm -f -v "${remove_ids[@]}" >"${removal_output_file}" 2>"${removal_errors_file}"; then
    removal_status=0
  else
    removal_status=$?
  fi
  removal_output=$(cat "${removal_output_file}")
  removal_errors=$(cat "${removal_errors_file}")
  rm -f "${removal_output_file}" "${removal_errors_file}"

  if (( removal_status == 0 )); then
    for remove_line in "${remove_lines[@]}"; do
      log "${remove_line}"
    done
    removed=${#remove_ids[@]}
  else
    acknowledged_ids=()
    while IFS= read -r acknowledged_id; do
      if [[ -n ${acknowledged_id} ]]; then
        acknowledged_ids+=("${acknowledged_id}")
      fi
    done <<< "${removal_output}"

    if ! survivor_listing=$(docker ps -aq --no-trunc --filter label=org.testcontainers=true); then
      log "docker rm failed and docker ps could not confirm removals: ${removal_errors}"
      log_summary
      exit 1
    fi

    declare -A survivor_ids=()
    while IFS= read -r survivor_id; do
      if [[ -n ${survivor_id} ]]; then
        survivor_ids["${survivor_id}"]=1
      fi
    done <<< "${survivor_listing}"

    for index in "${!remove_ids[@]}"; do
      container_id="${remove_ids[${index}]}"

      if is_acknowledged "${container_id}"; then
        log "${remove_lines[${index}]}"
        removed=$((removed + 1))
      elif [[ -n ${survivor_ids[${container_id}]:-} ]]; then
        failed_ids+=("${container_id}")
      fi
    done

    if (( ${#failed_ids[@]} > 0 )); then
      log "docker rm failed for: ${failed_ids[*]}"
      log "${removal_errors}"
    fi
  fi
fi

log_summary

if (( ${#failed_ids[@]} > 0 )); then
  exit 1
fi
