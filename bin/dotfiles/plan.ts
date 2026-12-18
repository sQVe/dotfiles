import { readdirSync } from 'node:fs'
import { basename, dirname } from 'node:path'

import type { Context, Plan } from './context.ts'
import type { ManifestLine } from './manifest.ts'
import {
  existsOrIsLink,
  hasUnsupportedCharacter,
  isDirectory,
  isInside,
  isLink,
  joinPath,
  targetKey,
} from './paths.ts'

function isDirectorySource(context: Context, source: string) {
  const path = joinPath(context.repository, source)

  return isDirectory(path) && !isLink(path)
}

function addTarget(
  context: Context,
  plan: Plan,
  source: string,
  target: string
) {
  if (hasUnsupportedCharacter(target)) {
    plan.problems.push(`conflict ${target}: a tab or newline in a name`)
    return
  }

  const key = targetKey(target)
  const plannedSource = plan.sourceByKey.get(key)

  if (plannedSource !== undefined) {
    if (plannedSource !== source) {
      plan.problems.push(
        `conflict ${target}: two sources, ${plannedSource} and ${source}`
      )
    }
    return
  }

  if (key === context.stateKey || isInside(context.stateKey, key)) {
    plan.problems.push(`conflict ${target}: the state file`)
    return
  }

  plan.sourceByKey.set(key, source)
  plan.plannedSource.set(target, source)
}

function listNames(folder: string) {
  try {
    return readdirSync(folder).sort()
  } catch {
    return []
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

  return (name: string) =>
    (allowsHidden || !name.startsWith('.')) && pattern.test(name)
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

function relativeToHome(context: Context, path: string) {
  return path === context.home ? '' : path.slice(context.home.length + 1)
}

function expandTargets(context: Context, target: string) {
  const relativeParent = relativeToHome(context, dirname(target))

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
  claimed: Set<string>,
  line: ManifestLine & { targetPath: string }
) {
  if (relativeToHome(context, line.targetPath).includes('*')) {
    plan.problems.push(
      `conflict ${line.targetPath}: a directory source cannot use a glob target`
    )
    return
  }

  const prefix = `${line.source}/`

  for (const file of context.trackedFiles) {
    if (!file.startsWith(prefix) || claimed.has(file)) {
      continue
    }

    const source = joinPath(context.repository, file)
    const target = joinPath(line.targetPath, file.slice(prefix.length))

    if (!existsOrIsLink(source)) {
      plan.problems.push(`missing ${target}: no source ${source}`)
      continue
    }

    addTarget(context, plan, source, target)
  }
}

function planLine(
  context: Context,
  plan: Plan,
  claimed: Set<string>,
  line: ManifestLine
) {
  if (line.target === '-') {
    return
  }

  const targetPath = context.home + line.target.slice(1)

  if (isDirectorySource(context, line.source)) {
    planDirectory(context, plan, claimed, { ...line, targetPath })
    return
  }

  const source = joinPath(context.repository, line.source)

  if (!existsOrIsLink(source)) {
    plan.problems.push(`missing ${targetPath}: no source ${source}`)
    return
  }

  for (const target of expandTargets(context, targetPath)) {
    addTarget(context, plan, source, target)
  }
}

function addNestedParents(
  keys: Iterable<string>,
  planned: Map<string, string>,
  nested: Set<string>
) {
  for (const key of keys) {
    let parent = key.slice(0, key.lastIndexOf('/'))

    while (parent !== '') {
      if (planned.has(parent)) {
        nested.add(parent)
      }
      parent = parent.slice(0, parent.lastIndexOf('/'))
    }
  }
}

// Finds a planned target inside another, by its real path or as written.
function findNestedTargets(plan: Plan) {
  const nested = new Set<string>()

  addNestedParents(plan.sourceByKey.keys(), plan.sourceByKey, nested)
  addNestedParents(plan.plannedSource.keys(), plan.plannedSource, nested)

  for (const parent of nested) {
    plan.problems.push(`conflict ${parent}: another target is inside it`)
  }
}

export function buildPlan(
  context: Context,
  lines: ManifestLine[],
  problems: string[]
) {
  const plan: Plan = {
    problems: [...problems],
    sourceByKey: new Map(),
    plannedSource: new Map(),
  }
  const fileLines = lines.filter(
    (line) => !isDirectorySource(context, line.source)
  )
  const claimed = new Set(fileLines.map((line) => line.source))

  for (const line of lines) {
    planLine(context, plan, claimed, line)
  }

  findNestedTargets(plan)

  return plan
}
