import { dirname } from 'node:path'

import { adoptProblem, hasSameContent } from './adopt.ts'
import type { Action, Context, Link, Situation } from './context.ts'
import {
  existsOrIsLink,
  isDirectory,
  isInside,
  isLink,
  isSameFile,
  joinPath,
  linksAlong,
  pointsAt,
  readLink,
  relativeToHome,
  resolvePath,
  targetKey,
} from './paths.ts'

type Classification =
  | { kind: 'ok' }
  | { kind: 'link' }
  | { kind: 'adopt' }
  | { kind: 'replace' }
  | { kind: 'conflict'; reason: string }

function pointsIntoRepository(
  context: Context,
  target: string,
  destination: string
) {
  const absolute = destination.startsWith('/')
    ? destination
    : joinPath(dirname(target), destination)

  return isInside(resolvePath(absolute), context.repository)
}

// Tells whether a link at the target with this destination is one the tool
// may replace. The destination is passed in, so a link moved aside can be
// checked where it was.
export function isOurs(
  situation: Situation,
  target: string,
  destination: string | undefined
) {
  if (destination === undefined) {
    return false
  }

  const recorded = situation.recorded.get(targetKey(target))

  if (recorded?.source === destination) {
    return true
  }

  return pointsIntoRepository(situation.context, target, destination)
}

function hasFileInParentPath(target: string) {
  let folder = dirname(target)

  while (!existsOrIsLink(folder) && folder !== '/') {
    folder = dirname(folder)
  }

  return !isDirectory(folder)
}

export function escapeReason(context: Context, target: string) {
  const key = targetKey(target)

  if (!isInside(key, context.realHome)) {
    return 'a linked folder leads outside HOME'
  }

  if (isInside(key, context.repository)) {
    return 'a linked folder leads into the repository'
  }

  return undefined
}

// A target two or more levels down needs its top folder in HOME, so a line
// for an account that is absent on this host creates nothing.
function lacksTopFolder(context: Context, target: string) {
  if (!isInside(target, context.home)) {
    return false
  }

  const relative = relativeToHome(context.home, target)
  const [topFolder = ''] = relative.split('/')

  return (
    relative.includes('/') && !isDirectory(joinPath(context.home, topFolder))
  )
}

function conflict(reason: string): Classification {
  return { kind: 'conflict', reason }
}

function classifyExisting(situation: Situation, link: Link): Classification {
  const { target, source } = link
  const destination = readLink(target)

  if (destination === undefined) {
    const problem = adoptProblem(situation.context, target, source)

    return problem === undefined ? { kind: 'adopt' } : conflict(problem)
  }

  if (isOurs(situation, target, destination)) {
    return { kind: 'replace' }
  }

  return conflict(`a link to ${destination}`)
}

function classify(situation: Situation, link: Link): Classification {
  const { context } = situation
  const { target, source } = link

  if (!isLink(target) && isSameFile(target, source)) {
    return { kind: 'ok' }
  }

  const escape = escapeReason(context, target)

  if (escape !== undefined) {
    return conflict(escape)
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

  return classifyExisting(situation, link)
}

export function isStale(situation: Situation, key: string, link: Link) {
  const { context, plan } = situation

  if (plan.links.has(key) || !isLink(link.target)) {
    return false
  }

  if (escapeReason(context, link.target) !== undefined) {
    return false
  }

  return pointsAt(link.target, link.source)
}

// Reports each planned target and the state file whose path goes through a
// link that this run replaces or prunes.
function findPathsThroughChanges(situation: Situation, changing: Set<string>) {
  const { context, plan } = situation
  const problems: string[] = []

  for (const { target } of plan.links.values()) {
    const changed = linksAlong(dirname(target)).find((key) => changing.has(key))

    if (changed !== undefined) {
      problems.push(`conflict ${target}: its path goes through ${changed}`)
    }
  }

  const statePath = [...linksAlong(dirname(context.state)), context.stateKey]
  const changedStateLink = statePath.find((key) => changing.has(key))

  if (changedStateLink !== undefined) {
    problems.push(
      `conflict ${changedStateLink}: the state file ${context.state} goes through it`
    )
  }

  return problems
}

// Reports real files that would overwrite each other in one repository file.
function findCompetingFiles(actions: Action[]) {
  const adopted = new Map<string, string>()
  const problems: string[] = []

  for (const { kind, target, source } of actions) {
    if (kind !== 'adopt') {
      continue
    }

    const first = adopted.get(source)

    if (first === undefined) {
      adopted.set(source, target)
    } else if (!hasSameContent(first, target)) {
      problems.push(
        `conflict ${target}: a real file that differs from ${first}, and both link to ${source}`
      )
    }
  }

  return problems
}

export function planActions(situation: Situation) {
  const actions: Action[] = []
  const problems: string[] = []
  const changing = new Set<string>()

  for (const [key, link] of situation.plan.links) {
    const classification = classify(situation, link)

    if (classification.kind === 'conflict') {
      problems.push(`conflict ${link.target}: ${classification.reason}`)
      continue
    }

    if (classification.kind === 'replace') {
      changing.add(key)
    }

    if (classification.kind !== 'ok') {
      actions.push({ ...link, kind: classification.kind })
    }
  }

  for (const [key, link] of situation.recorded) {
    if (isStale(situation, key, link)) {
      changing.add(key)
      actions.push({ ...link, kind: 'prune' })
    }
  }

  problems.push(
    ...findCompetingFiles(actions),
    ...findPathsThroughChanges(situation, changing)
  )

  return { actions, problems }
}
