#!/usr/bin/env bash

# Tests for the shipped links.conf and the README's rcm cleanup.
#
# usage: links.test.sh [case-name]

# shellcheck source=test-helpers.sh
source "$(dirname -- "$0")/test-helpers.sh"

shipped="$(realpath -- "$(dirname -- "${script}")/../..")"

plan_shipped_manifest() {
  local host="$1"

  status=0
  HOME="${home}" XDG_STATE_HOME="${home}/.local/state" \
    "${script}" link --dry-run --host "${host}" > "${root}/output" 2>&1 || status=$?
  output="$(cat "${root}/output")"
}

shredder_home() {
  home="${root}/$1/home"
  mkdir -p "${home}/.config" "${home}/.gnupg" "${home}/.local" "${home}/dev"
}

test_shipped_manifest_plans_no_conflict_on_shredder() {
  shredder_home "${FUNCNAME[0]}"

  plan_shipped_manifest shredder

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [[ "${output}" == *"link ${home}/.config/zsh/.zshrc"* ]] || fail "no zshrc link planned"
  [ -z "$(find "${home}" -mindepth 2)" ] || fail "dry run wrote into HOME"
}

test_shipped_manifest_links_shredder_once_with_the_renamed_targets() {
  shredder_home "${FUNCNAME[0]}"

  status=0
  HOME="${home}" XDG_STATE_HOME="${home}/.local/state" \
    "${script}" link --host shredder > "${root}/output" 2>&1 || status=$?
  [ "${status}" -eq 0 ] || fail "link exit ${status}: $(tail -3 "${root}/output")"
  plan_shipped_manifest shredder

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ -z "${output}" ] || fail "second plan is not empty: ${output}"
  expect_link "${home}/.config/zsh/.zshrc" "${shipped}/config/zsh/zshrc"
  expect_link "${home}/.config/zsh/.zshenv" "${shipped}/config/zsh/zshenv"
  expect_link "${home}/.config/zsh/.zimrc" "${shipped}/config/zsh/zimrc"
  expect_link "${home}/dev/cargo/config.toml" "${shipped}/config/cargo/config.toml"
  expect_link "${home}/.mailcap" "${shipped}/mailcap"
  [ ! -e "${home}/.config/zsh/zshrc" ] || fail "linked the undotted zshrc"
  [ ! -e "${home}/.config/cargo" ] || fail "linked cargo under .config"
  [ ! -e "${home}/.gnupg/gpg-agent.conf" ] || fail "linked gpg-agent.conf"
}

test_shipped_manifest_keeps_the_rcm_links_on_shredder() {
  local file folder
  shredder_home "${FUNCNAME[0]}"

  for folder in config/hex config/noctalia/palettes; do
    mkdir -p "$(dirname -- "${home}/.${folder}")"
    ln -s "${shipped}/${folder}" "${home}/.${folder}"
  done

  while IFS= read -r -d '' file; do
    case "${file}" in
      config/hex/* | config/noctalia/palettes/*) continue ;;
      config/* | gnupg/* | local/* | mailcap) ;;
      *) continue ;;
    esac

    mkdir -p "$(dirname -- "${home}/.${file}")"
    ln -s "${shipped}/${file}" "${home}/.${file}"
  done < <(git -C "${shipped}" ls-files -z)

  for file in nvm/default-packages gtksourceview-2.0/styles/sqve.xml; do
    mkdir -p "$(dirname -- "${home}/.share/${file}")"
    ln -s "${shipped}/local/share/${file}" "${home}/.share/${file}"
  done

  plan_shipped_manifest shredder

  local expected
  expected="$(printf 'link %s\n' "${home}/.config/zsh/.zimrc" "${home}/.config/zsh/.zshenv" \
    "${home}/.config/zsh/.zshrc" "${home}/dev/cargo/config.toml")"
  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ "$(sort <<< "${output}")" = "${expected}" ] || fail "plan changes rcm links: ${output}"
  expect_link "${home}/.config/noctalia/palettes" "${shipped}/config/noctalia/palettes"
}

test_shipped_manifest_plans_nothing_on_bullerbyn_before_the_cutover() {
  home="${root}/${FUNCNAME[0]}/home"
  mkdir -p "${home}"

  plan_shipped_manifest bullerbyn

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ -z "${output}" ] || fail "planned links: ${output}"
}

# Prints the rcm cleanup commands from the README.
readme_cleanup() {
  awk '/^    for old in/ { inside = 1 } inside { print substr($0, 5) } /^    rmdir -p/ { exit }' \
    "${shipped}/README"
}

# Builds a HOME with the links rcm made, plus a real file, a re-pointed link
# and a link to a file outside the checkout, which the cleanup must keep. The
# links point through ~/.dotfiles, which the caller creates.
rcm_home() {
  local checkout="${home}/.dotfiles" file

  for file in config/zsh/zimrc config/zsh/other local/share/nvm/default-packages \
    local/share/gtksourceview-2.0/styles/sqve.xml; do
    mkdir -p "$(dirname -- "${checkout}/${file}")"
    echo "${file}" > "${checkout}/${file}"
  done

  mkdir -p "${home}/.config/zsh" "${home}/.config/cargo" "${home}/.share/nvm" \
    "${home}/.share/gtksourceview-2.0/styles"
  ln -s "${checkout}/config/zsh/zimrc" "${home}/.config/zsh/zimrc"
  ln -s "${checkout}/config/zsh/other" "${home}/.config/zsh/zshenv"
  echo real > "${home}/.config/zsh/zshrc"
  ln -s "${checkout}/config/rcrc" "${home}/.config/rcrc"
  ln -s "${checkout}/local/share/nvm/default-packages" "${home}/.share/nvm/default-packages"
  ln -s "${checkout}/local/share/gtksourceview-2.0/styles/sqve.xml" \
    "${home}/.share/gtksourceview-2.0/styles/sqve.xml"
  ln -s /etc/hostname "${home}/.config/cargo/config.toml"
}

expect_rcm_links_removed() {
  local path

  for path in .config/zsh/zimrc .config/rcrc .share; do
    [ ! -e "${home}/${path}" ] && [ ! -L "${home}/${path}" ] || fail "kept ~/${path}"
  done

  [ -L "${home}/.config/zsh/zshenv" ] || fail "removed the re-pointed zshenv"
  is_real_file "${home}/.config/zsh/zshrc" || fail "removed the real zshrc"
  [ -L "${home}/.config/cargo/config.toml" ] || fail "removed a link outside the checkout"
}

# Runs the README cleanup in the given shell without its startup files. The
# exit status is ignored, because rmdir -p fails once it reaches HOME.
run_readme_cleanup() {
  local shell="$1"

  case "${shell}" in
    zsh) HOME="${home}" zsh -f -c "$(readme_cleanup)" || true ;;
    *) HOME="${home}" "${shell}" -c "$(readme_cleanup)" || true ;;
  esac
}

test_readme_cleanup_removes_only_the_rcm_links() {
  local shell

  for shell in bash zsh; do
    home="${root}/${FUNCNAME[0]}/${shell}"
    mkdir -p "${home}/.dotfiles"
    rcm_home

    run_readme_cleanup "${shell}"

    expect_rcm_links_removed
  done
}

test_readme_cleanup_follows_a_linked_checkout() {
  home="${root}/${FUNCNAME[0]}/home"
  mkdir -p "${root}/${FUNCNAME[0]}/worktree" "${home}"
  ln -s "${root}/${FUNCNAME[0]}/worktree" "${home}/.dotfiles"
  rcm_home

  run_readme_cleanup bash

  expect_rcm_links_removed
}

run_cases "$@"
