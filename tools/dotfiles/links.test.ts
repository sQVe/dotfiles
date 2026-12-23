import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'

import {
  existsOrIsLink,
  expectLink,
  expectOutput,
  expectStatus,
  runTool,
  shippedRepository,
  toolFolder,
} from './testFixture.ts'

const script = join(toolFolder, 'dotfiles.ts')
const topFolders = [
  '.claude',
  '.codex',
  '.codex_work',
  '.config',
  '.gemini',
  '.gnupg',
  '.local',
  'dev',
]

function createHome(context: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dotfiles-links-')))
  context.after(() => rmSync(root, { recursive: true, force: true }))

  return join(root, 'home')
}

function shredderHome(context: TestContext) {
  const home = createHome(context)

  for (const folder of topFolders) {
    mkdirSync(join(home, folder), { recursive: true })
  }

  return home
}

function planShippedManifest(home: string, host: string) {
  return runTool(script, home, ['link', '--dry-run', '--host', host])
}

test('the shipped manifest plans no conflict on shredder', (context) => {
  const home = shredderHome(context)

  const run = planShippedManifest(home, 'shredder')

  expectStatus(run, 0)
  expectOutput(run, `link ${home}/.config/zsh/.zshrc`)
  for (const folder of topFolders) {
    assert.deepEqual(
      readdirSync(join(home, folder)),
      [],
      `wrote into ${folder}`
    )
  }
})

test('the shipped manifest links shredder once with the renamed targets', (context) => {
  const home = shredderHome(context)
  const expected = {
    '.config/zsh/.zshrc': 'config/zsh/zshrc',
    '.config/zsh/.zshenv': 'config/zsh/zshenv',
    '.config/zsh/.zimrc': 'config/zsh/zimrc',
    'dev/cargo/config.toml': 'config/cargo/config.toml',
    '.mailcap': 'mailcap',
  }

  expectStatus(runTool(script, home, ['link', '--host', 'shredder']), 0)
  const second = planShippedManifest(home, 'shredder')

  expectStatus(second, 0)
  assert.equal(second.output, '', 'the second plan is not empty')
  for (const [target, source] of Object.entries(expected)) {
    expectLink(join(home, target), join(shippedRepository, source))
  }
  for (const target of [
    '.config/zsh/zshrc',
    '.config/cargo',
    '.gnupg/gpg-agent.conf',
  ]) {
    assert.ok(!existsOrIsLink(join(home, target)), `linked ${target}`)
  }
})
