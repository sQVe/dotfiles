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

import { adoptProblem, copyIntoRepository, hasSameContent } from './adopt.ts'
import { escapeReason, isOurs, isStale } from './classify.ts'
import type { Action, Situation } from './context.ts'
import { DotfilesError, describe } from './errors.ts'
import { existsOrIsLink, readLink, targetKey } from './paths.ts'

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
      // rename would replace an empty folder that appeared at the target.
      if (existsOrIsLink(target)) {
        throw new DotfilesError('something now exists there')
      }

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

// Puts the moved object back unless it is the one the plan expects,
// also when the check itself fails.
function expectAside(aside: Aside, target: string, isExpected: () => boolean) {
  let expected = false

  try {
    expected = isExpected()
  } catch (error) {
    restore(aside, target)
    throw error
  }

  if (!expected) {
    restore(aside, target)
    throw changedSincePlan(target)
  }
}

function prune(situation: Situation, action: Action) {
  if (!isStale(situation, targetKey(action.target), action)) {
    throw changedSincePlan(action.target)
  }

  const aside = moveAside(action.target)

  expectAside(
    aside,
    action.target,
    () => readLink(aside.moved) === action.source
  )

  removeAside(aside)
}

function replace(situation: Situation, action: Action) {
  ensureInsideHome(situation, action.target)

  const aside = moveAside(action.target)

  expectAside(aside, action.target, () =>
    isOurs(situation, action.target, readLink(aside.moved))
  )

  try {
    symlinkSync(action.source, action.target)
  } catch (error) {
    restore(aside, action.target)
    throw error
  }

  removeAside(aside)
}

// If the link fails after the copy, both files hold the same content, so
// the next run can adopt the target again.
function adopt(situation: Situation, action: Action) {
  ensureInsideHome(situation, action.target)

  const aside = moveAside(action.target)

  try {
    // A parent can turn into a link between the check and the move.
    ensureInsideHome(situation, action.target)

    const problem = adoptProblem(situation.context, aside.moved, action.source)

    if (problem !== undefined) {
      throw new DotfilesError(problem)
    }

    copyIntoRepository(aside.moved, action.source)

    // A program that still has the file open can write to it during the copy.
    if (!hasSameContent(aside.moved, action.source)) {
      throw changedSincePlan(action.target)
    }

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

  // A parent can turn into a link between the check and the new link.
  try {
    ensureInsideHome(situation, action.target)
  } catch (error) {
    unlinkSync(action.target)
    throw error
  }
}

// Applies each action and returns how many failed. A failure does not stop
// the rest, so the state file records every link as it stands.
export function applyActions(situation: Situation, actions: Action[]) {
  const steps = { link, adopt, replace, prune }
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
