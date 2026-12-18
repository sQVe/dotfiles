import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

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
  rmSync(root, { recursive: true, force: true })
})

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
