import { dirname } from 'node:path'

import type { Action, Context, Situation } from './context.ts'
import {
  existsOrIsLink,
  isDirectory,
  isInside,
  isLink,
  isSameFile,
  joinPath,
  readLink,
  resolvePath,
  targetKey,
} from './paths.ts'

type Classification =
  | { kind: 'ok' }
  | { kind: 'link' }
  | { kind: 'replace' }
  | { kind: 'conflict'; reason: string }

function pointsAt(target: string, source: string) {
  return isLink(target) && readLink(target) === source
}

function pointsAtRecordedSource(situation: Situation, target: string) {
  const recordedSource = situation.recorded.get(target)

  return recordedSource !== undefined && pointsAt(target, recordedSource)
}

function pointsIntoRepository(context: Context, target: string) {
  const destination = readLink(target)

  if (destination === undefined) {
    return false
  }

  const absolute = destination.startsWith('/')
    ? destination
    : joinPath(dirname(target), destination)

  return isInside(resolvePath(absolute), context.repository)
}

export function isOurs(situation: Situation, target: string) {
  return (
    pointsAtRecordedSource(situation, target) ||
    pointsIntoRepository(situation.context, target)
  )
}

function hasFileInParentPath(target: string) {
  let folder = dirname(target)

  while (!existsOrIsLink(folder) && folder !== '/') {
    folder = dirname(folder)
  }

  return !isDirectory(folder)
}

export function leavesHome(context: Context, target: string) {
  return !isInside(targetKey(target), context.realHome)
}

export function entersRepository(context: Context, target: string) {
  return isInside(targetKey(target), context.repository)
}

// A target two or more levels down needs its top folder in HOME, so a line
// for an account that is absent on this host creates nothing.
function lacksTopFolder(context: Context, target: string) {
  if (!isInside(target, context.home)) {
    return false
  }

  const relative = target.slice(context.home.length + 1)
  const [topFolder = ''] = relative.split('/')

  return (
    relative.includes('/') && !isDirectory(joinPath(context.home, topFolder))
  )
}

function conflict(reason: string): Classification {
  return { kind: 'conflict', reason }
}

function classifyExisting(
  situation: Situation,
  target: string
): Classification {
  if (!isLink(target)) {
    return conflict('a real file')
  }

  if (isOurs(situation, target)) {
    return { kind: 'replace' }
  }

  return conflict(`a link to ${readLink(target) ?? ''}`)
}

function classify(
  situation: Situation,
  target: string,
  source: string
): Classification {
  const { context } = situation

  if (!isLink(target) && isSameFile(target, source)) {
    return { kind: 'ok' }
  }

  if (leavesHome(context, target)) {
    return conflict('a linked folder leads outside HOME')
  }

  if (entersRepository(context, target)) {
    return conflict('a linked folder leads into the repository')
  }

  if (pointsAt(target, source)) {
    return { kind: 'ok' }
  }

  if (lacksTopFolder(context, target)) {
    return conflict('its top folder is missing')
  }

  if (hasFileInParentPath(target)) {
    return conflict('a file in its parent path')
  }

  if (!existsOrIsLink(target)) {
    return { kind: 'link' }
  }

  return classifyExisting(situation, target)
}

export function isStale(situation: Situation, target: string) {
  const { context, plan } = situation

  if (plan.sourceByKey.has(targetKey(target)) || !isLink(target)) {
    return false
  }

  if (leavesHome(context, target) || entersRepository(context, target)) {
    return false
  }

  return pointsAtRecordedSource(situation, target)
}

function hasPlannedTargetInside(situation: Situation, folder: string) {
  return [...situation.plan.plannedSource.keys()].some((target) =>
    isInside(target, folder)
  )
}

export function planActions(situation: Situation) {
  const actions: Action[] = []
  const problems: string[] = []

  for (const [target, source] of situation.plan.plannedSource) {
    const classification = classify(situation, target, source)

    if (classification.kind === 'conflict') {
      problems.push(`conflict ${target}: ${classification.reason}`)
    } else if (classification.kind !== 'ok') {
      actions.push({ kind: classification.kind, target })
    }
  }

  for (const target of situation.recorded.keys()) {
    if (!isStale(situation, target)) {
      continue
    }

    if (hasPlannedTargetInside(situation, target)) {
      problems.push(`conflict ${target}: another target is inside it`)
    } else {
      actions.push({ kind: 'prune', target })
    }
  }

  return { actions, problems }
}

export function recordedLinks(situation: Situation) {
  const rows: string[] = []

  for (const [target, source] of situation.plan.plannedSource) {
    if (pointsAt(target, source)) {
      rows.push(`${target}\t${source}`)
    } else if (pointsAtRecordedSource(situation, target)) {
      rows.push(`${target}\t${situation.recorded.get(target) ?? ''}`)
    }
  }

  for (const [target, source] of situation.recorded) {
    if (!situation.plan.plannedSource.has(target) && pointsAt(target, source)) {
      rows.push(`${target}\t${source}`)
    }
  }

  return rows
}
