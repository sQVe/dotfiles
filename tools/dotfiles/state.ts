import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'

import type { Link, Situation } from './context.ts'
import { DotfilesError } from './errors.ts'
import { existsOrIsLink, isFile, pointsAt, targetKey } from './paths.ts'

// The state file holds one "<target>\t<source>" row per recorded link.
function parseState(text: string) {
  const links: Link[] = []

  for (const row of text.split('\n')) {
    const tab = row.indexOf('\t')

    if (tab > 0) {
      links.push({ target: row.slice(0, tab), source: row.slice(tab + 1) })
    }
  }

  return links
}

function readText(state: string) {
  try {
    return readFileSync(state, 'utf8')
  } catch (error) {
    throw new DotfilesError(
      `cannot read the state file ${state}: ${String(error)}`
    )
  }
}

export function readState(state: string) {
  const recorded = new Map<string, Link>()

  if (!existsOrIsLink(state)) {
    return recorded
  }

  if (!isFile(state)) {
    throw new DotfilesError(`the state path is not a file: ${state}`)
  }

  for (const link of parseState(readText(state))) {
    recorded.set(targetKey(link.target), link)
  }

  return recorded
}

// Lists every recorded and planned link. Writing it before any change keeps
// a link this run makes on record if the final state write fails.
export function linksBeforeApply(situation: Situation) {
  return new Map([...situation.recorded, ...situation.plan.links]).values()
}

// Lists the planned and recorded links that point at their source after the
// run.
export function linksToRecord(situation: Situation) {
  const { plan, recorded } = situation
  const links: Link[] = []

  for (const [key, link] of plan.links) {
    const recordedLink = recorded.get(key)

    if (pointsAt(link.target, link.source)) {
      links.push(link)
    } else if (
      recordedLink !== undefined &&
      pointsAt(link.target, recordedLink.source)
    ) {
      links.push({ target: link.target, source: recordedLink.source })
    }
  }

  for (const [key, link] of recorded) {
    if (!plan.links.has(key) && pointsAt(link.target, link.source)) {
      links.push(link)
    }
  }

  return links
}

function cannotWrite(state: string, error: unknown) {
  return new DotfilesError(
    `cannot write the state file ${state}: ${String(error)}`
  )
}

function createPendingFile(state: string) {
  const pending = `${state}.${process.pid}`

  try {
    mkdirSync(dirname(state), { recursive: true })

    return { pending, descriptor: openSync(pending, 'wx', 0o600) }
  } catch (error) {
    throw cannotWrite(state, error)
  }
}

function writeAndClose(descriptor: number, text: string) {
  try {
    writeFileSync(descriptor, text)
  } finally {
    closeSync(descriptor)
  }
}

export function writeState(state: string, links: Iterable<Link>) {
  const rows = [...links].map(({ target, source }) => `${target}\t${source}\n`)
  const { pending, descriptor } = createPendingFile(state)

  try {
    writeAndClose(descriptor, rows.join(''))
    renameSync(pending, state)
  } catch (error) {
    rmSync(pending, { force: true })
    throw cannotWrite(state, error)
  }
}
