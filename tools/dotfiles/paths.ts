import { lstatSync, readlinkSync, statSync } from 'node:fs'
import { basename, dirname } from 'node:path'

import { DotfilesError } from './errors.ts'

const maximumLinksFollowed = 40

function statOrUndefined(path: string) {
  try {
    return statSync(path)
  } catch {
    return undefined
  }
}

function lstatOrUndefined(path: string) {
  try {
    return lstatSync(path)
  } catch {
    return undefined
  }
}

export function readLink(path: string) {
  try {
    return readlinkSync(path)
  } catch {
    return undefined
  }
}

export function isLink(path: string) {
  return lstatOrUndefined(path)?.isSymbolicLink() === true
}

export function exists(path: string) {
  return statOrUndefined(path) !== undefined
}

export function existsOrIsLink(path: string) {
  return lstatOrUndefined(path) !== undefined
}

export function isDirectory(path: string) {
  return statOrUndefined(path)?.isDirectory() === true
}

export function isFile(path: string) {
  return statOrUndefined(path)?.isFile() === true
}

export function isSameFile(first: string, second: string) {
  const firstStats = statOrUndefined(first)
  const secondStats = statOrUndefined(second)

  if (firstStats === undefined || secondStats === undefined) {
    return false
  }

  return (
    firstStats.dev === secondStats.dev && firstStats.ino === secondStats.ino
  )
}

export function joinPath(folder: string, name: string) {
  return folder === '/' ? `/${name}` : `${folder}/${name}`
}

function splitPath(path: string) {
  return path.split('/').filter((part) => part !== '' && part !== '.')
}

function walkPath(path: string) {
  const pending = splitPath(path)
  const links: string[] = []
  let current = '/'

  while (pending.length > 0) {
    const part = pending.shift() ?? ''

    if (part === '..') {
      current = dirname(current)
      continue
    }

    const next = joinPath(current, part)
    const destination = readLink(next)

    if (destination === undefined) {
      current = next
      continue
    }

    links.push(next)
    if (links.length > maximumLinksFollowed) {
      throw new DotfilesError(`too many links in ${path}`)
    }

    pending.unshift(...splitPath(destination))
    if (destination.startsWith('/')) {
      current = '/'
    }
  }

  return { resolved: current, links }
}

// Resolves every link along an absolute path, like realpath -m: components
// that do not exist are kept as written.
export function resolvePath(path: string) {
  return walkPath(path).resolved
}

// Lists the links that resolving a path follows, each by its own real path.
export function linksAlong(path: string) {
  return walkPath(path).links
}

// Names a target by its real parent, so two spellings of one path match.
export function targetKey(target: string) {
  return joinPath(resolvePath(dirname(target)), basename(target))
}

export function pointsAt(target: string, source: string) {
  return isLink(target) && readLink(target) === source
}

export function nameProblem(name: string) {
  if (name.includes('\t') || name.includes('\n')) {
    return 'a tab or newline in a name'
  }

  if (name.includes('\uFFFD')) {
    return 'a name that is not UTF-8'
  }

  return undefined
}

export function isInside(path: string, folder: string) {
  return path.startsWith(`${folder}/`)
}

export function expandHome(home: string, target: string) {
  return home + target.slice(1)
}

export function relativeToHome(home: string, path: string) {
  return path === home ? '' : path.slice(home.length + 1)
}
