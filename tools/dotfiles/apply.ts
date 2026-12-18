import {
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'

import { escapeReason, isOurs, isStale } from './classify.ts'
import type { Action, Situation } from './context.ts'
import { DotfilesError, describe } from './errors.ts'
import { readLink, targetKey } from './paths.ts'

type Aside = { folder: string; moved: string }

function ensureInsideHome(situation: Situation, target: string) {
  const reason = escapeReason(situation.context, target)

  if (reason !== undefined) {
    throw new DotfilesError(`${reason} now`)
  }
}

// Moves the target into a new folder beside it. The checks that follow then
// read the object that will be removed, not one that appears after them.
function moveAside(target: string): Aside {
  const folder = mkdtempSync(join(dirname(target), '.dotfiles-'))
  const moved = join(folder, basename(target))

  try {
    renameSync(target, moved)
  } catch (error) {
    rmdirSync(folder)
    throw error
  }

  return { folder, moved }
}

function removeAside(aside: Aside) {
  unlinkSync(aside.moved)
  rmdirSync(aside.folder)
}

// Puts the moved object back without replacing anything that appeared at
// the target since, and fails with the object's new path if it cannot.
function restore(aside: Aside, target: string) {
  try {
    if (lstatSync(aside.moved).isDirectory()) {
      renameSync(aside.moved, target)
      rmdirSync(aside.folder)
      return
    }

    linkSync(aside.moved, target)
    removeAside(aside)
  } catch (error) {
    throw new DotfilesError(
      `${target} changed since the plan, and moving it back failed; it is at ${aside.moved}: ${describe(error)}`
    )
  }
}

function changedSincePlan(target: string) {
  return new DotfilesError(`${target} changed since the plan`)
}

function prune(situation: Situation, action: Action) {
  if (!isStale(situation, targetKey(action.target), action)) {
    throw changedSincePlan(action.target)
  }

  const aside = moveAside(action.target)

  if (readLink(aside.moved) !== action.source) {
    restore(aside, action.target)
    throw changedSincePlan(action.target)
  }

  removeAside(aside)
}

function replace(situation: Situation, action: Action) {
  ensureInsideHome(situation, action.target)

  const aside = moveAside(action.target)

  if (!isOurs(situation, action.target, readLink(aside.moved))) {
    restore(aside, action.target)
    throw changedSincePlan(action.target)
  }

  try {
    symlinkSync(action.source, action.target)
  } catch (error) {
    restore(aside, action.target)
    throw error
  }

  removeAside(aside)
}

function link(situation: Situation, action: Action) {
  ensureInsideHome(situation, action.target)
  mkdirSync(dirname(action.target), { recursive: true })
  symlinkSync(action.source, action.target)
}

// Applies each action and returns how many failed. A failure does not stop
// the rest, so the state file records every link as it stands.
export function applyActions(situation: Situation, actions: Action[]) {
  const steps = { link, replace, prune }
  let failures = 0

  for (const action of actions) {
    try {
      steps[action.kind](situation, action)
    } catch (error) {
      failures += 1
      console.error(
        `dotfiles: cannot ${action.kind} ${action.target}: ${describe(error)}`
      )
    }
  }

  return failures
}
