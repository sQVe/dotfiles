import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'

export const toolFolder = import.meta.dirname
export const shippedRepository = realpathSync(join(toolFolder, '../..'))

// A throwaway repository holding a copy of the tool, and a HOME beside it.
// Tests may point home elsewhere before a run.
export type Fixture = {
  root: string
  repository: string
  home: string
  shims: string
}

export type Run = { status: number; output: string }

type RunOptions = {
  environment?: Record<string, string>
  workingFolder?: string
}

function createRoot(context: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dotfiles-test-')))

  context.after(() => {
    chmodSync(root, 0o755)
    makeRemovable(root)
    rmSync(root, { recursive: true, force: true })
  })

  return root
}

// Gives back the permissions a test took away, so the folder can be removed.
function makeRemovable(folder: string) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const path = join(folder, entry.name)
      chmodSync(path, 0o755)
      makeRemovable(path)
    }
  }
}

export function writeFile(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

export function git(fixture: Fixture, ...values: string[]) {
  execFileSync('git', ['-C', fixture.repository, ...values], {
    stdio: 'ignore',
  })
}

function copyTool(repository: string) {
  const folder = join(repository, 'tools/dotfiles')
  const modules = readdirSync(toolFolder).filter(
    (name) => name.endsWith('.ts') && !name.endsWith('.test.ts')
  )

  mkdirSync(folder, { recursive: true })
  for (const name of modules) {
    copyFileSync(join(toolFolder, name), join(folder, name))
  }
  chmodSync(join(folder, 'dotfiles.ts'), 0o755)
}

// Builds a repository with the given tracked files, each holding its own
// name, and a HOME with .config.
export function setup(context: TestContext, files: string[] = []): Fixture {
  const root = createRoot(context)
  const fixture = {
    root,
    repository: join(root, 'repo'),
    home: join(root, 'home'),
    shims: join(root, 'shims'),
  }

  mkdirSync(join(fixture.home, '.config'), { recursive: true })
  copyTool(fixture.repository)
  git(fixture, 'init', '-q')

  for (const file of files) {
    writeFile(join(fixture.repository, file), `${file}\n`)
  }

  git(fixture, 'add', '-A')

  return fixture
}

// Places the repository inside HOME, as on a real host.
export function setupInsideHome(context: TestContext, files: string[] = []) {
  const fixture = setup(context, files)
  fixture.home = fixture.root

  return fixture
}

export function writeManifest(fixture: Fixture, text: string) {
  writeFileSync(join(fixture.repository, 'links.conf'), text)
  git(fixture, 'add', 'links.conf')
}

export function runTool(
  script: string,
  home: string,
  values: string[],
  options: RunOptions = {}
): Run {
  const result = spawnSync(script, values, {
    cwd: options.workingFolder ?? home,
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: home,
      XDG_STATE_HOME: join(home, '.local/state'),
      ...options.environment,
    },
  })

  return {
    status: result.status ?? 1,
    output: `${result.stdout}${result.stderr}`.trimEnd(),
  }
}

export function runDotfiles(
  fixture: Fixture,
  values: string[],
  options: RunOptions = {}
) {
  const script = join(fixture.repository, 'tools/dotfiles/dotfiles.ts')
  const path = `${fixture.shims}:${process.env['PATH'] ?? ''}`

  mkdirSync(fixture.root, { recursive: true })

  return runTool(script, fixture.home, [...values, '--host', 'shredder'], {
    ...options,
    environment: { PATH: path, ...options.environment },
  })
}

function findCommand(name: string) {
  for (const folder of (process.env['PATH'] ?? '').split(':')) {
    const path = join(folder, name)

    try {
      accessSync(path, constants.X_OK)
      return path
    } catch {
      continue
    }
  }

  throw new Error(`no ${name} on PATH`)
}

// Puts a command first on PATH that runs the given Node code, with fs in
// scope, and then the real command.
export function shim(fixture: Fixture, name: string, code: string) {
  const real = findCommand(name)
  const path = join(fixture.shims, name)

  writeFile(
    path,
    `#!/usr/bin/env node
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
${code}
const result = spawnSync(${JSON.stringify(real)}, process.argv.slice(2), { stdio: 'inherit' })
process.exit(result.status ?? 1)
`
  )
  chmodSync(path, 0o755)
}

export function isLink(path: string) {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}

export function isRealFile(path: string) {
  return !isLink(path) && existsSync(path) && lstatSync(path).isFile()
}

export function isRealDirectory(path: string) {
  return !isLink(path) && existsSync(path) && lstatSync(path).isDirectory()
}

export function existsOrIsLink(path: string) {
  return existsSync(path) || isLink(path)
}

export function expectLink(target: string, source: string) {
  assert.ok(isLink(target), `${target} is not a link`)
  assert.equal(readlinkSync(target), source, `${target} points elsewhere`)
}

export function expectStatus(run: Run, status: number) {
  assert.equal(run.status, status, `exit ${run.status}: ${run.output}`)
}

export function expectOutput(run: Run, text: string) {
  assert.ok(run.output.includes(text), `no "${text}" in: ${run.output}`)
}
