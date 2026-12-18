#!/usr/bin/env bash

# Tests for dotfiles. Each case builds a throwaway repository and HOME in a
# temporary folder.
#
# usage: dotfiles.test.sh [case-name]

set -uo pipefail

script="$(realpath -e -- "$(dirname -- "$0")/dotfiles")"
root="$(mktemp -d)"
passed=0
failed=0

cleanup() {
  rm -rf -- "${root}"
}
trap cleanup EXIT

# Builds a repository with the given tracked files and an empty HOME.
setup() {
  local name="$1"
  shift

  repository="${root}/${name}/repo"
  home="${root}/${name}/home"
  mkdir -p "${repository}/bin" "${home}"
  cp -- "${script}" "${repository}/bin/dotfiles"
  git -C "${repository}" init -q

  local file
  for file in "$@"; do
    mkdir -p "$(dirname -- "${repository}/${file}")"
    echo "${file}" > "${repository}/${file}"
  done

  git -C "${repository}" add -A
}

manifest() {
  cat > "${repository}/links"
  git -C "${repository}" add links
}

run_dotfiles() {
  status=0
  HOME="${home}" XDG_STATE_HOME="${home}/.local/state" \
    "${repository}/bin/dotfiles" "$@" --host shredder > "${root}/output" 2>&1 || status=$?
  output="$(cat "${root}/output")"
}

fail() {
  echo "  $*"
  return 1
}

expect_link() {
  local target="$1" source="$2"

  [ -L "${target}" ] || fail "${target} is not a link"
  [ "$(readlink -- "${target}")" = "${source}" ] || fail "${target} points to $(readlink -- "${target}")"
}

test_link_creates_file_link_at_renamed_target() {
  setup "${FUNCNAME[0]}" config/zsh/zshrc
  manifest << 'EOF'
shredder config/zsh/zshrc ~/.config/zsh/.zshrc
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/.config/zsh/.zshrc" "${repository}/config/zsh/zshrc"
}

test_link_skips_lines_for_other_hosts() {
  setup "${FUNCNAME[0]}" a b
  manifest << 'EOF'
bullerbyn a ~/a
laptop,shredder b ~/b
EOF

  run_dotfiles link

  [ ! -e "${home}/a" ] || fail "linked a line for bullerbyn"
  expect_link "${home}/b" "${repository}/b"
}

test_link_links_each_tracked_file_of_a_directory() {
  setup "${FUNCNAME[0]}" config/kitty/kitty.conf config/kitty/themes/latte.conf
  echo untracked > "${repository}/config/kitty/cache"
  manifest << 'EOF'
* config ~/.config
EOF

  run_dotfiles link

  [ -d "${home}/.config/kitty" ] && [ ! -L "${home}/.config/kitty" ] || fail "kitty is not a real directory"
  expect_link "${home}/.config/kitty/kitty.conf" "${repository}/config/kitty/kitty.conf"
  expect_link "${home}/.config/kitty/themes/latte.conf" "${repository}/config/kitty/themes/latte.conf"
  [ ! -e "${home}/.config/kitty/cache" ] || fail "linked an untracked file"
}

test_link_gives_a_file_line_precedence_over_its_directory_line() {
  setup "${FUNCNAME[0]}" config/zsh/zshrc config/zsh/p10k.zsh config/agents/preferences.md
  manifest << 'EOF'
* config ~/.config
* config/zsh/zshrc ~/.config/zsh/.zshrc
* config/agents/preferences.md -
EOF

  run_dotfiles link

  expect_link "${home}/.config/zsh/.zshrc" "${repository}/config/zsh/zshrc"
  expect_link "${home}/.config/zsh/p10k.zsh" "${repository}/config/zsh/p10k.zsh"
  [ ! -e "${home}/.config/zsh/zshrc" ] || fail "linked zshrc under its directory name too"
  [ ! -e "${home}/.config/agents/preferences.md" ] || fail "linked a file marked -"
}

test_link_expands_a_glob_over_existing_directories_once_each() {
  setup "${FUNCNAME[0]}" agents/preferences.md
  mkdir -p "${home}/.t3/one/rules" "${home}/.t3/two/rules" "${home}/.gemini/rules"
  ln -s "${home}/.gemini/rules" "${home}/.t3/shared"
  manifest << 'EOF'
* agents/preferences.md ~/.gemini/rules/preferences.md
* agents/preferences.md ~/.t3/*/rules/preferences.md
* agents/preferences.md ~/.t3/*/missing/preferences.md
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/.t3/one/rules/preferences.md" "${repository}/agents/preferences.md"
  expect_link "${home}/.t3/two/rules/preferences.md" "${repository}/agents/preferences.md"
  expect_link "${home}/.gemini/rules/preferences.md" "${repository}/agents/preferences.md"
  [ ! -e "${home}/.t3/one/missing" ] || fail "created a directory for a glob without a match"
}

test_link_leaves_a_target_reached_through_a_linked_directory() {
  setup "${FUNCNAME[0]}" config/hex/settings.json
  mkdir -p "${home}/.config"
  ln -s "${repository}/config/hex" "${home}/.config/hex"
  manifest << 'EOF'
* config ~/.config
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ -f "${repository}/config/hex/settings.json" ] && [ ! -L "${repository}/config/hex/settings.json" ] ||
    fail "replaced the repository file"
  [ "$(cat "${repository}/config/hex/settings.json")" = "config/hex/settings.json" ] || fail "changed the repository file"
}

test_link_refuses_a_real_file_and_changes_nothing() {
  setup "${FUNCNAME[0]}" a b
  echo "local edit" > "${home}/b"
  manifest << 'EOF'
* a ~/a
* b ~/b
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [[ "${output}" == *"conflict ${home}/b"* ]] || fail "no conflict reported: ${output}"
  [ "$(cat "${home}/b")" = "local edit" ] || fail "changed the real file"
  [ ! -e "${home}/a" ] || fail "linked a despite the conflict"
}

test_link_refuses_a_link_that_points_outside_the_repository() {
  setup "${FUNCNAME[0]}" a
  echo foreign > "${root}/${FUNCNAME[0]}/foreign"
  ln -s "${root}/${FUNCNAME[0]}/foreign" "${home}/a"
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  expect_link "${home}/a" "${root}/${FUNCNAME[0]}/foreign"
}

test_link_replaces_a_link_into_the_repository() {
  setup "${FUNCNAME[0]}" config/zsh/zshrc
  mkdir -p "${home}/.config/zsh"
  ln -s "${repository}/config/zsh/old" "${home}/.config/zsh/.zshrc"
  manifest << 'EOF'
* config/zsh/zshrc ~/.config/zsh/.zshrc
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/.config/zsh/.zshrc" "${repository}/config/zsh/zshrc"
}

test_link_prunes_a_recorded_link_that_left_the_manifest() {
  setup "${FUNCNAME[0]}" a b
  manifest << 'EOF'
* a ~/a
* b ~/b
EOF
  run_dotfiles link
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ ! -L "${home}/b" ] || fail "kept the stale link"
  expect_link "${home}/a" "${repository}/a"
}

test_link_keeps_links_it_did_not_record() {
  setup "${FUNCNAME[0]}" a b
  ln -s "${repository}/b" "${home}/archived"
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  expect_link "${home}/archived" "${repository}/b"
}

test_link_keeps_a_recorded_target_that_became_a_real_file() {
  setup "${FUNCNAME[0]}" a b
  manifest << 'EOF'
* a ~/a
* b ~/b
EOF
  run_dotfiles link
  rm "${home}/b"
  echo "now mine" > "${home}/b"
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  [ "$(cat "${home}/b")" = "now mine" ] || fail "removed a real file"
}

test_link_is_quiet_when_nothing_changes() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}"
  [ -z "${output}" ] || fail "printed: ${output}"
}

test_dry_run_reports_the_plan_and_changes_nothing() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link --dry-run

  [ "${status}" -eq 0 ] || fail "exit ${status}"
  [[ "${output}" == *"link ${home}/a"* ]] || fail "plan missing: ${output}"
  [ ! -e "${home}/a" ] || fail "created a link"
  [ ! -e "${home}/.local/state/dotfiles/links" ] || fail "wrote the state file"
}

test_status_fails_when_links_are_missing_and_passes_when_done() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles status
  [ "${status}" -eq 1 ] || fail "exit ${status} with a missing link, want 1"
  [ ! -e "${home}/a" ] || fail "status created a link"

  run_dotfiles link
  run_dotfiles status
  [ "${status}" -eq 0 ] || fail "exit ${status} when done: ${output}"
}

cases=()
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
    exit 2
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
