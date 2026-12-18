import { readFileSync } from 'node:fs'

import { DotfilesError } from './errors.ts'

export type ManifestLine = { source: string; target: string }

function normalizePath(path: string) {
  let normalized = path.replaceAll(/\/{2,}/g, '/')

  while (normalized.startsWith('./')) {
    normalized = normalized.slice(2)
  }

  while (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1)
  }

  return normalized
}

function hasDotSegment(path: string) {
  return path.split('/').some((part) => part === '.' || part === '..')
}

function isValidTarget(target: string) {
  return target === '-' || target === '~' || target.startsWith('~/')
}

function matchesHost(hosts: string, host: string) {
  return hosts === '*' || hosts.split(',').includes(host)
}

function readText(path: string) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    throw new DotfilesError(`cannot read the manifest: ${String(error)}`)
  }
}

// Reads the manifest lines for one host. A malformed line on any host is a
// problem, so a typo never reads as an empty plan.
export function readManifest(path: string, host: string) {
  const lines: ManifestLine[] = []
  const problems: string[] = []
  const rows = readText(path).split('\n')

  for (const [index, row] of rows.entries()) {
    const number = index + 1
    const fields = row.trim().split(/[ \t]+/)
    const [hosts = '', rawSource = '', rawTarget = ''] = fields

    if (hosts === '' || hosts.startsWith('#')) {
      continue
    }

    if (fields.length !== 3) {
      problems.push(`manifest line ${number}: want <hosts> <source> <target>`)
      continue
    }

    const source = normalizePath(rawSource)
    const target = normalizePath(rawTarget)

    if (hasDotSegment(source) || hasDotSegment(target)) {
      problems.push(
        `manifest line ${number}: . and .. are not allowed in paths`
      )
      continue
    }

    if (!isValidTarget(target)) {
      problems.push(
        `manifest line ${number}: a target is -, ~ or starts with ~/`
      )
      continue
    }

    if (matchesHost(hosts, host)) {
      lines.push({ source, target })
    }
  }

  return { lines, problems }
}
