import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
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
  isLink,
  runDotfiles,
  setup,
  setupInsideHome,
  writeManifest,
} from './testFixture.ts'

test('link refuses a real file when the repository file has unsaved changes', (context) => {
  const fixture = setup(context, ['a', 'b'])
  writeFileSync(join(fixture.repository, 'b'), 'unsaved\n')
  writeFileSync(join(fixture.home, 'b'), 'local edit\n')
  writeManifest(fixture, 'shredder a ~/a\nshredder b ~/b\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, `conflict ${fixture.home}/b`)
  assert.equal(readFileSync(join(fixture.home, 'b'), 'utf8'), 'local edit\n')
  assert.equal(readFileSync(join(fixture.repository, 'b'), 'utf8'), 'unsaved\n')
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')), 'linked a')
})

test('link refuses a real file for an untracked repository file', (context) => {
  const fixture = setup(context)
  writeFileSync(join(fixture.repository, 'a'), 'untracked\n')
  writeFileSync(join(fixture.home, 'a'), 'local edit\n')
  writeManifest(fixture, 'shredder a ~/a\n')

  expectStatus(runDotfiles(fixture, ['link']), 1)
  assert.equal(
    readFileSync(join(fixture.repository, 'a'), 'utf8'),
    'untracked\n'
  )
})

test('link refuses a real folder', (context) => {
  const fixture = setup(context, ['a'])
  mkdirSync(join(fixture.home, 'a'))
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, `conflict ${fixture.home}/a: a real folder`)
})

test('link refuses a real file when the source is a link', (context) => {
  const fixture = setup(context, ['a'])
  symlinkSync('a', join(fixture.repository, 'alias'))
  git(fixture, 'add', 'alias')
  writeFileSync(join(fixture.home, 'alias'), 'local edit\n')
  writeManifest(fixture, 'shredder alias ~/alias\n')

  expectStatus(runDotfiles(fixture, ['link']), 1)
  assert.equal(readFileSync(join(fixture.repository, 'a'), 'utf8'), 'a\n')
})

test('link refuses two different real files for one source', (context) => {
  const fixture = setup(context, ['a'])
  writeFileSync(join(fixture.home, 'one'), 'one\n')
  writeFileSync(join(fixture.home, 'two'), 'two\n')
  writeManifest(fixture, 'shredder a ~/one\nshredder a ~/two\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, `conflict ${fixture.home}/two`)
  assert.equal(readFileSync(join(fixture.home, 'one'), 'utf8'), 'one\n')
  assert.equal(readFileSync(join(fixture.repository, 'a'), 'utf8'), 'a\n')
})

test('link refuses a link that points outside the repository', (context) => {
  const fixture = setup(context, ['a'])
  const foreign = join(fixture.root, 'foreign')
  writeFileSync(foreign, 'foreign\n')
  symlinkSync(foreign, join(fixture.home, 'a'))
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectLink(join(fixture.home, 'a'), foreign)
})

test('link refuses a recorded link that now points outside the repository', (context) => {
  const fixture = setup(context, ['a'])
  const foreign = join(fixture.root, 'foreign')
  writeFileSync(foreign, 'foreign\n')
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])
  rmSync(join(fixture.home, 'a'))
  symlinkSync(foreign, join(fixture.home, 'a'))

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectLink(join(fixture.home, 'a'), foreign)
})

test('link refuses a link that leaves the repository through dot dot', (context) => {
  const fixture = setup(context, ['a'])
  const destination = `${fixture.repository}/../foreign`
  writeFileSync(join(fixture.root, 'foreign'), 'foreign\n')
  symlinkSync(destination, join(fixture.home, 'a'))
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectLink(join(fixture.home, 'a'), destination)
})

test('link refuses a glob target for a directory source', (context) => {
  const fixture = setup(context, ['config/a'])
  mkdirSync(join(fixture.home, 'one'))
  writeManifest(fixture, 'shredder config ~/*/config\n')

  const run = runDotfiles(fixture, ['link'])

  assert.notEqual(run.status, 0)
  assert.ok(!existsSync(join(fixture.home, '*')), 'created a * folder')
  assert.ok(!existsOrIsLink(join(fixture.home, 'one/config')))
})

test('link refuses two sources for one target', (context) => {
  const fixture = setup(context, ['a', 'b'])
  writeManifest(fixture, 'shredder a ~/x\nshredder b ~/x\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.home, 'x')))
})

test('link refuses a target whose parent is a file', (context) => {
  const fixture = setup(context, ['a', 'b'])
  writeFileSync(join(fixture.home, 'dir'), 'mine\n')
  writeManifest(fixture, 'shredder a ~/a\nshredder b ~/dir/b\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')), 'linked a')
  assert.equal(readFileSync(join(fixture.home, 'dir'), 'utf8'), 'mine\n')
})

test('link refuses a missing source', (context) => {
  const fixture = setup(context, ['a', 'config/b'])
  rmSync(join(fixture.repository, 'config/b'))
  writeManifest(
    fixture,
    'shredder a ~/a\nshredder missing ~/missing\nshredder config ~/.config\n'
  )

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, `missing ${fixture.home}/missing`)
  expectOutput(run, `missing ${fixture.home}/.config/b`)
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')), 'linked a')
})

test('link refuses a missing source with a glob that matches nothing', (context) => {
  const fixture = setup(context)
  writeManifest(fixture, 'shredder gone ~/.t3/*/rules/gone\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, 'no source')
})

test('link refuses a target with a dot dot segment', (context) => {
  const fixture = setup(context, ['a'])
  writeFileSync(join(fixture.home, 'p'), 'real\n')
  writeManifest(fixture, 'shredder a ~/dir/../p\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.equal(readFileSync(join(fixture.home, 'p'), 'utf8'), 'real\n')
  assert.ok(!existsSync(join(fixture.home, 'dir')))
})

test('link refuses an incomplete manifest line without pruning', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])
  writeManifest(fixture, '*\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectLink(join(fixture.home, 'a'), join(fixture.repository, 'a'))
})

test('link refuses a target inside another target', (context) => {
  const fixture = setup(context, ['a', 'b'])
  writeManifest(fixture, 'shredder a ~/p/q\nshredder b ~/p\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.home, 'p')))
})

test('link refuses a target outside HOME', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, `shredder a ${join(fixture.root, 'elsewhere')}\n`)

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.root, 'elsewhere')))
})

test('link refuses a target that leaves HOME through a linked folder', (context) => {
  const fixture = setup(context, ['a'])
  const outside = join(fixture.root, 'outside')
  mkdirSync(outside)
  symlinkSync(outside, join(fixture.home, 'p'))
  writeManifest(fixture, 'shredder a ~/p/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(outside, 'a')), 'linked outside HOME')
})

test('link refuses a matching link outside HOME', (context) => {
  const fixture = setup(context, ['a'])
  const outside = join(fixture.root, 'outside')
  mkdirSync(outside)
  symlinkSync(outside, join(fixture.home, 'p'))
  symlinkSync(join(fixture.repository, 'a'), join(outside, 'a'))
  writeManifest(fixture, 'shredder a ~/p/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, 'outside HOME')
})

test('link refuses a target that leads into the repository', (context) => {
  const fixture = setupInsideHome(context, ['a', 'pdir/y'])
  symlinkSync(join(fixture.repository, 'pdir'), join(fixture.home, 'p'))
  writeManifest(fixture, 'shredder a ~/p/new\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.repository, 'pdir/new')))
})

test('link refuses a target under a missing top folder', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/.codex_work/AGENTS.md\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsSync(join(fixture.home, '.codex_work')))
})

test('link refuses a double slash target under a missing top folder', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~//.absent/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsSync(join(fixture.home, '.absent')))
})

test('link refuses a dangling link in the parent path', (context) => {
  const fixture = setup(context, ['a', 'b'])
  symlinkSync(join(fixture.root, 'absent'), join(fixture.home, 'p'))
  writeManifest(fixture, 'shredder a ~/a\nshredder b ~/p/b\n')

  expectStatus(runDotfiles(fixture, ['link', '--dry-run']), 1)
})

test('link refuses a target under a replaced link', (context) => {
  const fixture = setupInsideHome(context, ['x', 'pdir/y'])
  symlinkSync(join(fixture.repository, 'pdir'), join(fixture.home, 'p'))
  writeManifest(fixture, 'shredder x ~/p\nshredder x ~/p/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.repository, 'pdir/a')))
  expectLink(join(fixture.home, 'p'), join(fixture.repository, 'pdir'))
})

test('link refuses a target under a pruned link', (context) => {
  const fixture = setupInsideHome(context, ['pdir/y', 'x'])
  const state = join(fixture.home, '.local/state/dotfiles/links')
  mkdirSync(join(fixture.home, 'p'))
  writeManifest(fixture, 'shredder pdir ~/p\n')
  runDotfiles(fixture, ['link'])
  rmSync(join(fixture.home, 'p'), { recursive: true })
  symlinkSync(join(fixture.repository, 'pdir'), join(fixture.home, 'p'))
  writeFileSync(
    state,
    `${fixture.home}/p\t${join(fixture.repository, 'pdir')}\n`
  )
  writeManifest(fixture, 'shredder x ~/p/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.repository, 'pdir/a')))
})

test('link refuses a target through an alias of a pruned link', (context) => {
  const fixture = setup(context, ['x'])
  const real = join(fixture.home, 'real')
  mkdirSync(real)
  symlinkSync(real, join(fixture.repository, 'pl'))
  git(fixture, 'add', 'pl')
  writeManifest(fixture, 'shredder pl ~/p\n')
  runDotfiles(fixture, ['link'])
  symlinkSync('p', join(fixture.home, 'q'))
  writeManifest(fixture, 'shredder x ~/q/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectLink(join(fixture.home, 'p'), join(fixture.repository, 'pl'))
  assert.ok(!isLink(join(real, 'a')), 'linked through the pruned link')
})

test('link refuses a name with a tab', (context) => {
  const fixture = setup(context, ['config/a\tb'])
  writeManifest(fixture, 'shredder config ~/.config\n')

  expectStatus(runDotfiles(fixture, ['link']), 1)
})

test('link refuses a glob match with a newline', (context) => {
  const fixture = setup(context, ['a'])
  mkdirSync(join(fixture.home, '.t3/one'), { recursive: true })
  mkdirSync(join(fixture.home, '.t3/one\njunk/rules'), { recursive: true })
  writeManifest(fixture, 'shredder a ~/.t3/*/rules/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.home, '.t3/one/a')))
})

test('link refuses a checkout path with a newline', (context) => {
  const fixture = setup(context, ['a'])
  const repository = join(fixture.root, 'x\ny')
  renameSync(fixture.repository, repository)
  fixture.repository = repository
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')))
})

test('link refuses a bracket in a target', (context) => {
  const fixture = setup(context, ['a'])
  mkdirSync(join(fixture.home, '.t3/a/rules'), { recursive: true })
  writeManifest(fixture, 'shredder a ~/.t3/[ab]/rules/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsSync(join(fixture.home, '.t3/[ab]')), 'created [ab]')
  assert.ok(!existsOrIsLink(join(fixture.home, '.t3/a/rules/a')))
})

test('link refuses a NUL in a target', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\0b\n')

  const run = runDotfiles(fixture, ['link', '--dry-run'])

  expectStatus(run, 1)
  expectOutput(run, 'manifest line 1')
})

test('link refuses a tracked name that is not UTF-8', (context) => {
  const fixture = setup(context, ['config/a'])
  const name = Buffer.concat([
    Buffer.from(`${fixture.repository}/config/`),
    Buffer.from([0xff]),
  ])
  writeFileSync(name, 'x\n')
  git(fixture, 'add', '-A')
  writeManifest(fixture, 'shredder config ~/.config\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, 'not UTF-8')
  assert.ok(!existsOrIsLink(join(fixture.home, '.config/a')))
})

test('link refuses a file line that targets HOME', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, `conflict ${fixture.home}: a file line cannot target HOME`)
})

test('link stops when a glob folder cannot be read', (context) => {
  const fixture = setup(context, ['a'])
  const t3 = join(fixture.home, '.t3')
  mkdirSync(join(t3, 'one/rules'), { recursive: true })
  writeManifest(fixture, 'shredder a ~/.t3/*/rules/a\n')
  runDotfiles(fixture, ['link'])
  chmodSync(t3, 0o111)

  const run = runDotfiles(fixture, ['link'])

  chmodSync(t3, 0o755)
  expectStatus(run, 1)
  expectLink(join(t3, 'one/rules/a'), join(fixture.repository, 'a'))
})
