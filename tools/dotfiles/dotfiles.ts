#!/usr/bin/env node

// Links the files that links.conf names for this host into HOME.
//
// Each manifest line is "<hosts> <source> <target>". Hosts is "*" or a
// comma-separated list. The tool refuses a host that no line names, since a
// "*" line alone does not show that the host is known. A directory source links each tracked file inside it.
// A file line wins over a directory line for the same file, and the target "-"
// leaves the file unlinked. A "*" in a file line's target folder matches
// existing directories, and no other glob character is allowed.
//
// A planned target that already links into the repository is taken over. Every
// planned link is recorded in the state file, and only a recorded link that
// still points at its recorded source is removed when it leaves the manifest.
// A real file at a planned target is adopted: its content replaces the
// repository file, and the link replaces it. The tool refuses this when Git
// does not hold the repository file's content. It never replaces a real folder
// or a link that points elsewhere. When anything blocks the plan, it reports
// each problem and changes nothing.

import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { isAbsolute, join } from 'node:path'

import { applyActions } from './apply.ts'
import { planActions } from './classify.ts'
import type { Action, Context, Situation } from './context.ts'
import { DotfilesError } from './errors.ts'
import { readManifest } from './manifest.ts'
import { isFile, nameProblem, resolvePath, targetKey } from './paths.ts'
import { buildPlan } from './plan.ts'
import {
  linksBeforeApply,
  linksToRecord,
  readState,
  writeState,
} from './state.ts'

type Options = { dryRun: boolean; host: string }

type Command = {
  usage: string
  allowsDryRun: boolean
  run: (options: Options) => number
}

class UsageError extends Error {}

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

// Follows the XDG rule that a relative XDG_STATE_HOME is ignored.
function stateFolder(home: string) {
  const configured = process.env['XDG_STATE_HOME'] ?? ''

  return isAbsolute(configured) ? configured : join(home, '.local/state')
}

function createContext(): Context {
  const repository = realpathSync(join(import.meta.dirname, '../..'))
  const home = process.env['HOME'] ?? homedir()
  const state = join(stateFolder(home), 'dotfiles/links')
  const problem = nameProblem(repository)

  if (problem !== undefined) {
    throw new DotfilesError(`the checkout path ${repository}: ${problem}`)
  }

  return {
    repository,
    home,
    realHome: resolvePath(home),
    state,
    stateKey: targetKey(state),
  }
}

function prepare(host: string) {
  const context = createContext()
  const manifest = join(context.repository, 'links.conf')

  if (!isFile(manifest)) {
    throw new DotfilesError(`missing manifest: ${manifest}`)
  }

  const trackedFiles = listTrackedFiles(context.repository)
  const {
    lines,
    problems: manifestProblems,
    hostNamed,
  } = readManifest(manifest, host)

  // A host that no line names would only see the * lines, and prune
  // every link it recorded from its own lines.
  if (!hostNamed) {
    throw new DotfilesError(
      `no line in links.conf names the host ${host}; pass --host <name>`
    )
  }

  const plan = buildPlan(context, trackedFiles, lines)
  const situation: Situation = {
    context,
    plan,
    recorded: readState(context.state),
  }
  const { actions, problems: conflicts } = planActions(situation)
  const problems = [...manifestProblems, ...plan.problems, ...conflicts]

  return { situation, actions, problems }
}

function report(problems: string[], actions: Action[]) {
  for (const problem of problems) {
    console.log(problem)
  }

  for (const action of actions) {
    console.log(`${action.kind} ${action.target}`)
  }
}

function status(options: Options) {
  const { actions, problems } = prepare(options.host)

  report(problems, actions)

  return problems.length === 0 && actions.length === 0 ? 0 : 1
}

function link(options: Options) {
  const { situation, actions, problems } = prepare(options.host)
  const { state } = situation.context

  report(problems, actions)

  if (problems.length > 0) {
    return 1
  }

  if (options.dryRun) {
    return 0
  }

  writeState(state, linksBeforeApply(situation))
  const failures = applyActions(situation, actions)
  writeState(state, linksToRecord(situation))

  if (failures > 0) {
    throw new DotfilesError('some links failed; run dotfiles status')
  }

  return 0
}

const commands = {
  link: {
    usage: 'link [--dry-run] [--host <name>]',
    allowsDryRun: true,
    run: link,
  },
  status: { usage: 'status [--host <name>]', allowsDryRun: false, run: status },
} satisfies Record<string, Command>

type CommandName = keyof typeof commands

const usage = `usage: ${Object.values(commands)
  .map((command) => `dotfiles ${command.usage}`)
  .join('\n       ')}`

function isCommandName(value: string): value is CommandName {
  return Object.hasOwn(commands, value)
}

function parseArguments(values: string[]) {
  const pending = [...values]
  const options: Options = { dryRun: false, host: hostname() }
  let name: CommandName | undefined

  while (pending.length > 0) {
    const value = pending.shift() ?? ''

    if (value === '--host') {
      options.host = pending.shift() ?? ''

      if (options.host.startsWith('-')) {
        throw new UsageError()
      }
    } else if (value === '--dry-run') {
      options.dryRun = true
    } else if (name === undefined && isCommandName(value)) {
      name = value
    } else {
      throw new UsageError()
    }
  }

  if (name === undefined || options.host === '') {
    throw new UsageError()
  }

  if (options.dryRun && !commands[name].allowsDryRun) {
    throw new UsageError()
  }

  return { command: commands[name], options }
}

function main() {
  try {
    const { command, options } = parseArguments(process.argv.slice(2))

    return command.run(options)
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
