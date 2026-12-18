import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import { applyActions } from './apply.ts'
import type { Action, Situation } from './context.ts'
import { targetKey } from './paths.ts'

let root = ''

function createSituation(plannedSource: Map<string, string>): Situation {
  const repository = join(root, 'home/repo')
  const home = join(root, 'home')
  const state = join(home, '.local/state/dotfiles/links')

  return {
    context: {
      repository,
      home,
      realHome: home,
      host: 'shredder',
      state,
      stateKey: targetKey(state),
      trackedFiles: [],
    },
    plan: {
      problems: [],
      sourceByKey: new Map(
        [...plannedSource].map(([target, source]) => [
          targetKey(target),
          source,
        ])
      ),
      plannedSource,
    },
    recorded: new Map(),
  }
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
  const target = join(root, 'home/a')
  const situation = createSituation(
    new Map([[target, join(root, 'home/repo/a')]])
  )
  const actions: Action[] = [{ kind: 'link', target }]
  writeFileSync(target, 'mine\n')

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readFileSync(target, 'utf8'), 'mine\n')
})

test('a replace keeps a real file that appeared after the plan', () => {
  const target = join(root, 'home/a')
  const situation = createSituation(
    new Map([[target, join(root, 'home/repo/a')]])
  )
  const actions: Action[] = [{ kind: 'replace', target }]
  writeFileSync(target, 'mine\n')

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readFileSync(target, 'utf8'), 'mine\n')
})

test('a prune keeps a real file that appeared after the plan', () => {
  const target = join(root, 'home/old')
  const situation = createSituation(new Map())
  situation.recorded.set(target, join(root, 'home/repo/a'))
  const actions: Action[] = [{ kind: 'prune', target }]
  writeFileSync(target, 'mine\n')

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.equal(readFileSync(target, 'utf8'), 'mine\n')
})

test('a link refuses a parent that became a link out of HOME', () => {
  const outside = join(root, 'outside')
  const target = join(root, 'home/p/a')
  const situation = createSituation(
    new Map([[target, join(root, 'home/repo/a')]])
  )
  const actions: Action[] = [{ kind: 'link', target }]
  mkdirSync(outside)
  symlinkSync(outside, join(root, 'home/p'))

  const failures = applyActions(situation, actions)

  assert.equal(failures, 1)
  assert.throws(() => readFileSync(join(outside, 'a')))
})
