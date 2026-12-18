#!/usr/bin/env node

// Links the files that the links manifest names for this host into HOME.
//
// Each manifest line is "<hosts> <source> <target>". Hosts is "*" or a
// comma-separated list. A directory source links each tracked file inside it.
// A file line wins over a directory line for the same file, and the target "-"
// leaves the file unlinked. A "*" in a file line's target folder matches
// existing directories.
//
// A planned target that already links into the repository is adopted. Every
// planned link is recorded in the state file, and only a recorded link that
// still points at its recorded source is removed when it leaves the manifest.
// The tool never replaces a real file or a link that points elsewhere. When
// anything blocks the plan, it reports each problem and changes nothing.

import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'

import { applyActions } from './dotfiles/apply.ts'
import { planActions, recordedLinks } from './dotfiles/classify.ts'
import type { Context, Situation } from './dotfiles/context.ts'
import { DotfilesError } from './dotfiles/errors.ts'
import { readManifest } from './dotfiles/manifest.ts'
import {
  hasUnsupportedCharacter,
  isFile,
  resolvePath,
  targetKey,
} from './dotfiles/paths.ts'
import { buildPlan } from './dotfiles/plan.ts'
import { createPendingState, readState, writeState } from './dotfiles/state.ts'

const usage = `usage: dotfiles link [--dry-run] [--host <name>]
       dotfiles status [--host <name>]`

type Arguments = { command: 'link' | 'status'; dryRun: boolean; host: string }

class UsageError extends Error {}

function parseArguments(values: string[]): Arguments {
  let command: Arguments['command'] | undefined
  let dryRun = false
  let host = hostname()
  const pending = [...values]

  while (pending.length > 0) {
    const value = pending.shift()

    if (value === '--host' && pending.length > 0) {
      host = pending.shift() ?? host
    } else if (value === '--dry-run') {
      dryRun = true
    } else if (
      (value === 'link' || value === 'status') &&
      command === undefined
    ) {
      command = value
    } else {
      throw new UsageError()
    }
  }

  if (command === undefined || (command === 'status' && dryRun)) {
    throw new UsageError()
  }

  return { command, dryRun, host }
}

function listTrackedFiles(repository: string) {
  try {
    const listing = execFileSync('git', ['-C', repository, 'ls-files', '-z'], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'inherit'],
    })

    return listing.split('\0').filter((file) => file !== '')
  } catch {
    throw new DotfilesError('cannot list the tracked files')
  }
}

function createContext(host: string): Context {
  const repository = realpathSync(join(import.meta.dirname, '..'))
  const home = process.env['HOME'] ?? homedir()
  const stateHome = process.env['XDG_STATE_HOME'] || join(home, '.local/state')
  const state = join(stateHome, 'dotfiles/links')

  if (hasUnsupportedCharacter(repository)) {
    throw new DotfilesError(
      `a tab or newline in the checkout path ${repository}`
    )
  }

  return {
    repository,
    home,
    realHome: resolvePath(home),
    host,
    state,
    stateKey: targetKey(state),
    trackedFiles: [],
  }
}

function prepare(host: string) {
  const context = createContext(host)
  const manifest = join(context.repository, 'links')

  if (!isFile(manifest)) {
    throw new DotfilesError(`missing manifest: ${manifest}`)
  }

  context.trackedFiles = listTrackedFiles(context.repository)
  const { lines, problems } = readManifest(manifest, host)
  const plan = buildPlan(context, lines, problems)
  const situation: Situation = {
    context,
    plan,
    recorded: readState(context.state),
  }
  const { actions, problems: conflicts } = planActions(situation)
  plan.problems.push(...conflicts)

  return { situation, actions }
}

function run(values: string[]) {
  const { command, dryRun, host } = parseArguments(values)
  const { situation, actions } = prepare(host)
  const { problems } = situation.plan

  for (const line of [
    ...problems,
    ...actions.map((action) => `${action.kind} ${action.target}`),
  ]) {
    console.log(line)
  }

  if (command === 'status') {
    return problems.length === 0 && actions.length === 0 ? 0 : 1
  }

  if (problems.length > 0) {
    return 1
  }

  if (dryRun) {
    return 0
  }

  const pending = createPendingState(situation.context.state)
  const failures = applyActions(situation, actions)
  writeState(situation.context.state, pending, recordedLinks(situation))

  if (failures > 0) {
    throw new DotfilesError('some links failed; run dotfiles status')
  }

  return 0
}

function main() {
  try {
    return run(process.argv.slice(2))
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(usage)
      return 2
    }

    if (error instanceof DotfilesError) {
      console.error(`dotfiles: ${error.message}`)
      return 1
    }

    throw error
  }
}

process.exitCode = main()
