#!/usr/bin/env bash

# Helpers for the dotfiles test scripts. Each case builds a throwaway
# repository and HOME in a temporary folder.

set -uo pipefail

script="$(realpath -e -- "$(dirname -- "${BASH_SOURCE[0]}")/dotfiles.ts")"
root="$(mktemp -d)"

cleanup() {
  rm -rf -- "${root}"
}
trap cleanup EXIT

# Builds a repository with the given tracked files and a HOME with .config.
setup() {
  local name="$1"
  shift

  repository="${root}/${name}/repo"
  home="${root}/${name}/home"
  mkdir -p "${home}/.config"
  mkdir -p "${repository}/tools/dotfiles"
  cp -- "$(dirname -- "${script}")"/*.ts "${repository}/tools/dotfiles/"
  git -C "${repository}" init -q

  local file
  for file in "$@"; do
    mkdir -p "$(dirname -- "${repository}/${file}")"
    echo "${file}" > "${repository}/${file}"
  done

  git -C "${repository}" add -A
}

manifest() {
  cat > "${repository}/links.conf"
  git -C "${repository}" add links.conf
}

run_dotfiles() {
  status=0
  HOME="${home}" XDG_STATE_HOME="${home}/.local/state" \
    "${repository}/tools/dotfiles/dotfiles.ts" "$@" --host shredder > "${root}/output" 2>&1 || status=$?
  output="$(cat "${root}/output")"
}

fail() {
  echo "  $*"
  return 1
}

expect_status() {
  [ "${status}" -eq "$1" ] || fail "exit ${status}, want $1: ${output}"
}

is_real_directory() {
  [ -d "$1" ] && [ ! -L "$1" ]
}

is_real_file() {
  [ -f "$1" ] && [ ! -L "$1" ]
}

expect_link() {
  local target="$1" source="$2"

  [ -L "${target}" ] || fail "${target} is not a link"
  [ "$(readlink -- "${target}")" = "${source}" ] || fail "${target} points to $(readlink -- "${target}")"
}

# Puts a command first on PATH that runs the given shell code, then the real
# command.
shim() {
  local name="$1" code="$2" real
  real="$(command -v "${name}")"
  mkdir -p "${root}/shims"
  printf '#!/usr/bin/env bash\n%s\nexec %q "$@"\n' "${code}" "${real}" > "${root}/shims/${name}"
  chmod +x "${root}/shims/${name}"
  PATH="${root}/shims:${PATH}"
}

# Places the repository inside HOME, as on a real host.
setup_inside_home() {
  setup "$@"
  home="${root}/$1"
}

# Runs every test_ function, or the one named by the first argument.
run_cases() {
  local passed=0 failed=0 result name cases=() selected=()

  while IFS= read -r name; do
    cases+=("${name}")
  done < <(declare -F | awk '{print $3}' | grep '^test_')

  selected=("${cases[@]}")
  if [ $# -gt 0 ]; then
    selected=()
    for name in "${cases[@]}"; do
      [ "${name}" = "$1" ] && selected+=("${name}")
    done
    [ ${#selected[@]} -gt 0 ] || {
      echo "no case named $1"
      return 2
    }
  fi

  for name in "${selected[@]}"; do
    (
      set -e
      "${name}"
    ) > "${root}/case-output" 2>&1
    result=$?

    if [ "${result}" -eq 0 ]; then
      passed=$((passed + 1))
      echo "ok   ${name}"
    else
      failed=$((failed + 1))
      echo "FAIL ${name}"
      sed 's/^/  /' "${root}/case-output"
    fi
  done

  echo "passed ${passed}, failed ${failed}"
  [ "${failed}" -eq 0 ]
}
