#!/usr/bin/bash
set -euo pipefail

data_home="${XDG_DATA_HOME:-}"

# The XDG spec says to ignore a relative path.
if [[ ${data_home} != /* ]]; then
  data_home="${HOME}/.local/share"
fi

builds_root="${data_home}/builds"
built_packages="${builds_root}/tarballs"
package_sources="${builds_root}/source-files"
source_max_age_days=14
npm_cache="${HOME}/.config/npm"

log() {
  printf '%s\n' "${*}"
}

run_step() {
  local name="${1}"
  shift

  if ! command -v "${1}" >/dev/null; then
    log "${name}: ${1} not found"
    failed=true
    return
  fi

  if "${@}"; then
    log "${name}: done"
    return
  fi

  log "${name}: failed"
  failed=true
}

# Prints "stale" when neither the entry nor anything inside it changed after the cutoff, else
# "fresh". Fails when find fails.
source_age_of() {
  local entry="${1}"
  local cutoff="${2}"
  local recent

  recent=$(find "${entry}" \( -newermt "@${cutoff}" -o -newerct "@${cutoff}" \) -print -quit) || return 1

  if [[ -n ${recent} ]]; then
    printf 'fresh\n'
    return
  fi

  printf 'stale\n'
}

remove_old_package_sources() {
  local now
  local cutoff
  local entries=()
  local entry
  local age
  local removed=0
  local failures=0

  now=$(date +%s) || return 1
  cutoff=$((now - source_max_age_days * 86400))

  # -H follows source-files itself when it is a symlink, but not links inside it.
  mapfile -d '' entries < <(find -H "${package_sources}" -mindepth 1 -maxdepth 1 -print0)
  wait "${!}" || return 1

  for entry in "${entries[@]}"; do
    if ! age=$(source_age_of "${entry}" "${cutoff}"); then
      log "package sources: could not read ${entry}"
      failures=$((failures + 1))
      continue
    fi

    if [[ ${age} != "stale" ]]; then
      continue
    fi

    if rm -rf -- "${entry}"; then
      removed=$((removed + 1))
    else
      log "package sources: could not remove ${entry}"
      failures=$((failures + 1))
    fi
  done

  log "package sources: removed ${removed} entries unchanged for ${source_max_age_days} days"
  ((failures == 0))
}

# Reporting free space is informational, so a df failure does not stop the cleanup.
report_free_space() {
  local moment="${1}"
  local free_size

  free_size=$(df -h --output=avail / 2> /dev/null | tail -n 1 | tr -d ' ') || free_size="unknown"
  log "free ${moment}: ${free_size:-unknown}"
}

remove_npm_cache() {
  rm -rf -- "${npm_cache}/_cacache" "${npm_cache}/_npx"
}

# Succeeds when the directory exists. A missing directory is skipped, but a symlink that points
# nowhere marks the run failed.
directory_present() {
  local name="${1}"
  local directory="${2}"

  if [[ -d ${directory} ]]; then
    return
  fi

  if [[ -L ${directory} ]]; then
    log "${name}: ${directory} is a broken symlink"
    failed=true
  fi

  return 1
}

failed=false

report_free_space before

if directory_present "built AUR packages" "${built_packages}"; then
  run_step "built AUR packages" paccache --remove --keep 2 --cachedir "${built_packages}"
fi

if directory_present "package sources" "${package_sources}"; then
  run_step "package sources" remove_old_package_sources
fi

run_step "bun cache" bun pm cache rm
run_step "go module cache" go clean -modcache
run_step "pnpm store" pnpm store prune

if [[ -d ${npm_cache} ]]; then
  run_step "npm cache" remove_npm_cache
fi

report_free_space after

if [[ ${failed} == true ]]; then
  exit 1
fi
