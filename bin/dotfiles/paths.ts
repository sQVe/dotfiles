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

// Resolves every link along an absolute path, like realpath -m: components
// that do not exist are kept as written.
export function resolvePath(path: string) {
  const pending = splitPath(path)
  let current = '/'
  let linksFollowed = 0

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

    linksFollowed += 1
    if (linksFollowed > maximumLinksFollowed) {
      throw new DotfilesError(`too many links in ${path}`)
    }

    pending.unshift(...splitPath(destination))
    if (destination.startsWith('/')) {
      current = '/'
    }
  }

  return current
}

// Names a target by its real parent, so two spellings of one path match.
export function targetKey(target: string) {
  return joinPath(resolvePath(dirname(target)), basename(target))
}

export function hasUnsupportedCharacter(text: string) {
  return text.includes('\t') || text.includes('\n')
}

export function isInside(path: string, folder: string) {
  return path.startsWith(`${folder}/`)
}
