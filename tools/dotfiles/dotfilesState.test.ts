import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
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
  isLink,
  runDotfiles,
  setup,
  writeManifest,
} from './testFixture.ts'

function statePath(home: string) {
  return join(home, '.local/state/dotfiles/links')
}

test('link changes nothing when the state cannot be written', (context) => {
  const fixture = setup(context, ['a'])
  mkdirSync(join(fixture.home, '.local'))
  writeFileSync(join(fixture.home, '.local/state'), 'blocker\n')
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  assert.notEqual(run.status, 0)
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')), 'linked without a record')
})

test('link fails when the state path is a folder', (context) => {
  const fixture = setup(context, ['a'])
  const state = statePath(fixture.home)
  mkdirSync(state, { recursive: true })
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  assert.notEqual(run.status, 0)
  assert.deepEqual(readdirSync(state), [], 'wrote into the folder')
  assert.ok(!existsOrIsLink(join(fixture.home, 'a')), 'linked a')
  assert.deepEqual(readdirSync(join(state, '..')), ['links'], 'left a file')
})

test('link stops when the state cannot be read', (context) => {
  const fixture = setup(context, ['a'])
  const state = statePath(fixture.home)
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])
  chmodSync(state, 0o000)
  writeManifest(fixture, 'shredder a -\n')

  const run = runDotfiles(fixture, ['link'])

  chmodSync(state, 0o600)
  expectStatus(run, 1)
  expectOutput(run, 'cannot read the state file')
  expectLink(join(fixture.home, 'a'), join(fixture.repository, 'a'))
  assert.ok(readFileSync(state, 'utf8').includes(`${fixture.home}/a`))
})

test('link writes the state file for the owner only', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  assert.equal(statSync(statePath(fixture.home)).mode & 0o777, 0o600)
})

test('link ignores a relative state home', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/a\n')

  const run = runDotfiles(fixture, ['link'], {
    environment: { XDG_STATE_HOME: 'relative' },
    workingFolder: fixture.root,
  })

  expectStatus(run, 0)
  assert.ok(existsSync(statePath(fixture.home)), 'no state file under HOME')
  assert.ok(!existsSync(join(fixture.root, 'relative')))
})

test('link refuses the state file as a target', (context) => {
  const fixture = setup(context, ['a'])
  mkdirSync(join(fixture.home, '.local'))
  writeManifest(fixture, 'shredder a ~/.local/state/dotfiles/links\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!isLink(statePath(fixture.home)), 'linked the state file')
})

test('link refuses a target that holds the state file', (context) => {
  const fixture = setup(context, ['a', 'b'])
  mkdirSync(join(fixture.home, '.local'))
  writeManifest(fixture, 'shredder a ~/.local/state\nshredder b ~/b\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  assert.ok(!existsOrIsLink(join(fixture.home, 'b')), 'linked b')
})

test('link refuses a target below an absent state file', (context) => {
  const fixture = setup(context, ['a'])
  const target = join(statePath(fixture.home), 'a')
  mkdirSync(join(fixture.home, '.local'))
  writeManifest(fixture, 'shredder a ~/.local/state/dotfiles/links/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, `conflict ${target}: the state file`)
  assert.ok(!isLink(target), 'linked below the state file')
})

test('link refuses a state path through a pruned link', (context) => {
  const fixture = setup(context, ['a'])
  const real = join(fixture.home, 'real')
  const local = join(fixture.home, '.local')
  mkdirSync(join(real, 'state/dotfiles'), { recursive: true })
  symlinkSync(real, join(fixture.repository, 'sl'))
  git(fixture, 'add', 'sl')
  symlinkSync(join(fixture.repository, 'sl'), local)
  writeFileSync(
    statePath(fixture.home),
    `${local}\t${join(fixture.repository, 'sl')}\n`
  )
  writeManifest(fixture, 'shredder a -\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 1)
  expectOutput(run, 'goes through it')
  expectLink(local, join(fixture.repository, 'sl'))
})

test('link keeps the record of a prune that failed', (context) => {
  const fixture = setup(context, ['a', 'b'])
  const locked = join(fixture.home, 'locked')
  mkdirSync(locked)
  writeManifest(fixture, 'shredder a ~/a\nshredder b ~/locked/b\n')
  runDotfiles(fixture, ['link'])
  chmodSync(locked, 0o555)
  writeManifest(fixture, 'shredder a ~/a\n')
  runDotfiles(fixture, ['link'])
  chmodSync(locked, 0o755)

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  assert.ok(!isLink(join(locked, 'b')), 'the retry did not prune')
})

test('link prunes a link recorded under two spellings', (context) => {
  const fixture = setup(context, ['a'])
  mkdirSync(join(fixture.home, 'real'))
  symlinkSync('real', join(fixture.home, 'alias'))
  writeManifest(fixture, 'shredder a ~/alias/a\n')
  runDotfiles(fixture, ['link'])
  writeManifest(fixture, 'shredder a ~/real/a\n')
  runDotfiles(fixture, ['link'])
  writeManifest(fixture, 'shredder a -\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  assert.ok(!isLink(join(fixture.home, 'real/a')), 'kept the link')
})

test('link keeps a target whose path moved from a linked parent', (context) => {
  const fixture = setup(context, ['a'])
  mkdirSync(join(fixture.home, 'real'))
  symlinkSync(join(fixture.home, 'real'), join(fixture.home, 'alias'))
  writeManifest(fixture, 'shredder a ~/alias/a\n')
  runDotfiles(fixture, ['link'])
  writeManifest(fixture, 'shredder a ~/real/a\n')

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  expectLink(join(fixture.home, 'real/a'), join(fixture.repository, 'a'))
})

test('link keeps two targets of one source across runs', (context) => {
  const fixture = setup(context, ['a'])
  writeManifest(fixture, 'shredder a ~/x\nshredder a ~/y\n')
  runDotfiles(fixture, ['link'])

  const run = runDotfiles(fixture, ['link'])

  expectStatus(run, 0)
  assert.equal(run.output, '', 'the second run changed links')
  expectLink(join(fixture.home, 'x'), join(fixture.repository, 'a'))
  expectLink(join(fixture.home, 'y'), join(fixture.repository, 'a'))
})
