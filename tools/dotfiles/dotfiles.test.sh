#!/usr/bin/env bash

# Tests for the dotfiles linker.
#
# usage: dotfiles.test.sh [case-name]

# shellcheck source=test-helpers.sh
source "$(dirname -- "$0")/test-helpers.sh"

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

  is_real_directory "${home}/.config/kitty" || fail "kitty is not a real directory"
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
  ln -s "${home}/.gemini" "${home}/.t3/shared"
  manifest << 'EOF'
* agents/preferences.md ~/.gemini/rules/preferences.md
* agents/preferences.md ~/.t3/*/rules/preferences.md
* agents/preferences.md ~/.t3/*/missing/preferences.md
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ "$(grep -c '^link ' <<< "${output}")" -eq 3 ] || fail "want 3 links: ${output}"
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
  is_real_file "${repository}/config/hex/settings.json" || fail "replaced the repository file"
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
  git -C "${repository}" rm -qf b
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

test_link_keeps_two_targets_of_one_source_across_runs() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/x
* a ~/y
EOF

  run_dotfiles link
  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ -z "${output}" ] || fail "second run changed links: ${output}"
  expect_link "${home}/x" "${repository}/a"
  expect_link "${home}/y" "${repository}/a"
}

test_link_refuses_a_recorded_link_that_now_points_outside_the_repository() {
  setup "${FUNCNAME[0]}" a
  echo foreign > "${root}/${FUNCNAME[0]}/foreign"
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link
  ln -sfn "${root}/${FUNCNAME[0]}/foreign" "${home}/a"

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  expect_link "${home}/a" "${root}/${FUNCNAME[0]}/foreign"
}

test_link_refuses_a_link_that_leaves_the_repository_through_dot_dot() {
  setup "${FUNCNAME[0]}" a
  echo foreign > "${root}/${FUNCNAME[0]}/foreign"
  ln -s "${repository}/../foreign" "${home}/a"
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  expect_link "${home}/a" "${repository}/../foreign"
}

test_link_replaces_a_relative_link_into_the_repository() {
  setup "${FUNCNAME[0]}" a old
  ln -s ../repo/old "${home}/a"
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/a" "${repository}/a"
}

test_link_keeps_a_target_whose_path_moved_from_a_linked_parent() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/real"
  ln -s "${home}/real" "${home}/alias"
  manifest << 'EOF'
* a ~/alias/a
EOF
  run_dotfiles link
  manifest << 'EOF'
* a ~/real/a
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/real/a" "${repository}/a"
}

test_link_stops_without_pruning_when_git_fails() {
  setup "${FUNCNAME[0]}" config/a
  manifest << 'EOF'
* config ~/.config
EOF
  run_dotfiles link
  echo corrupt > "${repository}/.git/index"

  run_dotfiles link

  [ "${status}" -ne 0 ] || fail "exit 0 after git failed"
  expect_link "${home}/.config/a" "${repository}/config/a"
}

test_link_reads_a_last_line_without_a_newline() {
  setup "${FUNCNAME[0]}" a b
  printf '* a ~/a\n* b ~/b' > "${repository}/links.conf"
  git -C "${repository}" add links.conf

  run_dotfiles link

  expect_link "${home}/b" "${repository}/b"
}

test_link_expands_a_glob_under_a_home_with_spaces() {
  setup "${FUNCNAME[0]}" a
  home="${root}/${FUNCNAME[0]}/my home"
  mkdir -p "${home}/.t3/one/rules"
  manifest << 'EOF'
* a ~/.t3/*/rules/a
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/.t3/one/rules/a" "${repository}/a"
}

test_link_refuses_a_glob_target_for_a_directory_source() {
  setup "${FUNCNAME[0]}" config/a
  mkdir -p "${home}/one"
  manifest << 'EOF'
* config ~/*/config
EOF

  run_dotfiles link

  [ "${status}" -ne 0 ] || fail "exit 0"
  [ ! -e "${home}/*" ] || fail "created a literal * directory"
  [ ! -e "${home}/one/config" ] || fail "linked a directory source through a glob"
}

test_link_refuses_two_sources_for_one_target() {
  setup "${FUNCNAME[0]}" a b
  manifest << 'EOF'
* a ~/x
* b ~/x
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${home}/x" ] || fail "linked one of two sources"
}

test_link_refuses_a_target_whose_parent_is_a_file() {
  setup "${FUNCNAME[0]}" a b
  echo mine > "${home}/dir"
  manifest << 'EOF'
* a ~/a
* b ~/dir/b
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${home}/a" ] || fail "linked a despite the conflict"
  [ "$(cat "${home}/dir")" = "mine" ] || fail "changed the file"
}

test_link_refuses_a_missing_source() {
  setup "${FUNCNAME[0]}" a config/b
  rm "${repository}/config/b"
  manifest << 'EOF'
* a ~/a
* missing ~/missing
* config ~/.config
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [[ "${output}" == *"${home}/missing"* ]] || fail "no report for the missing row: ${output}"
  [[ "${output}" == *"missing ${home}/.config/b"* ]] || fail "no report for the deleted file: ${output}"
  [ ! -e "${home}/a" ] || fail "linked a despite the missing sources"
}

test_link_changes_nothing_when_the_state_cannot_be_written() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/.local"
  echo blocker > "${home}/.local/state"
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  [ "${status}" -ne 0 ] || fail "exit 0"
  [ ! -e "${home}/a" ] || fail "linked without a state record"
}

test_link_lets_edits_through_a_link_reach_the_repository() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link

  echo edited >> "${home}/a"

  [ "$(tail -1 "${repository}/a")" = "edited" ] || fail "edit did not reach the repository"
}

test_link_runs_a_linked_executable() {
  setup "${FUNCNAME[0]}"
  printf '#!/bin/sh\necho ran\n' > "${repository}/tool.sh"
  chmod +x "${repository}/tool.sh"
  git -C "${repository}" add tool.sh
  manifest << 'EOF'
* tool.sh ~/tool.sh
EOF
  run_dotfiles link

  expect_link "${home}/tool.sh" "${repository}/tool.sh"
  [ "$("${home}/tool.sh")" = "ran" ] || fail "the linked executable did not run"
}

test_status_rejects_dry_run() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles status --dry-run

  [ "${status}" -eq 2 ] || fail "exit ${status}, want 2"
}

test_link_refuses_a_target_with_a_dot_dot_segment() {
  setup "${FUNCNAME[0]}" a
  echo real > "${home}/p"
  manifest << 'EOF'
* a ~/dir/../p
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ "$(cat "${home}/p")" = "real" ] || fail "replaced the real file"
  [ ! -e "${home}/dir" ] || fail "created dir"
}

test_link_refuses_an_incomplete_manifest_line_without_pruning() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link
  manifest << 'EOF'
*
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  expect_link "${home}/a" "${repository}/a"
}

test_link_refuses_a_target_inside_another_target() {
  setup "${FUNCNAME[0]}" a b
  manifest << 'EOF'
* a ~/p/q
* b ~/p
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${home}/p" ] || fail "created p"
}

test_link_reads_glob_characters_in_home_literally() {
  setup "${FUNCNAME[0]}" a
  home="${root}/${FUNCNAME[0]}/home[a]"
  mkdir -p "${home}/x" "${root}/${FUNCNAME[0]}/homea/x"
  manifest << 'EOF'
* a ~/*/a
EOF

  run_dotfiles link

  expect_link "${home}/x/a" "${repository}/a"
  [ ! -e "${root}/${FUNCNAME[0]}/homea/x/a" ] || fail "linked into a sibling of HOME"
}

test_link_refuses_a_target_that_leaves_home_through_a_linked_folder() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${root}/${FUNCNAME[0]}/outside"
  ln -s "${root}/${FUNCNAME[0]}/outside" "${home}/p"
  manifest << 'EOF'
* a ~/p/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${root}/${FUNCNAME[0]}/outside/a" ] || fail "linked outside HOME"
}

test_link_refuses_a_target_under_a_missing_top_folder() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/.codex_work/AGENTS.md
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${home}/.codex_work" ] || fail "created a folder for an absent account"
}

test_link_refuses_a_dangling_link_in_the_parent_path() {
  setup "${FUNCNAME[0]}" a b
  ln -s "${root}/${FUNCNAME[0]}/absent" "${home}/p"
  manifest << 'EOF'
* a ~/a
* b ~/p/b
EOF

  run_dotfiles link --dry-run

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
}

test_link_fails_when_the_state_path_is_a_folder() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/.local/state/dotfiles/links"
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  [ "${status}" -ne 0 ] || fail "exit 0 without a state file"
  [ -z "$(ls -A "${home}/.local/state/dotfiles/links")" ] || fail "wrote into the folder"
  [ ! -e "${home}/a" ] || fail "linked before the state failed"
  [ "$(ls -A "${home}/.local/state/dotfiles")" = links ] || fail "left a temporary state file"
}

test_link_accepts_a_tracked_link_as_a_source() {
  setup "${FUNCNAME[0]}"
  mkdir -p "${repository}/config"
  ln -s /nonexistent/target "${repository}/config/profile"
  git -C "${repository}" add config/profile
  manifest << 'EOF'
* config ~/.config
EOF
  mkdir -p "${home}/.config"

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/.config/profile" "${repository}/config/profile"
}

test_link_accepts_a_source_spelled_with_dot_slash() {
  setup "${FUNCNAME[0]}" config/a
  mkdir -p "${home}/.config"
  manifest << 'EOF'
* ./config/ ~/.config
EOF

  run_dotfiles link

  expect_link "${home}/.config/a" "${repository}/config/a"
}

test_link_keeps_the_record_of_a_prune_that_failed() {
  setup "${FUNCNAME[0]}" a b
  mkdir -p "${home}/locked"
  manifest << 'EOF'
* a ~/a
* b ~/locked/b
EOF
  run_dotfiles link
  chmod 555 "${home}/locked"
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link
  chmod 755 "${home}/locked"

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ ! -L "${home}/locked/b" ] || fail "the retry did not prune"
}

test_link_refuses_a_name_with_a_tab() {
  setup "${FUNCNAME[0]}"
  mkdir -p "${repository}/config"
  echo x > "${repository}/config/a"$'\t'"b"
  git -C "${repository}" add config
  mkdir -p "${home}/.config"
  manifest << 'EOF'
* config ~/.config
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
}

test_link_reads_the_full_destination_of_a_link() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link
  touch "${repository}/a"$'\n'
  ln -sfn "${repository}/a"$'\n' "${home}/a"
  manifest << 'EOF'
EOF

  run_dotfiles link

  [ -L "${home}/a" ] || fail "pruned a link that points elsewhere"
}

test_link_stops_without_pruning_when_the_manifest_vanishes() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link
  shim git "rm -f -- '${repository}/links.conf'"

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  expect_link "${home}/a" "${repository}/a"
}

test_link_accepts_a_source_with_a_double_slash() {
  setup "${FUNCNAME[0]}" config/a
  manifest << 'EOF'
* config ~/.config
EOF
  run_dotfiles link
  manifest << 'EOF'
* config// ~/.config
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/.config/a" "${repository}/config/a"
}

test_link_refuses_a_double_slash_target_under_a_missing_top_folder() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~//.absent/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${home}/.absent" ] || fail "created the absent top folder"
}

test_link_refuses_two_commands() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles status link

  [ "${status}" -eq 2 ] || fail "exit ${status}, want 2"
  [ ! -e "${home}/a" ] || fail "linked a"
}

test_link_refuses_a_matching_link_outside_home() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${root}/${FUNCNAME[0]}/outside"
  ln -s "${root}/${FUNCNAME[0]}/outside" "${home}/p"
  ln -s "${repository}/a" "${home}/p/a"
  manifest << 'EOF'
* a ~/p/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [[ "${output}" == *"outside HOME"* ]] || fail "no outside HOME conflict: ${output}"
}

test_link_refuses_a_target_under_a_replaced_link() {
  setup_inside_home "${FUNCNAME[0]}" x pdir/y
  ln -s "${repository}/pdir" "${home}/p"
  manifest << 'EOF'
* x ~/p
* x ~/p/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1: ${output}"
  [ ! -e "${repository}/pdir/a" ] || fail "wrote into the repository"
  expect_link "${home}/p" "${repository}/pdir"
}

test_link_refuses_a_target_under_a_pruned_link() {
  setup_inside_home "${FUNCNAME[0]}" pdir/y x
  mkdir "${home}/p"
  manifest << 'EOF'
* pdir ~/p
EOF
  run_dotfiles link
  rm -r "${home}/p"
  ln -s "${repository}/pdir" "${home}/p"
  printf '%s\t%s\n' "${home}/p" "${repository}/pdir" > "${home}/.local/state/dotfiles/links"
  manifest << 'EOF'
* x ~/p/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1: ${output}"
  [ ! -e "${repository}/pdir/a" ] || fail "wrote into the repository"
}

test_link_refuses_a_glob_match_with_a_newline() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/.t3/one" "${home}/.t3/one"$'\n'"junk/rules"
  manifest << 'EOF'
* a ~/.t3/*/rules/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${home}/.t3/one/a" ] || fail "linked a split name"
}

test_link_refuses_the_state_file_as_a_target() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/.local"
  manifest << 'EOF'
* a ~/.local/state/dotfiles/links
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1: ${output}"
  [ ! -L "${home}/.local/state/dotfiles/links" ] || fail "linked the state file"
}

test_link_stops_when_the_state_cannot_be_read() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link
  chmod 000 "${home}/.local/state/dotfiles/links"
  manifest << 'EOF'
EOF

  run_dotfiles link

  chmod 600 "${home}/.local/state/dotfiles/links"
  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  expect_link "${home}/a" "${repository}/a"
  grep -q "${home}/a" "${home}/.local/state/dotfiles/links" || fail "lost the record"
}

test_link_refuses_a_checkout_path_with_a_newline() {
  setup "x"$'\n'"y" a
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${home}/a" ] || fail "linked a"
}

test_link_links_a_tracked_link_to_a_folder() {
  setup "${FUNCNAME[0]}" real/a
  ln -s real "${repository}/alias"
  git -C "${repository}" add alias
  manifest << 'EOF'
* alias ~/alias
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/alias" "${repository}/alias"
}

test_link_refuses_a_missing_source_with_a_glob_that_matches_nothing() {
  setup "${FUNCNAME[0]}"
  manifest << 'EOF'
* gone ~/.t3/*/rules/gone
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [[ "${output}" == *"no source"* ]] || fail "no missing source: ${output}"
}

test_link_refuses_a_target_outside_home() {
  setup "${FUNCNAME[0]}" a
  manifest << EOF
* a ${root}/${FUNCNAME[0]}/elsewhere
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  [ ! -e "${home}${root}" ] || fail "linked under HOME"
}

test_link_links_a_directory_source_into_home() {
  setup "${FUNCNAME[0]}" home/a
  manifest << 'EOF'
* home ~/
EOF

  run_dotfiles link

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  expect_link "${home}/a" "${repository}/home/a"
}

test_link_refuses_a_target_that_holds_the_state_file() {
  setup "${FUNCNAME[0]}" a b
  mkdir -p "${home}/.local"
  manifest << 'EOF'
* a ~/.local/state
* b ~/b
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1: ${output}"
  [ ! -e "${home}/b" ] || fail "linked b"
}

test_link_refuses_a_target_that_leads_into_the_repository() {
  setup_inside_home "${FUNCNAME[0]}" a pdir/y
  ln -s "${repository}/pdir" "${home}/p"
  manifest << 'EOF'
* a ~/p/new
EOF

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1: ${output}"
  [ ! -e "${repository}/pdir/new" ] || fail "wrote into the repository"
}

test_link_stops_without_pruning_when_the_manifest_becomes_a_folder() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF
  run_dotfiles link
  shim git "rm -f -- '${repository}/links.conf' && mkdir -- '${repository}/links.conf'"

  run_dotfiles link

  [ "${status}" -eq 1 ] || fail "exit ${status}, want 1"
  expect_link "${home}/a" "${repository}/a"
}

test_link_prunes_a_link_recorded_under_two_spellings() {
  setup "${FUNCNAME[0]}" a
  mkdir "${home}/real"
  ln -s real "${home}/alias"
  manifest << 'EOF'
* a ~/alias/a
EOF
  run_dotfiles link
  manifest << 'EOF'
* a ~/real/a
EOF
  run_dotfiles link
  manifest << 'EOF'
EOF

  run_dotfiles link

  expect_status 0
  [ ! -L "${home}/real/a" ] || fail "kept the link"
}

test_link_refuses_a_target_below_an_absent_state_file() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/.local"
  manifest << 'EOF'
* a ~/.local/state/dotfiles/links/a
EOF

  run_dotfiles link

  expect_status 1
  [[ "${output}" == *"conflict ${home}/.local/state/dotfiles/links/a: the state file"* ]] || fail "no conflict: ${output}"
  [ ! -L "${home}/.local/state/dotfiles/links/a" ] || fail "linked below the state file"
}

test_link_refuses_a_bracket_in_a_target() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/.t3/a/rules"
  manifest << 'EOF'
* a ~/.t3/[ab]/rules/a
EOF

  run_dotfiles link

  expect_status 1
  [ ! -e "${home}/.t3/[ab]" ] || fail "created a folder named [ab]"
  [ ! -e "${home}/.t3/a/rules/a" ] || fail "linked a"
}

test_link_stops_when_a_glob_folder_cannot_be_read() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/.t3/one/rules"
  manifest << 'EOF'
* a ~/.t3/*/rules/a
EOF
  run_dotfiles link
  chmod 111 "${home}/.t3"

  run_dotfiles link

  chmod 755 "${home}/.t3"
  expect_status 1
  expect_link "${home}/.t3/one/rules/a" "${repository}/a"
}

test_link_writes_the_state_file_for_the_owner_only() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF

  run_dotfiles link

  expect_status 0
  [ "$(stat -c %a -- "${home}/.local/state/dotfiles/links")" = 600 ] || fail "state mode is not 600"
}

test_link_ignores_a_relative_state_home() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/a
EOF

  status=0
  (cd -- "${root}/${FUNCNAME[0]}" && HOME="${home}" XDG_STATE_HOME=relative \
    "${repository}/tools/dotfiles/dotfiles.ts" link --host shredder) > "${root}/output" 2>&1 || status=$?
  output="$(cat "${root}/output")"

  expect_status 0
  [ -f "${home}/.local/state/dotfiles/links" ] || fail "no state file under HOME"
  [ ! -e "${root}/${FUNCNAME[0]}/relative" ] || fail "wrote the state below the working folder"
}

test_link_refuses_a_target_through_an_alias_of_a_pruned_link() {
  setup "${FUNCNAME[0]}" x
  mkdir "${home}/real"
  ln -s "${home}/real" "${repository}/pl"
  git -C "${repository}" add pl
  manifest << 'EOF'
* pl ~/p
EOF
  run_dotfiles link
  ln -s p "${home}/q"
  manifest << 'EOF'
* x ~/q/a
EOF

  run_dotfiles link

  expect_status 1
  expect_link "${home}/p" "${repository}/pl"
  [ ! -L "${home}/real/a" ] || fail "linked through the pruned link"
}

test_link_refuses_a_state_path_through_a_pruned_link() {
  setup "${FUNCNAME[0]}" a
  mkdir -p "${home}/real/state/dotfiles"
  ln -s "${home}/real" "${repository}/sl"
  git -C "${repository}" add sl
  ln -s "${repository}/sl" "${home}/.local"
  printf '%s\t%s\n' "${home}/.local" "${repository}/sl" > "${home}/.local/state/dotfiles/links"
  manifest << 'EOF'
EOF

  run_dotfiles link

  expect_status 1
  expect_link "${home}/.local" "${repository}/sl"
}

test_link_refuses_a_nul_in_a_target() {
  setup "${FUNCNAME[0]}" a
  printf '* a ~/a\0b\n' > "${repository}/links.conf"
  git -C "${repository}" add links.conf

  run_dotfiles link --dry-run

  expect_status 1
  [[ "${output}" == *"manifest line 1"* ]] || fail "no manifest problem: ${output}"
}

test_link_refuses_a_tracked_name_that_is_not_utf8() {
  setup "${FUNCNAME[0]}" config/a
  echo x > "${repository}/config/"$'\xff'
  git -C "${repository}" add -A
  manifest << 'EOF'
* config ~/.config
EOF

  run_dotfiles link

  expect_status 1
  [[ "${output}" == *"not UTF-8"* ]] || fail "wrong reason: ${output}"
  [ ! -e "${home}/.config/a" ] || fail "linked a"
}

test_link_refuses_a_file_line_that_targets_home() {
  setup "${FUNCNAME[0]}" a
  manifest << 'EOF'
* a ~/
EOF

  run_dotfiles link

  expect_status 1
  [[ "${output}" == *"conflict ${home}: a file line cannot target HOME"* ]] || fail "wrong reason: ${output}"
}

run_cases "$@"
