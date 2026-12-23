import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, mock, test } from 'node:test'

import { applyActions } from './apply.ts'
import type { Action, Link, Situation } from './context.ts'
import { targetKey } from './paths.ts'

let root = ''

function createSituation(planned: Link[]): Situation {
  const repository = join(root, 'home/repo')
  const home = join(root, 'home')
  const state = join(home, '.local/state/dotfiles/links')

  return {
    context: {
      repository,
      home,
      realHome: home,
      state,
      stateKey: targetKey(state),
    },
    plan: {
      problems: [],
      links: new Map(planned.map((link) => [targetKey(link.target), link])),
    },
    recorded: new Map(),
  }
}

function leftovers() {
  return readdirSync(join(root, 'home')).filter((name) =>
    name.startsWith('.dotfiles-')
  )
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'dotfiles-apply-')))
  mkdirSync(join(root, 'home/repo'), { recursive: true })
  writeFileSync(join(root, 'home/repo/a'), 'a\n')
})

afterEach(() => {
  mock.restoreAll()
  syncBuiltinESMExports()
  rmSync(root, { recursive: true, force: true })
})

// Runs a step after each real call of an fs function that apply.ts imports.
function after<Name extends 'mkdirSync' | 'renameSync'>(
  name: Name,
  step: (...values: Parameters<(typeof fs)[Name]>) => void
) {
  const original = fs[name] as (...values: unknown[]) => unknown

  mock.method(fs, name, (...values: Parameters<(typeof fs)[Name]>) => {
    const result = original(...values)
    step(...values)
    return result
  })
  syncBuiltinESMExports()
}

test('a link keeps a real file that appeared after the plan', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'link' }]
  writeFileSync(link.target, 'mine\n')

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readFileSync(link.target, 'utf8'), 'mine\n')
})

test('a replace keeps a real file that appeared after the plan', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'replace' }]
  writeFileSync(link.target, 'mine\n')

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readFileSync(link.target, 'utf8'), 'mine\n')
  assert.deepEqual(leftovers(), [])
})

test('an adopt puts the file back when the repository file changed after the plan', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'adopt' }]
  execFileSync('git', ['-C', join(root, 'home/repo'), 'init', '-q'])
  writeFileSync(link.target, 'mine\n')

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readFileSync(link.target, 'utf8'), 'mine\n')
  assert.equal(readFileSync(link.source, 'utf8'), 'a\n')
  assert.deepEqual(leftovers(), [])
})

test('an adopt keeps a file that has the name of its pending copy', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  const pending = `${link.source}.${process.pid}`
  writeFileSync(link.target, 'a\n')
  writeFileSync(pending, 'precious\n')

  const failures = applyActions(createSituation([link]), [
    { ...link, kind: 'adopt' },
  ])

  assert.equal(failures, 1)
  assert.equal(readFileSync(pending, 'utf8'), 'precious\n')
  assert.equal(readFileSync(link.target, 'utf8'), 'a\n')
})

test('an adopt puts back a file from a parent that became a link out of HOME', () => {
  const outside = join(root, 'outside')
  const link = {
    target: join(root, 'home/p/a'),
    source: join(root, 'home/repo/a'),
  }
  mkdirSync(outside)
  mkdirSync(join(root, 'home/p'))
  writeFileSync(join(outside, 'a'), 'a\n')
  const original = fs.mkdtempSync
  mock.method(fs, 'mkdtempSync', (prefix: string) => {
    rmSync(join(root, 'home/p'), { recursive: true })
    symlinkSync(outside, join(root, 'home/p'))
    return original(prefix)
  })
  syncBuiltinESMExports()

  const failures = applyActions(createSituation([link]), [
    { ...link, kind: 'adopt' },
  ])

  assert.equal(failures, 1)
  assert.ok(fs.lstatSync(join(outside, 'a')).isFile())
  assert.deepEqual(readdirSync(outside), ['a'])
})

test('an adopt puts the file back when it is written during the copy', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  writeFileSync(link.target, 'a\n')
  const descriptor = fs.openSync(link.target, 'a')
  after('renameSync', (_, destination) => {
    if (destination === link.source) {
      writeFileSync(descriptor, 'late\n')
    }
  })

  const failures = applyActions(createSituation([link]), [
    { ...link, kind: 'adopt' },
  ])
  fs.closeSync(descriptor)

  assert.equal(failures, 1)
  assert.equal(readFileSync(link.target, 'utf8'), 'a\nlate\n')
})

test('a prune keeps a real file that appeared after the plan', () => {
  const link = {
    target: join(root, 'home/old'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([])
  situation.recorded.set(targetKey(link.target), link)
  const actions: Action[] = [{ ...link, kind: 'prune' }]
  writeFileSync(link.target, 'mine\n')

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readFileSync(link.target, 'utf8'), 'mine\n')
})

test('a replace puts back a real folder that appeared after the plan', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'replace' }]
  mkdirSync(link.target)
  writeFileSync(join(link.target, 'inside'), 'mine\n')

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readFileSync(join(link.target, 'inside'), 'utf8'), 'mine\n')
  assert.deepEqual(leftovers(), [])
})

test('a replace swaps a link into the repository and leaves nothing aside', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'replace' }]
  writeFileSync(join(root, 'home/repo/old'), 'old\n')
  symlinkSync(join(root, 'home/repo/old'), link.target)

  const failures = applyActions(situation, actions)

  assert.equal(failures, 0)
  assert.equal(readFileSync(link.target, 'utf8'), 'a\n')
  assert.deepEqual(leftovers(), [])
})

test('a link refuses a parent that became a link out of HOME', () => {
  const outside = join(root, 'outside')
  const link = {
    target: join(root, 'home/p/a'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'link' }]
  mkdirSync(outside)
  symlinkSync(outside, join(root, 'home/p'))

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.throws(() => statSync(join(outside, 'a')))
})

test('a replace puts back a link whose destination loops', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  const loop = join(root, 'home/loop')
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'replace' }]
  symlinkSync(loop, loop)
  symlinkSync(loop, link.target)

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readlinkSync(link.target), loop)
  assert.deepEqual(leftovers(), [])
})

test('a link removes a link that a parent swapped after the check led out of HOME', () => {
  const outside = join(root, 'outside')
  const parent = join(root, 'home/p')
  const link = {
    target: join(parent, 'a'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'link' }]
  mkdirSync(outside)
  after('mkdirSync', () => {
    rmSync(parent, { recursive: true, force: true })
    symlinkSync(outside, parent)
  })

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.deepEqual(readdirSync(outside), [])
})

test('a replace keeps a folder moved aside when a folder appeared at the target', () => {
  const link = {
    target: join(root, 'home/a'),
    source: join(root, 'home/repo/a'),
  }
  const situation = createSituation([link])
  const actions: Action[] = [{ ...link, kind: 'replace' }]
  mkdirSync(link.target)
  writeFileSync(join(link.target, 'inside'), 'mine\n')
  after('renameSync', (from) => {
    if (from === link.target) {
      mkdirSync(link.target)
    }
  })

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.deepEqual(readdirSync(link.target), [])
  const [aside = ''] = leftovers()
  assert.equal(
    readFileSync(join(root, 'home', aside, 'a/inside'), 'utf8'),
    'mine\n'
  )
})
