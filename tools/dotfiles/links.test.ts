import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { type TestContext, test } from 'node:test'

import {
  existsOrIsLink,
  expectLink,
  expectOutput,
  expectStatus,
  isLink,
  isRealFile,
  runTool,
  shippedRepository,
  toolFolder,
  writeFile,
} from './testFixture.ts'

const script = join(toolFolder, 'dotfiles.ts')

function createHome(context: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dotfiles-links-')))
  context.after(() => rmSync(root, { recursive: true, force: true }))

  return join(root, 'home')
}

function shredderHome(context: TestContext) {
  const home = createHome(context)

  for (const folder of ['.config', '.gnupg', '.local', 'dev']) {
    mkdirSync(join(home, folder), { recursive: true })
  }

  return home
}

function planShippedManifest(home: string, host: string) {
  return runTool(script, home, ['link', '--dry-run', '--host', host])
}

function listShippedFiles() {
  return execFileSync('git', ['-C', shippedRepository, 'ls-files', '-z'], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => file !== '')
}

function linkInto(home: string, target: string, source: string) {
  mkdirSync(dirname(join(home, target)), { recursive: true })
  symlinkSync(source, join(home, target))
}

// Builds HOME as rcm left it on shredder: a link per tracked file, folder
// links for hex and the noctalia palettes, and the .share links.
function linkLikeRcm(home: string) {
  const folderLinks = ['config/hex', 'config/noctalia/palettes']
  const insideFolderLink = (file: string) =>
    folderLinks.some((folder) => file.startsWith(`${folder}/`))
  const rcmManaged = (file: string) =>
    /^(config|gnupg|local)\//.test(file) || file === 'mailcap'

  for (const folder of folderLinks) {
    linkInto(home, `.${folder}`, join(shippedRepository, folder))
  }

  for (const file of listShippedFiles()) {
    if (rcmManaged(file) && !insideFolderLink(file)) {
      linkInto(home, `.${file}`, join(shippedRepository, file))
    }
  }

  for (const file of [
    'nvm/default-packages',
    'gtksourceview-2.0/styles/sqve.xml',
  ]) {
    linkInto(
      home,
      `.share/${file}`,
      join(shippedRepository, 'local/share', file)
    )
  }
}

test('the shipped manifest plans no conflict on shredder', (context) => {
  const home = shredderHome(context)

  const run = planShippedManifest(home, 'shredder')

  expectStatus(run, 0)
  expectOutput(run, `link ${home}/.config/zsh/.zshrc`)
  for (const folder of ['.config', '.gnupg', '.local', 'dev']) {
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

test('the shipped manifest keeps the rcm links on shredder', (context) => {
  const home = shredderHome(context)
  linkLikeRcm(home)
  const expected = [
    '.config/zsh/.zimrc',
    '.config/zsh/.zshenv',
    '.config/zsh/.zshrc',
    'dev/cargo/config.toml',
  ].map((target) => `link ${home}/${target}`)

  const run = planShippedManifest(home, 'shredder')

  expectStatus(run, 0)
  assert.deepEqual(run.output.split('\n').sort(), expected)
  expectLink(
    join(home, '.config/noctalia/palettes'),
    join(shippedRepository, 'config/noctalia/palettes')
  )
})

test('the shipped manifest refuses bullerbyn before the cutover', (context) => {
  const home = createHome(context)
  mkdirSync(home)

  const run = planShippedManifest(home, 'bullerbyn')

  expectStatus(run, 1)
  expectOutput(run, 'no line in links.conf names the host bullerbyn')
})

function readmeCleanup() {
  const lines = readFileSync(join(shippedRepository, 'README'), 'utf8').split(
    '\n'
  )
  const start = lines.findIndex((line) => line.startsWith('    for old in'))
  const end = lines.findIndex((line) => line.startsWith('    rmdir -p'))

  return lines
    .slice(start, end + 1)
    .map((line) => line.slice(4))
    .join('\n')
}

// Runs the README cleanup in a shell without its startup files. The exit
// status is ignored, because rmdir -p fails once it reaches HOME.
function runReadmeCleanup(home: string, shell: 'bash' | 'zsh') {
  const flags = shell === 'zsh' ? ['-f', '-c'] : ['-c']

  spawnSync(shell, [...flags, readmeCleanup()], {
    env: { ...process.env, HOME: home },
  })
}

// Builds a HOME with the links rcm made, plus a real file, a re-pointed link
// and a link to a file outside the checkout, which the cleanup must keep.
// The links point through ~/.dotfiles, which the caller creates.
function rcmHome(home: string) {
  const checkout = join(home, '.dotfiles')
  const links = {
    '.config/zsh/zimrc': 'config/zsh/zimrc',
    '.config/zsh/zshenv': 'config/zsh/other',
    '.config/rcrc': 'config/rcrc',
    '.share/nvm/default-packages': 'local/share/nvm/default-packages',
    '.share/gtksourceview-2.0/styles/sqve.xml':
      'local/share/gtksourceview-2.0/styles/sqve.xml',
  }

  for (const file of [
    'config/zsh/zimrc',
    'config/zsh/other',
    'local/share/nvm/default-packages',
    'local/share/gtksourceview-2.0/styles/sqve.xml',
  ]) {
    writeFile(join(checkout, file), `${file}\n`)
  }

  for (const [target, source] of Object.entries(links)) {
    linkInto(home, target, join(checkout, source))
  }

  writeFile(join(home, '.config/zsh/zshrc'), 'real\n')
  linkInto(home, '.config/cargo/config.toml', '/etc/hostname')
}

function expectRcmLinksRemoved(home: string) {
  for (const path of ['.config/zsh/zimrc', '.config/rcrc', '.share']) {
    assert.ok(!existsOrIsLink(join(home, path)), `kept ~/${path}`)
  }

  assert.ok(isLink(join(home, '.config/zsh/zshenv')), 'removed zshenv')
  assert.ok(isRealFile(join(home, '.config/zsh/zshrc')), 'removed zshrc')
  assert.ok(isLink(join(home, '.config/cargo/config.toml')))
}

for (const shell of ['bash', 'zsh'] as const) {
  test(`the README cleanup in ${shell} removes only the rcm links`, (context) => {
    const home = createHome(context)
    mkdirSync(join(home, '.dotfiles'), { recursive: true })
    rcmHome(home)

    runReadmeCleanup(home, shell)

    expectRcmLinksRemoved(home)
  })
}

test('the README cleanup follows a linked checkout', (context) => {
  const home = createHome(context)
  const worktree = join(dirname(home), 'worktree')
  mkdirSync(worktree)
  mkdirSync(home)
  symlinkSync(worktree, join(home, '.dotfiles'))
  rcmHome(home)

  runReadmeCleanup(home, 'bash')

  expectRcmLinksRemoved(home)
  assert.ok(existsSync(worktree))
})

for (const shell of ['bash', 'zsh'] as const) {
  test(`the README cleanup in ${shell} keeps new links reached through a linked .share`, (context) => {
    const home = createHome(context)
    const newLink = join(home, '.local/share/nvm/default-packages')
    writeFile(join(home, '.dotfiles/local/share/nvm/default-packages'), 'x\n')
    linkInto(
      home,
      '.local/share/nvm/default-packages',
      join(home, '.dotfiles/local/share/nvm/default-packages')
    )
    symlinkSync(join(home, '.local/share'), join(home, '.share'))

    runReadmeCleanup(home, shell)

    assert.ok(isLink(newLink), 'removed the new link')
  })

  test(`the README cleanup in ${shell} keeps a link whose destination ends in a newline`, (context) => {
    const home = createHome(context)
    writeFile(join(home, '.dotfiles/config/rcrc'), 'x\n')
    linkInto(home, '.config/rcrc', `${join(home, '.dotfiles/config/rcrc')}\n`)

    runReadmeCleanup(home, shell)

    assert.ok(isLink(join(home, '.config/rcrc')), 'removed the link')
  })
}
