import { execFileSync } from 'node:child_process'
import {
  closeSync,
  fchmodSync,
  lstatSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'

import type { Context } from './context.ts'
import { DotfilesError, describe } from './errors.ts'
import { resolvePath } from './paths.ts'

function readGit(repository: string, values: string[]) {
  try {
    return execFileSync(
      'git',
      ['--literal-pathspecs', '-C', repository, ...values],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
    )
  } catch {
    throw new DotfilesError(`git ${values[0]} failed`)
  }
}

// Tells whether Git holds the current content of a repository file, so the
// content can be brought back after it is overwritten.
function isSavedInGit(repository: string, source: string) {
  const [, indexed] = readGit(repository, [
    'ls-files',
    '--stage',
    '--',
    source,
  ]).split(' ')
  const current = readGit(repository, ['hash-object', '--', source]).trim()

  return indexed === current
}

export function hasSameContent(first: string, second: string) {
  return readFileSync(first).equals(readFileSync(second))
}

function findProblem(context: Context, file: string, source: string) {
  const stats = lstatSync(file)

  if (stats.isDirectory()) {
    return 'a real folder'
  }

  if (!stats.isFile()) {
    return 'not a regular file'
  }

  if (resolvePath(source) !== source || !lstatSync(source).isFile()) {
    return `a real file, but ${source} is not one`
  }

  if (
    hasSameContent(file, source) ||
    isSavedInGit(context.repository, source)
  ) {
    return undefined
  }

  return `a real file, and ${source} has changes that are not staged or committed`
}

// Names the reason why the file cannot replace the repository file, if any.
export function adoptProblem(context: Context, file: string, source: string) {
  try {
    return findProblem(context, file, source)
  } catch (error) {
    return `a real file that cannot be compared: ${describe(error)}`
  }
}

// Gives the repository file the content of the file. The group and others get
// no access that the file denied them, and the repository file is never left
// half written.
export function copyIntoRepository(file: string, source: string) {
  const pending = `${source}.${process.pid}`
  const mode = statSync(source).mode & (statSync(file).mode | 0o700)
  const descriptor = openSync(pending, 'wx', 0o600)

  try {
    try {
      writeFileSync(descriptor, readFileSync(file))
      fchmodSync(descriptor, mode)
    } finally {
      closeSync(descriptor)
    }

    renameSync(pending, source)
  } catch (error) {
    rmSync(pending, { force: true })
    throw error
  }
}
