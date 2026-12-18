import { mkdirSync, renameSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { dirname } from 'node:path'

import { entersRepository, isOurs, isStale, leavesHome } from './classify.ts'
import type { Action, Situation } from './context.ts'
import { DotfilesError } from './errors.ts'
import { isLink } from './paths.ts'

function ensureInsideHome(situation: Situation, target: string) {
  const { context } = situation

  if (leavesHome(context, target) || entersRepository(context, target)) {
    throw new DotfilesError(
      `a linked folder now leads ${target} outside HOME or into the repository`
    )
  }
}

function replaceLink(target: string, source: string) {
  const temporary = `${target}.dotfiles-${process.pid}`

  symlinkSync(source, temporary)
  try {
    renameSync(temporary, target)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

// Checks each target again right before the write, so a file that appeared
// since the plan is left alone.
function applyAction(situation: Situation, action: Action) {
  const { target } = action
  const source = situation.plan.plannedSource.get(target) ?? ''

  if (action.kind === 'prune') {
    if (!isStale(situation, target)) {
      throw new DotfilesError(`${target} changed since the plan`)
    }
    unlinkSync(target)
    return
  }

  ensureInsideHome(situation, target)

  if (action.kind === 'replace') {
    if (!isLink(target) || !isOurs(situation, target)) {
      throw new DotfilesError(`${target} changed since the plan`)
    }
    replaceLink(target, source)
    return
  }

  mkdirSync(dirname(target), { recursive: true })
  symlinkSync(source, target)
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

// Applies each action and returns how many failed. A failure does not stop
// the rest, so the state file records every link as it stands.
export function applyActions(situation: Situation, actions: Action[]) {
  let failures = 0

  for (const action of actions) {
    try {
      applyAction(situation, action)
    } catch (error) {
      failures += 1
      console.error(
        `dotfiles: cannot ${action.kind} ${action.target}: ${describe(error)}`
      )
    }
  }

  return failures
}
