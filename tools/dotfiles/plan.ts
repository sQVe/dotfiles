import { readdirSync } from 'node:fs'
import { basename, dirname } from 'node:path'

import type { Context, Link, Plan } from './context.ts'
import { DotfilesError, describe, isMissingPathError } from './errors.ts'
import type { ManifestLine } from './manifest.ts'
import {
  existsOrIsLink,
  expandHome,
  isDirectory,
  isInside,
  isLink,
  joinPath,
  nameProblem,
  relativeToHome,
  targetKey,
} from './paths.ts'

type PlannedLine = ManifestLine & { isDirectory: boolean }

function isDirectorySource(context: Context, source: string) {
  const path = joinPath(context.repository, source)

  return isDirectory(path) && !isLink(path)
}

function touchesStateFile(context: Context, key: string) {
  return (
    key === context.stateKey ||
    isInside(context.stateKey, key) ||
    isInside(key, context.stateKey)
  )
}

function addTarget(context: Context, plan: Plan, link: Link) {
  const problem = nameProblem(link.target)

  if (problem !== undefined) {
    plan.problems.push(`conflict ${link.target}: ${problem}`)
    return
  }

  const key = targetKey(link.target)
  const planned = plan.links.get(key)

  if (planned !== undefined) {
    if (planned.source !== link.source) {
      plan.problems.push(
        `conflict ${link.target}: two sources, ${planned.source} and ${link.source}`
      )
    }
    return
  }

  if (touchesStateFile(context, key)) {
    plan.problems.push(`conflict ${link.target}: the state file`)
    return
  }

  plan.links.set(key, link)
}

// A folder that exists but cannot be read stops the run, so its links are
// not pruned as if it were empty.
function listNames(folder: string) {
  try {
    return readdirSync(folder).sort()
  } catch (error) {
    if (isMissingPathError(error)) {
      return []
    }

    throw new DotfilesError(`cannot read ${folder}: ${describe(error)}`)
  }
}

// Matches one path segment where "*" stands for any run of characters. Like
// the shell, "*" skips hidden names unless the segment starts with a dot.
function segmentMatcher(segment: string) {
  const escaped = segment
    .split('*')
    .map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  const pattern = new RegExp(`^${escaped}$`, 's')
  const allowsHidden = segment.startsWith('.')

  return (name: string) => {
    if (name.startsWith('.') && !allowsHidden) {
      return false
    }

    return pattern.test(name)
  }
}

function expandFolders(home: string, relativeParent: string) {
  let folders = [home]

  for (const segment of relativeParent.split('/')) {
    if (!segment.includes('*')) {
      folders = folders.map((folder) => joinPath(folder, segment))
      continue
    }

    const matches = segmentMatcher(segment)
    folders = folders.flatMap((folder) =>
      listNames(folder)
        .filter(matches)
        .map((name) => joinPath(folder, name))
    )
  }

  return folders.filter(isDirectory)
}

function expandTargets(context: Context, target: string) {
  const relativeParent = relativeToHome(context.home, dirname(target))

  if (!relativeParent.includes('*')) {
    return [target]
  }

  const name = basename(target)
  const folders = expandFolders(context.home, relativeParent)

  return folders.map((folder) => joinPath(folder, name))
}

function planDirectory(
  context: Context,
  plan: Plan,
  trackedFiles: string[],
  claimed: Set<string>,
  line: PlannedLine
) {
  const targetFolder = expandHome(context.home, line.target)

  if (relativeToHome(context.home, targetFolder).includes('*')) {
    plan.problems.push(
      `conflict ${targetFolder}: a directory source cannot use a glob target`
    )
    return
  }

  const prefix = `${line.source}/`

  for (const file of trackedFiles) {
    if (!file.startsWith(prefix) || claimed.has(file)) {
      continue
    }

    const source = joinPath(context.repository, file)
    const target = joinPath(targetFolder, file.slice(prefix.length))
    const problem = nameProblem(file)

    if (problem !== undefined) {
      plan.problems.push(`conflict ${target}: ${problem}`)
      continue
    }

    if (!existsOrIsLink(source)) {
      plan.problems.push(`missing ${target}: no source ${source}`)
      continue
    }

    addTarget(context, plan, { target, source })
  }
}

function planFile(context: Context, plan: Plan, line: PlannedLine) {
  const targetPath = expandHome(context.home, line.target)
  const source = joinPath(context.repository, line.source)

  if (line.target === '~') {
    plan.problems.push(`conflict ${targetPath}: a file line cannot target HOME`)
    return
  }

  if (!existsOrIsLink(source)) {
    plan.problems.push(`missing ${targetPath}: no source ${source}`)
    return
  }

  for (const target of expandTargets(context, targetPath)) {
    addTarget(context, plan, { target, source })
  }
}

function addNestedParents(paths: Set<string>, nested: Set<string>) {
  for (const path of paths) {
    let parent = path.slice(0, path.lastIndexOf('/'))

    while (parent !== '') {
      if (paths.has(parent)) {
        nested.add(parent)
      }
      parent = parent.slice(0, parent.lastIndexOf('/'))
    }
  }
}

// Finds a planned target inside another, by its real path or as written.
function findNestedTargets(plan: Plan) {
  const nested = new Set<string>()
  const targets = [...plan.links.values()].map((link) => link.target)

  addNestedParents(new Set(plan.links.keys()), nested)
  addNestedParents(new Set(targets), nested)

  for (const parent of nested) {
    plan.problems.push(`conflict ${parent}: another target is inside it`)
  }
}

export function buildPlan(
  context: Context,
  trackedFiles: string[],
  lines: ManifestLine[]
) {
  const plan: Plan = { problems: [], links: new Map() }
  const plannedLines = lines.map((line) => ({
    ...line,
    isDirectory: isDirectorySource(context, line.source),
  }))
  const fileSources = plannedLines
    .filter((line) => !line.isDirectory)
    .map((line) => line.source)
  const claimed = new Set(fileSources)

  for (const line of plannedLines) {
    if (line.target === '-') {
      continue
    }

    if (line.isDirectory) {
      planDirectory(context, plan, trackedFiles, claimed, line)
    } else {
      planFile(context, plan, line)
    }
  }

  findNestedTargets(plan)

  return plan
}
