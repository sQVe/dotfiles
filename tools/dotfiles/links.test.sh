#!/usr/bin/env bash

# Tests for the shipped links.conf and the README's rcm cleanup.
#
# usage: links.test.sh [case-name]

# shellcheck source=test-helpers.sh
source "$(dirname -- "$0")/test-helpers.sh"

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
  local shipped
  shipped="$(realpath -- "$(dirname -- "${script}")/../..")"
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
  local shipped file
  shipped="$(realpath -- "$(dirname -- "${script}")/../..")"
  shredder_home "${FUNCNAME[0]}"

  while IFS= read -r -d '' file; do
    case "${file}" in
      config/* | gnupg/* | local/* | mailcap) ;;
      *) continue ;;
    esac

    mkdir -p "$(dirname -- "${home}/.${file}")"
    ln -s "${shipped}/${file}" "${home}/.${file}"
  done < <(git -C "${shipped}" ls-files -z)

  plan_shipped_manifest shredder

  local expected
  expected="$(printf 'link %s\n' "${home}/.config/zsh/.zimrc" "${home}/.config/zsh/.zshenv" \
    "${home}/.config/zsh/.zshrc" "${home}/dev/cargo/config.toml")"
  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ "$(sort <<< "${output}")" = "${expected}" ] || fail "plan changes rcm links: ${output}"
}

test_shipped_manifest_plans_nothing_on_bullerbyn_before_the_cutover() {
  home="${root}/${FUNCNAME[0]}/home"
  mkdir -p "${home}"

  plan_shipped_manifest bullerbyn

  [ "${status}" -eq 0 ] || fail "exit ${status}: ${output}"
  [ -z "${output}" ] || fail "planned links: ${output}"
}

run_cases "$@"
