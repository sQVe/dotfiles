import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  existsOrIsLink,
  expectLink,
  expectOutput,
  expectStatus,
  git,
  isRealDirectory,
  isRealFile,
  runDotfiles,
  setup,
  shim,
  writeFile,
  writeManifest,
} from './testFixture.ts'

test('link creates a file link at a renamed target', (context) => {
  const fixture = setup(context, ['config/zsh/zshrc'])
  writeManifest(fixture, 'shredder config/zsh/zshrc ~/.config/zsh/.zshrc\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(
    join(fixture.home, '.config/zsh/.zshrc'),
    join(fixture.repository, 'config/zsh/zshrc')
  )
})

test('link skips lines for other hosts', (context) => {
  const fixture = setup(context, ['a', 'b'])
  writeManifest(fixture, 'bullerbyn a ~/a\nlaptop,shredder b ~/b\n')

  runDotfiles(fixture, ['link'])

  assert.ok(!existsSync(join(fixture.home, 'a')), 'linked a line for bullerbyn')
  expectLink(join(fixture.home, 'b'), join(fixture.repository, 'b'))
})

test('link refuses a host that no manifest line names', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, '* a ~/a\nbullerbyn a ~/b\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, 'no line in links.conf names the host shredder')
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')))
})

test('link applies a line for every host on a named host', (context) => {
  const fixture = setup(context, ['a', 'b'])
  writeManifest(fixture, '* a ~/a\nshredder b ~/b\n')

  expectStatus(runDotfiles(fixture, ['link']), 0)

  expectLink(join(fixture.home, 'a'), join(fixture.repository, 'a'))
})

test('link links each tracked file of a directory', (context) => {
  const fixture = setup(context, [
    'config/kitty/kitty.conf',
    'config/kitty/themes/latte.conf',
  ])
  writeFile(join(fixture.repository, 'config/kitty/cache'), 'untracked\n')
  writeManifest(fixture, 'shredder config ~/.config\n')

  runDotfiles(fixture, ['link'])

  assert.ok(isRealDirectory(join(fixture.home, '.config/kitty')))
  expectLink(
    join(fixture.home, '.config/kitty/kitty.conf'),
    join(fixture.repository, 'config/kitty/kitty.conf')
  )
  expectLink(
    join(fixture.home, '.config/kitty/themes/latte.conf'),
    join(fixture.repository, 'config/kitty/themes/latte.conf')
  )
  assert.ok(
    !existsSync(join(fixture.home, '.config/kitty/cache')),
    'linked an untracked file'
  )
})

test('link gives a file line precedence over its directory line', (context) => {
  const fixture = setup(context, [
    'config/zsh/zshrc',
    'config/zsh/p10k.zsh',
    'config/agents/preferences.md',
  ])
  writeManifest(
    fixture,
    `shredder config ~/.config
* config/zsh/zshrc ~/.config/zsh/.zshrc
* config/agents/preferences.md -
`
  )

  runDotfiles(fixture, ['link'])

  expectLink(
    join(fixture.home, '.config/zsh/.zshrc'),
    join(fixture.repository, 'config/zsh/zshrc')
  )
  expectLink(
    join(fixture.home, '.config/zsh/p10k.zsh'),
    join(fixture.repository, 'config/zsh/p10k.zsh')
  )
  assert.ok(!existsSync(join(fixture.home, '.config/zsh/zshrc')))
  assert.ok(!existsSync(join(fixture.home, '.config/agents/preferences.md')))
})

test('link expands a glob over existing directories once each', (context) => {
  const fixture = setup(context, ['agents/preferences.md'])
  const source = join(fixture.repository, 'agents/preferences.md')
  for (const folder of ['.t3/one/rules', '.t3/two/rules', '.gemini/rules']) {
    mkdirSync(join(fixture.home, folder), { recursive: true })
  }
  symlinkSync(join(fixture.home, '.gemini'), join(fixture.home, '.t3/shared'))
  writeManifest(
    fixture,
    `shredder agents/preferences.md ~/.gemini/rules/preferences.md
* agents/preferences.md ~/.t3/*/rules/preferences.md
* agents/preferences.md ~/.t3/*/missing/preferences.md
`
  )

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  assert.equal(run.output.split('\n').length, 3, run.output)
  expectLink(join(fixture.home, '.t3/one/rules/preferences.md'), source)
  expectLink(join(fixture.home, '.t3/two/rules/preferences.md'), source)
  expectLink(join(fixture.home, '.gemini/rules/preferences.md'), source)
  assert.ok(!existsSync(join(fixture.home, '.t3/one/missing')))
})

test('link leaves a target reached through a linked directory', (context) => {
  const fixture = setup(context, ['config/hex/settings.json'])
  const settings = join(fixture.repository, 'config/hex/settings.json')
  symlinkSync(
    join(fixture.repository, 'config/hex'),
    join(fixture.home, '.config/hex')
  )
  writeManifest(fixture, 'shredder config ~/.config\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  assert.ok(isRealFile(settings), 'replaced the repository file')
  assert.equal(readFileSync(settings, 'utf8'), 'config/hex/settings.json\n')
})

test('link replaces a link into the repository', (context) => {
  const fixture = setup(context, ['config/zsh/zshrc'])
  const target = join(fixture.home, '.config/zsh/.zshrc')
  mkdirSync(join(fixture.home, '.config/zsh'))
  symlinkSync(join(fixture.repository, 'config/zsh/old'), target)
  writeManifest(fixture, 'shredder config/zsh/zshrc ~/.config/zsh/.zshrc\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(target, join(fixture.repository, 'config/zsh/zshrc'))
})

test('link replaces a relative link into the repository', (context) => {
  const fixture = setup(context, ['a', 'old'])
  symlinkSync('../repo/old', join(fixture.home, 'a'))
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(join(fixture.home, 'a'), join(fixture.repository, 'a'))
})

test('link prunes a recorded link that left the manifest', (context) => {
  const fixture = setup(context, ['a', 'b'])
  writeManifest(fixture, 'shredder a ~/a\nshredder b ~/b\n')
  runDotfiles(fixture, ['link'])
  git(fixture, 'rm', '-qf', 'b')
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  assert.ok(!existsOrIsLink(join(fixture.home, 'b')), 'kept the stale link')
  expectLink(join(fixture.home, 'a'), join(fixture.repository, 'a'))
})

test('link keeps links it did not record', (context) => {
  const fixture = setup(context, ['a', 'b'])
  symlinkSync(join(fixture.repository, 'b'), join(fixture.home, 'archived'))
  writeManifest(fixture, 'shredder a ~/a\n')

  runDotfiles(fixture, ['link'])

  expectLink(join(fixture.home, 'archived'), join(fixture.repository, 'b'))
})

test('link keeps a recorded target that became a real file', (context) => {
  const fixture = setup(context, ['a', 'b'])
  const target = join(fixture.home, 'b')
  writeManifest(fixture, 'shredder a ~/a\nshredder b ~/b\n')
  runDotfiles(fixture, ['link'])
  rmSync(target)
  writeFileSync(target, 'now mine\n')
  writeManifest(fixture, 'shredder a ~/a\n')

  runDotfiles(fixture, ['link'])

  assert.equal(readFileSync(target, 'utf8'), 'now mine\n')
})

test('link moves a real file into the repository and links it', (context) => {
  const fixture = setup(context, ['a', 'b'])
  const target = join(fixture.home, 'a')
  const source = join(fixture.repository, 'a')
  writeFileSync(target, 'local edit\n', { mode: 0o600 })
  chmodSync(source, 0o755)
  writeManifest(fixture, 'shredder a ~/a\nshredder b ~/b\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectOutput(run, `adopt ${target}`)
  expectLink(target, source)
  expectLink(join(fixture.home, 'b'), join(fixture.repository, 'b'))
  assert.equal(readFileSync(source, 'utf8'), 'local edit\n')
  assert.equal(statSync(source).mode & 0o777, 0o700)
  assert.deepEqual(
    readdirSync(fixture.home).filter((name) => name.startsWith('.dotfiles-')),
    []
  )
  assert.equal(runDotfiles(fixture, ['status']).output, '')
})

test('link adopts a real file that matches unsaved repository changes', (context) => {
  const fixture = setup(context, ['a'])
  const target = join(fixture.home, 'a')
  writeFileSync(join(fixture.repository, 'a'), 'same\n')
  writeFileSync(target, 'same\n')
  writeManifest(fixture, 'shredder a ~/a\n')

  expectStatus(runDotfiles(fixture, ['link']), 0)
  expectLink(target, join(fixture.repository, 'a'))
})

test('a dry run leaves a real file in place', (context) => {
  const fixture = setup(context, ['a'])
  const target = join(fixture.home, 'a')
  writeFileSync(target, 'local edit\n')
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link', '--dry-run'])

  expectStatus(run, 0)
  expectOutput(run, `adopt ${target}`)
  assert.equal(readFileSync(target, 'utf8'), 'local edit\n')
  assert.equal(readFileSync(join(fixture.repository, 'a'), 'utf8'), 'a\n')
})

test('link is quiet when nothing changes', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  assert.equal(run.output, '')
})

test('a dry run reports the plan and changes nothing', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link', '--dry-run'])

  expectStatus(run, 0)
  expectOutput(run, `link ${fixture.home}/a`)
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')), 'created a link')
  assert.ok(!existsSync(join(fixture.home, '.local/state/dotfiles/links')))
})

test('status fails when links are missing and passes when done', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')

  const missing = runDotfiles(fixture, ['status'])
  runDotfiles(fixture, ['link'])
  const done = runDotfiles(fixture, ['status'])

  expectStatus(missing, 1)
  expectStatus(done, 0)
})

test('status creates no link', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')

  runDotfiles(fixture, ['status'])

  assert.ok(!existsOrIsLink(join(fixture.home, 'a')))
})

test('status rejects a dry run', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')

  expectStatus(runDotfiles(fixture, ['status', '--dry-run']), 2)
})

test('link refuses an option as the host name', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link', '--host', '--dry-run'])

  expectStatus(run, 2)
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')))
})

test('link refuses two commands', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['status', 'link'])

  expectStatus(run, 2)
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')))
})

test('link stops without pruning when git fails', (context) => {
  const fixture = setup(context, ['config/a'])
  writeManifest(fixture, 'shredder config ~/.config\n')
  runDotfiles(fixture, ['link'])
  writeFileSync(join(fixture.repository, '.git/index'), 'corrupt\n')

  const run = runDotfiles(fixture, ['link'])

  assert.notEqual(run.status, 0)
  expectLink(
    join(fixture.home, '.config/a'),
    join(fixture.repository, 'config/a')
  )
})

test('link stops without pruning when the manifest vanishes', (context) => {
  const fixture = setup(context, ['a'])
  const manifest = join(fixture.repository, 'links.conf')
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])
  shim(
    fixture,
    'git',
    `fs.rmSync(${JSON.stringify(manifest)}, { force: true })`
  )

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectLink(join(fixture.home, 'a'), join(fixture.repository, 'a'))
})

test('link stops without pruning when the manifest becomes a folder', (context) => {
  const fixture = setup(context, ['a'])
  const manifest = JSON.stringify(join(fixture.repository, 'links.conf'))
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])
  shim(
    fixture,
    'git',
    `fs.rmSync(${manifest}, { force: true }); fs.mkdirSync(${manifest})`
  )

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectLink(join(fixture.home, 'a'), join(fixture.repository, 'a'))
})

test('link reads a last line without a newline', (context) => {
  const fixture = setup(context, ['a', 'b'])
  writeManifest(fixture, 'shredder a ~/a\nshredder b ~/b')

  runDotfiles(fixture, ['link'])

  expectLink(join(fixture.home, 'b'), join(fixture.repository, 'b'))
})

test('link expands a glob under a HOME with spaces', (context) => {
  const fixture = setup(context, ['a'])
  fixture.home = join(fixture.root, 'my home')
  mkdirSync(join(fixture.home, '.t3/one/rules'), { recursive: true })
  writeManifest(fixture, 'shredder a ~/.t3/*/rules/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(
    join(fixture.home, '.t3/one/rules/a'),
    join(fixture.repository, 'a')
  )
})

test('link reads glob characters in HOME literally', (context) => {
  const fixture = setup(context, ['a'])
  fixture.home = join(fixture.root, 'home[a]')
  mkdirSync(join(fixture.home, 'x'), { recursive: true })
  mkdirSync(join(fixture.root, 'homea/x'), { recursive: true })
  writeManifest(fixture, 'shredder a ~/*/a\n')

  runDotfiles(fixture, ['link'])

  expectLink(join(fixture.home, 'x/a'), join(fixture.repository, 'a'))
  assert.ok(!existsOrIsLink(join(fixture.root, 'homea/x/a')))
})

test('link lets edits through a link reach the repository', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])

  appendFileSync(join(fixture.home, 'a'), 'edited\n')

  assert.equal(
    readFileSync(join(fixture.repository, 'a'), 'utf8'),
    'a\nedited\n'
  )
})

test('link runs a linked executable', (context) => {
  const fixture = setup(context)
  const tool = join(fixture.repository, 'tool.sh')
  writeFileSync(tool, '#!/bin/sh\necho ran\n')
  chmodSync(tool, 0o755)
  git(fixture, 'add', 'tool.sh')
  writeManifest(fixture, 'shredder tool.sh ~/tool.sh\n')

  runDotfiles(fixture, ['link'])

  expectLink(join(fixture.home, 'tool.sh'), tool)
  assert.equal(
    execFileSync(join(fixture.home, 'tool.sh'), { encoding: 'utf8' }),
    'ran\n'
  )
})

test('link accepts a tracked link as a source', (context) => {
  const fixture = setup(context)
  mkdirSync(join(fixture.repository, 'config'))
  symlinkSync('/nonexistent/target', join(fixture.repository, 'config/profile'))
  git(fixture, 'add', 'config/profile')
  writeManifest(fixture, 'shredder config ~/.config\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(
    join(fixture.home, '.config/profile'),
    join(fixture.repository, 'config/profile')
  )
})

test('link links a tracked link to a folder', (context) => {
  const fixture = setup(context, ['real/a'])
  symlinkSync('real', join(fixture.repository, 'alias'))
  git(fixture, 'add', 'alias')
  writeManifest(fixture, 'shredder alias ~/alias\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(join(fixture.home, 'alias'), join(fixture.repository, 'alias'))
})

test('link accepts a source spelled with dot slash', (context) => {
  const fixture = setup(context, ['config/a'])
  writeManifest(fixture, 'shredder ./config/ ~/.config\n')

  runDotfiles(fixture, ['link'])

  expectLink(
    join(fixture.home, '.config/a'),
    join(fixture.repository, 'config/a')
  )
})

test('link accepts a source with a double slash', (context) => {
  const fixture = setup(context, ['config/a'])
  writeManifest(fixture, 'shredder config ~/.config\n')
  runDotfiles(fixture, ['link'])
  writeManifest(fixture, 'shredder config// ~/.config\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(
    join(fixture.home, '.config/a'),
    join(fixture.repository, 'config/a')
  )
})

test('link links a directory source into HOME', (context) => {
  const fixture = setup(context, ['home/a'])
  writeManifest(fixture, 'shredder home ~/\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(join(fixture.home, 'a'), join(fixture.repository, 'home/a'))
})

test('link reads the full destination of a link', (context) => {
  const fixture = setup(context, ['a'])
  const target = join(fixture.home, 'a')
  const elsewhere = join(fixture.repository, 'a\n')
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])
  writeFileSync(elsewhere, '')
  rmSync(target)
  symlinkSync(elsewhere, target)
  writeManifest(fixture, 'shredder a -\n')

  runDotfiles(fixture, ['link'])

  expectLink(target, elsewhere)
})
