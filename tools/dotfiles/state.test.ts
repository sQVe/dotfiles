import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Situation } from './context.ts'
import { linksBeforeApply } from './state.ts'

function createSituation(): Situation {
  return {
    context: {
      repository: '/repo',
      home: '/home',
      realHome: '/home',
      state: '/home/.local/state/dotfiles/links',
      stateKey: '/home/.local/state/dotfiles/links',
    },
    plan: { problems: [], links: new Map() },
    recorded: new Map(),
  }
}

test('the state before apply holds each recorded and planned link', () => {
  const situation = createSituation()
  situation.recorded.set('/home/old', {
    target: '/home/old',
    source: '/repo/old',
  })
  situation.recorded.set('/home/a', { target: '/home/a', source: '/repo/was' })
  situation.plan.links.set('/home/a', { target: '/home/a', source: '/repo/a' })
  situation.plan.links.set('/home/new', {
    target: '/home/new',
    source: '/repo/new',
  })

  const links = [...linksBeforeApply(situation)]

  assert.deepEqual(links, [
    { target: '/home/old', source: '/repo/old' },
    { target: '/home/a', source: '/repo/a' },
    { target: '/home/new', source: '/repo/new' },
  ])
})
