#!/usr/bin/bash
set -euo pipefail

code_root="${WORKTREE_CLEAN_ROOT:-${HOME}/code}"
idle_days="${WORKTREE_CLEAN_IDLE_DAYS:-14}"
dry_run=false

# Ignored directories that a reinstall or rebuild recreates, plus agent working data (.tau, .cape)
# that has no use once the PR is merged or closed. Only directory entries match, so an ignored file
# named "out" or "build" still blocks removal. Any other ignored path blocks removal, because
# git worktree remove deletes ignored files without asking.
disposable_ignored_pattern='(^|/)(node_modules|\.next|\.turbo|dist|build|out|target|coverage|\.cache|\.vite|\.svelte-kit|\.direnv|\.pnpm-store|\.fallow|\.stryker-tmp|\.wrangler|\.tau|\.cape|dist-[^/]+)/|(^|/)(\.husky|\.vite-hooks)/_/|\.tsbuildinfo$|\.eslintcache$|(^|/)\.DS_Store$|(^|/)(stryker|npm-debug|yarn-error|yarn-debug|pnpm-debug|lerna-debug)\.log$'

# File names that hold secrets. A match anywhere in a worktree, even inside a disposable directory
# such as build/, blocks removal and stripping.
secret_name_filters=(
  -name '.env' -o -name '.env.*' -o -name '.env-*' -o -name '.env_*' -o -name '.envrc'
  -o -name '.dev.vars' -o -name '.dev.vars.*' -o -name '*.pem' -o -name '*.key' -o -name '*.p12'
  -o -name '*.pfx' -o -name '*.tfvars' -o -name 'id_rsa*' -o -name 'id_ed25519*' -o -name '.npmrc'
  -o -name '.netrc'
)

stripped_directory_names=(node_modules .next .turbo)
strip_search_depth=6

removed_count=0
stripped_count=0
skipped_dirty_count=0
skipped_young_count=0
error_count=0
kept_count=0

scratch_directory=""

# Logs go to stderr, because several functions print their result on stdout.
log() {
  printf '%s\n' "${*}" >&2
}

cleanup_scratch() {
  if [[ -n ${scratch_directory} ]]; then
    rm -rf -- "${scratch_directory}"
  fi
}

record_error() {
  local subject="${1}"
  local reason="${2}"

  log "error ${subject}: ${reason}"
  error_count=$((error_count + 1))
}

parse_arguments() {
  local argument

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

  if [[ ! ${idle_days} =~ ^[0-9]{1,4}$ ]]; then
    log "invalid WORKTREE_CLEAN_IDLE_DAYS: ${idle_days}" >&2
    exit 2
  fi

  idle_days=$((10#${idle_days}))

  if ! code_root=$(realpath -e -- "${code_root}"); then
    log "code root not found: ${WORKTREE_CLEAN_ROOT:-${HOME}/code}" >&2
    exit 1
  fi
}

# Agent worktrees under this directory are removed by the T3 app itself.
is_t3_worktree() {
  local worktree="${1}"
  local t3_root="${code_root}/worktrees"

  [[ ${worktree} == "${t3_root}" || ${worktree} == "${t3_root}/"* ]]
}

# Only real paths under the code root qualify. A path that resolves elsewhere through a symlink is
# skipped.
is_real_path_inside_code_root() {
  local worktree="${1}"
  local resolved

  resolved=$(realpath -e -- "${worktree}" 2> /dev/null) || return 1

  [[ ${resolved} == "${worktree}" && ${worktree} == "${code_root}/"* ]]
}

# Writes NUL-separated git directories, relative to the code root, to the given file. The search runs
# from inside the code root, so characters such as * in its path are not read as patterns.
find_repositories() {
  local output_file="${1}"

  (
    cd "${code_root}" \
      && find . -mindepth 1 -maxdepth 3 \
        \( -path ./worktrees -prune \) -o \
        \( -name node_modules -prune \) -o \
        \( \( -name .bare -o -name .git \) -type d -print0 -prune \)
  ) > "${output_file}"
}

# Writes NUL-separated "path" and "branch" pairs for each worktree to the given file. Bare, locked
# and prunable entries are left out. A detached HEAD has the branch "-".
list_worktrees() {
  local git_directory="${1}"
  local output_file="${2}"
  local porcelain_file="${scratch_directory}/porcelain"
  local field
  local path=""
  local branch="-"
  local skip=false

  git --git-dir="${git_directory}" worktree list --porcelain -z > "${porcelain_file}" || return 1
  : > "${output_file}" || return 1

  while IFS= read -r -d '' field; do
    case "${field}" in
      "worktree "*)
        path="${field#worktree }"
        branch="-"
        skip=false
        ;;
      "branch refs/heads/"*)
        branch="${field#branch refs/heads/}"
        ;;
      bare | locked | "locked "* | prunable | "prunable "*)
        skip=true
        ;;
      "")
        if [[ -n ${path} && ${skip} == false ]]; then
          printf '%s\0%s\0' "${path}" "${branch}" >> "${output_file}" || return 1
        fi
        path=""
        ;;
    esac
  done < "${porcelain_file}"
}

# Prints the default branch from origin/HEAD. Fails when origin/HEAD is not set, because a guess
# such as "main" could make the real default branch a removal candidate.
default_branch_of() {
  local worktree="${1}"
  local remote_head

  remote_head=$(git -C "${worktree}" symbolic-ref --quiet refs/remotes/origin/HEAD 2> /dev/null) || return 1
  printf '%s\n' "${remote_head#refs/remotes/origin/}"
}

# Prints the time of the newest HEAD reflog entry (commit, checkout, reset), or 0 when there is no
# entry. Fails when git fails. Reading through git covers both the files and the reftable backends.
last_reflog_time_of() {
  local worktree="${1}"
  local selector
  local exists_status=0
  local branch
  local head

  if ! selector=$(git -C "${worktree}" reflog show -1 --date=unix --format=%gd HEAD 2> /dev/null); then
    git -C "${worktree}" reflog exists HEAD || exists_status=$?

    # Only a missing reflog is expected, and only on a branch without commits.
    if ((exists_status != 1)); then
      return 1
    fi

    branch=$(current_branch_of "${worktree}") || return 1
    head=$(current_head_of "${worktree}" "${branch}") || return 1

    if [[ ${head} == "-" ]]; then
      printf '0\n'
      return
    fi

    return 1
  fi

  if [[ ${selector} =~ \{([0-9]+)\}$ ]]; then
    printf '%s\n' "${BASH_REMATCH[1]}"
    return
  fi

  printf '0\n'
}

# Prints the newest change time in seconds: the given reflog time or any tracked or untracked file
# that is not ignored. Tracked files deleted from the working tree are left out. Fails when the file
# list or any listed file cannot be read.
last_activity_of() {
  local worktree="${1}"
  local reflog_time="${2}"
  local files_file="${scratch_directory}/files"
  local deleted_file="${scratch_directory}/deleted"
  local present_file="${scratch_directory}/present"
  local times_file="${scratch_directory}/times"
  local newest_file_time

  git -C "${worktree}" ls-files -z --cached --others --exclude-standard > "${files_file}" || return 1
  git -C "${worktree}" ls-files -z --deleted > "${deleted_file}" || return 1

  LC_ALL=C comm -z -23 \
    <(LC_ALL=C sort -z -u "${files_file}") \
    <(LC_ALL=C sort -z -u "${deleted_file}") > "${present_file}" || return 1

  (cd "${worktree}" && xargs -0 -r stat -c %Y -- < "${present_file}" > "${times_file}") || return 1

  newest_file_time=$(sort -n "${times_file}" | tail -n 1) || return 1

  if ((${newest_file_time:-0} > reflog_time)); then
    printf '%s\n' "${newest_file_time}"
    return
  fi

  printf '%s\n' "${reflog_time}"
}

# Prints "clean" or "dirty". Files marked assume-unchanged or skip-worktree count as dirty, because
# git status does not show edits to them. Fails when git fails.
worktree_status_of() {
  local worktree="${1}"
  local changes
  local file_flags
  local hidden_files

  changes=$(git -C "${worktree}" status --porcelain --untracked-files=normal --ignore-submodules=none) || return 1
  file_flags=$(git -C "${worktree}" ls-files -v) || return 1
  hidden_files=$(grep -E '^([a-z]|S) ' <<< "${file_flags}") || hidden_files=""

  if [[ -n ${changes} || -n ${hidden_files} ]]; then
    printf 'dirty\n'
    return
  fi

  printf 'clean\n'
}

# Prints the full name of the checked-out branch, or "-" for a detached HEAD. Fails when git fails.
current_branch_of() {
  local worktree="${1}"
  local branch
  local exit_status=0

  branch=$(git -C "${worktree}" symbolic-ref --quiet HEAD 2> /dev/null) || exit_status=$?

  if ((exit_status == 1)); then
    printf -- '-\n'
    return
  fi

  if ((exit_status != 0)); then
    return 1
  fi

  printf '%s\n' "${branch}"
}

# Prints the HEAD commit, or "-" when the branch has no commits yet. Fails when git fails.
current_head_of() {
  local worktree="${1}"
  local branch="${2}"
  local head
  local ref_status=0

  if head=$(git -C "${worktree}" rev-parse --verify --quiet HEAD); then
    printf '%s\n' "${head}"
    return
  fi

  if [[ ${branch} == "-" ]]; then
    return 1
  fi

  git -C "${worktree}" show-ref --verify --quiet "${branch}" || ref_status=$?

  if ((ref_status == 1)); then
    printf -- '-\n'
    return
  fi

  return 1
}

# Prints "status<TAB>HEAD<TAB>branch<TAB>reflog time", the state that must not change between the
# checks and a deletion. Fails when git fails.
worktree_state_of() {
  local worktree="${1}"
  local status
  local branch
  local head
  local reflog_time

  status=$(worktree_status_of "${worktree}") || return 1
  branch=$(current_branch_of "${worktree}") || return 1
  head=$(current_head_of "${worktree}" "${branch}") || return 1
  reflog_time=$(last_reflog_time_of "${worktree}") || return 1

  printf '%s\t%s\t%s\t%s\n' "${status}" "${head}" "${branch}" "${reflog_time}"
}

# Prints the branch name stored in a worktree state, or "-" for a detached HEAD.
branch_in_state() {
  local state="${1}"
  local status
  local head
  local branch

  IFS=$'\t' read -r status head branch _ <<< "${state}"
  printf '%s\n' "${branch#refs/heads/}"
}

# Prints the reflog time stored in a worktree state.
reflog_time_in_state() {
  local state="${1}"
  local reflog_time

  IFS=$'\t' read -r _ _ _ reflog_time <<< "${state}"
  printf '%s\n' "${reflog_time}"
}

is_tracked() {
  local worktree="${1}"
  local relative_path="${2}"

  git -C "${worktree}" ls-files --error-unmatch -- ":(literal)${relative_path}" > /dev/null 2>&1
}

# Prints untracked files and symlinks with secret names under the given directory. Inside
# node_modules only its top level is searched, because packages ship fixtures with these names.
#
# Paths are searched relative to the worktree, so characters such as * in the worktree path are not
# read as patterns. The relative directory is "." for the whole worktree.
list_secret_files() {
  local worktree="${1}"
  local relative_directory="${2}"
  local candidates_file="${scratch_directory}/secret-candidates"
  local file
  local relative_path

  (
    cd "${worktree}" \
      && find "${relative_directory}" \
        \( -path ./.git -prune \) -o \
        \( -path '*/node_modules/*' -type d -prune \) -o \
        \( \( -type f -o -type l \) \( "${secret_name_filters[@]}" \) -print0 \)
  ) > "${candidates_file}" || return 1

  while IFS= read -r -d '' file; do
    relative_path="${file#./}"

    if ! is_tracked "${worktree}" "${relative_path}"; then
      printf '%q\n' "${relative_path}"
    fi
  done < "${candidates_file}"
}

# Prints nested git repositories under the given relative directory, which may hold unpushed
# commits: any .git entry and any bare repository (a directory with HEAD, objects and refs).
# node_modules is searched too, because a package directory can itself be a repository.
list_nested_repositories() {
  local worktree="${1}"
  local relative_directory="${2}"
  local markers_file="${scratch_directory}/repository-markers"
  local marker
  local repository

  (
    cd "${worktree}" \
      && find "${relative_directory}" -mindepth 1 \
        \( -path ./.git -prune \) -o \
        \( -name .git -print0 -prune \) -o \
        \( -name HEAD \( -type f -o -type l \) -print0 \)
  ) > "${markers_file}" || return 1

  while IFS= read -r -d '' marker; do
    if [[ ${marker##*/} == ".git" ]]; then
      printf '%q\n' "${marker#./}"
      continue
    fi

    repository="${marker%/HEAD}"

    if [[ -d ${worktree}/${repository}/objects && -d ${worktree}/${repository}/refs ]]; then
      printf '%q\n' "${repository#./}"
    fi
  done < "${markers_file}"
}

# Prints ignored paths that are not build output or agent data, secret files anywhere and nested
# repositories. Fails when any list cannot be read.
list_precious_ignored() {
  local worktree="${1}"
  local ignored_file="${scratch_directory}/ignored"
  local undisposable_file="${scratch_directory}/undisposable"
  local grep_status=0
  local secret_files
  local nested_repositories
  local path

  git -C "${worktree}" ls-files -z --others --ignored --exclude-standard --directory > "${ignored_file}" || return 1
  grep -zEv "${disposable_ignored_pattern}" < "${ignored_file}" > "${undisposable_file}" || grep_status=$?

  if ((grep_status > 1)); then
    return 1
  fi

  secret_files=$(list_secret_files "${worktree}" .) || return 1
  nested_repositories=$(list_nested_repositories "${worktree}" .) || return 1

  while IFS= read -r -d '' path; do
    printf '%q\n' "${path}"
  done < "${undisposable_file}"

  printf '%s\n%s\n' "${secret_files}" "${nested_repositories}" | grep . || true
}

# Prints the PR state when the newest PR for the branch contains every local commit. Prints nothing
# when there is no such PR, its head commit is not in the local repository, or gh cannot answer,
# for example for a repository outside GitHub. Fails when the ancestry check fails.
pull_request_state_of() {
  local worktree="${1}"
  local branch="${2}"
  local pull_request
  local state
  local pull_request_head
  local ancestor_status=0

  if ! pull_request=$(cd "${worktree}" && gh pr list --head "${branch}" --state all --limit 1 \
    --json state,headRefOid --jq '.[0] | select(. != null) | "\(.state) \(.headRefOid)"' 2> /dev/null); then
    return
  fi

  if [[ -z ${pull_request} ]]; then
    return
  fi

  read -r state pull_request_head <<< "${pull_request}"

  if ! git -C "${worktree}" cat-file -e "${pull_request_head}^{commit}" 2> /dev/null; then
    return
  fi

  git -C "${worktree}" merge-base --is-ancestor HEAD "${pull_request_head}" || ancestor_status=$?

  if ((ancestor_status > 1)); then
    return 1
  fi

  if ((ancestor_status == 0)); then
    printf '%s\n' "${state}"
  fi
}

# Prints "same" when status, HEAD and branch still match the checked state, else "changed". Fails
# when git fails.
compare_with_checked_state() {
  local worktree="${1}"
  local checked_state="${2}"
  local current_state

  current_state=$(worktree_state_of "${worktree}") || return 1

  if [[ ${current_state} == "${checked_state}" ]]; then
    printf 'same\n'
    return
  fi

  printf 'changed\n'
}

# Writes NUL-separated build output directories, relative to the worktree, to the given file.
list_strippable_directories() {
  local worktree="${1}"
  local output_file="${2}"
  local name_filters=()
  local name

  for name in "${stripped_directory_names[@]}"; do
    if ((${#name_filters[@]} > 0)); then
      name_filters+=(-o)
    fi
    name_filters+=(-name "${name}")
  done

  (
    cd "${worktree}" \
      && find . -mindepth 1 -maxdepth "${strip_search_depth}" -path ./.git -prune -o \
        -type d \( "${name_filters[@]}" \) -print0 -prune
  ) > "${output_file}"
}

# Prints why a directory must be kept, or nothing when it may be stripped: it must belong to the
# worktree itself, not to a repository nested in it, git must ignore it, and it must hold no tracked
# file, secret file or nested repository. The directory is relative to the worktree. Fails when git
# or find fails.
strip_blocker_of() {
  local worktree="${1}"
  local relative_path="${2#./}"
  local owning_repository
  local ignore_status=0
  local tracked_files
  local secret_files
  local nested_repositories

  owning_repository=$(git -C "${worktree}/${relative_path}" rev-parse --show-toplevel) || return 1

  if [[ ${owning_repository} != "${worktree}" ]]; then
    printf 'inside a nested repository\n'
    return
  fi

  git -C "${worktree}" check-ignore --quiet -- "${relative_path}" || ignore_status=$?

  if ((ignore_status == 1)); then
    printf 'not ignored\n'
    return
  fi

  if ((ignore_status != 0)); then
    return 1
  fi

  tracked_files=$(git -C "${worktree}" ls-files -- ":(literal)${relative_path}") || return 1

  if [[ -n ${tracked_files} ]]; then
    printf 'holds tracked files\n'
    return
  fi

  secret_files=$(list_secret_files "${worktree}" "./${relative_path}") || return 1

  if [[ -n ${secret_files} ]]; then
    printf 'holds secret files: %s\n' "$(printf '%s' "${secret_files}" | tr '\n' ' ')"
    return
  fi

  nested_repositories=$(list_nested_repositories "${worktree}" "./${relative_path}") || return 1

  if [[ -n ${nested_repositories} ]]; then
    printf 'holds a nested repository\n'
  fi
}

# Deletes one directory, relative to the worktree, after the final checks. A dry run runs the same
# checks and only reports. Fails when a check or the deletion fails.
strip_directory() {
  local worktree="${1}"
  local directory="${worktree}/${2#./}"
  local checked_state="${3}"
  local comparison
  local blocker

  comparison=$(compare_with_checked_state "${worktree}" "${checked_state}") || return 1

  if [[ ${comparison} != "same" ]]; then
    log "keep ${directory}: worktree changed during the run"
    return
  fi

  blocker=$(strip_blocker_of "${worktree}" "${2}") || return 1

  if [[ -n ${blocker} ]]; then
    log "keep ${directory}: ${blocker}"
    return
  fi

  if [[ ${dry_run} == true ]]; then
    log "dry-run: would strip ${directory}"
    printf 'stripped\n' >> "${scratch_directory}/strip-results"
    return
  fi

  rm -rf -- "${directory}" || return 1
  log "stripped ${directory}"
  printf 'stripped\n' >> "${scratch_directory}/strip-results"
}

strip_build_output() {
  local worktree="${1}"
  local checked_state="${2}"
  local directories_file="${scratch_directory}/strippable"
  local directory
  local nested_repositories

  : > "${scratch_directory}/strip-results"

  # A nested repository may hold unpushed work that depends on the build output around it.
  if ! nested_repositories=$(list_nested_repositories "${worktree}" .); then
    record_error "${worktree}" "could not list nested repositories"
    return
  fi

  if [[ -n ${nested_repositories} ]]; then
    log "keep build output in ${worktree}: holds nested repositories: $(printf '%s' "${nested_repositories}" | tr '\n' ' ')"
    return
  fi

  if ! list_strippable_directories "${worktree}" "${directories_file}"; then
    record_error "${worktree}" "could not list build output"
    return
  fi

  while IFS= read -r -d '' directory; do
    if ! strip_directory "${worktree}" "${directory}" "${checked_state}"; then
      record_error "${worktree}/${directory#./}" "could not check or strip"
    fi
  done < "${directories_file}"

  if [[ -s ${scratch_directory}/strip-results ]]; then
    stripped_count=$((stripped_count + 1))
  fi
}

is_removal_candidate() {
  local worktree="${1}"
  local branch="${2}"
  local default_branch="${3}"

  # A main working tree has a .git directory. Only linked worktrees, with a .git file, are removed.
  if [[ ! -f ${worktree}/.git ]]; then
    return 1
  fi

  if [[ -z ${default_branch} ]]; then
    return 1
  fi

  [[ ${branch} != "-" && ${branch} != "${default_branch}" ]]
}

# Prints "removed" when the worktree was removed or would be in a dry run, "kept" otherwise. Fails
# when a check or the removal fails.
try_remove() {
  local worktree="${1}"
  local branch="${2}"
  local checked_state="${3}"
  local idle_days_actual="${4}"
  local pull_request_state
  local removal_reason
  local precious_ignored
  local comparison

  pull_request_state=$(pull_request_state_of "${worktree}" "${branch}") || return 1

  if [[ ${pull_request_state} != "MERGED" && ${pull_request_state} != "CLOSED" ]]; then
    printf 'kept\n'
    return
  fi

  removal_reason="PR ${pull_request_state,,}, idle ${idle_days_actual}d"
  precious_ignored=$(list_precious_ignored "${worktree}") || return 1

  if [[ -n ${precious_ignored} ]]; then
    log "keep ${worktree} (${removal_reason}): ignored files that are not build output: $(printf '%s' "${precious_ignored}" | tr '\n' ' ')"
    printf 'kept\n'
    return
  fi

  comparison=$(compare_with_checked_state "${worktree}" "${checked_state}") || return 1

  if [[ ${comparison} != "same" ]]; then
    log "keep ${worktree}: changed during the run"
    printf 'kept\n'
    return
  fi

  if [[ ${dry_run} == true ]]; then
    log "dry-run: would remove ${worktree} (${removal_reason})"
    printf 'removed\n'
    return
  fi

  git -C "${worktree}" worktree remove "${worktree}" || return 1
  log "removed ${worktree} (${removal_reason})"
  printf 'removed\n'
}

clean_worktree() {
  local worktree="${1}"
  local branch="${2}"
  local now="${3}"
  local last_activity
  local idle_days_actual
  local checked_state
  local default_branch
  local removal

  # The state is read first. A commit or file edit after it changes the state, and the final check
  # before any deletion catches that.
  if ! checked_state=$(worktree_state_of "${worktree}"); then
    record_error "${worktree}" "could not read git status or HEAD"
    return
  fi

  if ! last_activity=$(last_activity_of "${worktree}" "$(reflog_time_in_state "${checked_state}")"); then
    record_error "${worktree}" "could not read last activity"
    return
  fi

  idle_days_actual=$(((now - last_activity) / 86400))

  if ((idle_days_actual < idle_days)); then
    skipped_young_count=$((skipped_young_count + 1))
    return
  fi

  if [[ ${checked_state} == dirty$'\t'* ]]; then
    log "skip ${worktree}: uncommitted changes, idle ${idle_days_actual}d"
    skipped_dirty_count=$((skipped_dirty_count + 1))
    return
  fi

  # The PR lookup and the final check before deletion must use the same branch.
  if [[ $(branch_in_state "${checked_state}") != "${branch}" ]]; then
    log "skip ${worktree}: branch changed during the run"
    return
  fi

  if ! default_branch=$(default_branch_of "${worktree}"); then
    default_branch=""

    if [[ -f ${worktree}/.git ]]; then
      log "keep ${worktree}: origin/HEAD is not set, so the default branch is unknown"
    fi
  fi

  removal="kept"

  if is_removal_candidate "${worktree}" "${branch}" "${default_branch}"; then
    if ! removal=$(try_remove "${worktree}" "${branch}" "${checked_state}" "${idle_days_actual}"); then
      record_error "${worktree}" "could not check or remove the worktree"
      return
    fi
  fi

  if [[ ${removal} == "removed" ]]; then
    removed_count=$((removed_count + 1))
    return
  fi

  kept_count=$((kept_count + 1))
  strip_build_output "${worktree}" "${checked_state}"
}

prune_pnpm_store() {
  if ((removed_count + stripped_count == 0)); then
    return
  fi

  if ! command -v pnpm > /dev/null; then
    log "pnpm not found, skipping store prune"
    return
  fi

  if [[ ${dry_run} == true ]]; then
    log "dry-run: would run pnpm store prune"
    return
  fi

  if ! pnpm store prune; then
    record_error "pnpm store" "prune failed"
  fi
}

clean_repository() {
  local git_directory="${1}"
  local now="${2}"
  local worktrees_file="${scratch_directory}/worktrees"
  local worktree
  local branch
  local inside_work_tree

  if ! list_worktrees "${git_directory}" "${worktrees_file}"; then
    record_error "${git_directory}" "could not list worktrees"
    return
  fi

  while IFS= read -r -d '' worktree && IFS= read -r -d '' branch; do
    if is_t3_worktree "${worktree}" || ! is_real_path_inside_code_root "${worktree}"; then
      continue
    fi

    if ! inside_work_tree=$(git -C "${worktree}" rev-parse --is-inside-work-tree); then
      record_error "${worktree}" "could not read the work tree"
      continue
    fi

    # A .bare directory without core.bare=true is listed as a worktree, but it has no work tree.
    if [[ ${inside_work_tree} != "true" ]]; then
      continue
    fi

    clean_worktree "${worktree}" "${branch}" "${now}"
  done < "${worktrees_file}"
}

main() {
  local repositories_file
  local git_directory
  local now

  parse_arguments "${@}"
  now=$(date +%s)

  scratch_directory=$(mktemp -d)
  trap cleanup_scratch EXIT
  repositories_file="${scratch_directory}/repositories"

  if ! find_repositories "${repositories_file}"; then
    log "could not list repositories under ${code_root}" >&2
    exit 1
  fi

  while IFS= read -r -d '' git_directory; do
    clean_repository "${code_root}/${git_directory#./}" "${now}"
  done < "${repositories_file}"

  prune_pnpm_store

  log "removed ${removed_count}, stripped ${stripped_count}, kept ${kept_count}, skipped as dirty ${skipped_dirty_count}, skipped as active ${skipped_young_count}, errors ${error_count}"

  if ((error_count > 0)); then
    exit 1
  fi
}

main "${@}"
