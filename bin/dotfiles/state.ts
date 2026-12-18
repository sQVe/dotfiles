import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'

import { DotfilesError } from './errors.ts'
import { existsOrIsLink, isFile } from './paths.ts'

function parseState(text: string) {
  const recorded = new Map<string, string>()

  for (const row of text.split('\n')) {
    const tab = row.indexOf('\t')

    if (tab > 0) {
      recorded.set(row.slice(0, tab), row.slice(tab + 1))
    }
  }

  return recorded
}

export function readState(state: string) {
  if (!existsOrIsLink(state)) {
    return new Map<string, string>()
  }

  if (!isFile(state)) {
    throw new DotfilesError(`the state path is not a file: ${state}`)
  }

  try {
    return parseState(readFileSync(state, 'utf8'))
  } catch (error) {
    throw new DotfilesError(
      `cannot read the state file ${state}: ${String(error)}`
    )
  }
}

// Creates the file that replaces the state file, before any link changes,
// so a state that cannot be written stops the run early.
export function createPendingState(state: string) {
  const pending = `${state}.${process.pid}`

  try {
    mkdirSync(dirname(state), { recursive: true })
    writeFileSync(pending, '', { flag: 'wx' })
  } catch (error) {
    throw new DotfilesError(
      `cannot write the state file ${state}: ${String(error)}`
    )
  }

  return pending
}

export function writeState(state: string, pending: string, rows: string[]) {
  const text = rows.map((row) => `${row}\n`).join('')

  try {
    writeFileSync(pending, text)
    renameSync(pending, state)
  } catch (error) {
    rmSync(pending, { force: true })
    throw new DotfilesError(
      `cannot write the state file ${state}: ${String(error)}`
    )
  }
}
