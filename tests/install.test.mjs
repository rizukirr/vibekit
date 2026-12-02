// tests/install.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RUNTIMES, onPath, parseSkip } from '../bin/install.mjs'
import { emit } from '../runtimes/core.mjs'
import { MODEL } from './helpers.mjs'

test('covers every runtime vibekit ships for', () => {
  const config = JSON.parse(readFileSync('vibekit.config.json', 'utf8'))
  assert.equal(RUNTIMES.length, config.runtimes.length, 'one installer entry per configured runtime')
})

test('parseSkip reads numbers against the shown list and names against all runtimes', () => {
  const shown = RUNTIMES.filter(r => r.id !== 'claude')
  assert.deepEqual(parseSkip('1, 3', shown), ['codex', 'agy'])
  assert.deepEqual(parseSkip('pi claude', shown), ['pi', 'claude'])
  assert.deepEqual(parseSkip('', shown), [])
  assert.throws(() => parseSkip('9', shown), /no runtime numbered 9/)
  assert.throws(() => parseSkip('cursor', shown), /unknown runtime cursor/)
})

test('onPath finds a command only in a PATH directory, with PATHEXT on Windows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibekit-path-'))
  writeFileSync(join(dir, 'codex'), '')
  writeFileSync(join(dir, 'pi.CMD'), '')
  assert.equal(onPath('codex', { PATH: dir }, 'linux'), true)
  assert.equal(onPath('agy', { PATH: dir }, 'linux'), false)
  assert.equal(onPath('pi', { PATH: dir, PATHEXT: '.EXE;.CMD' }, 'win32'), true)
  assert.equal(onPath('codex', { PATH: dir, PATHEXT: '.EXE;.CMD' }, 'win32'), false)
})

test('package.json exposes the installer as the vibekit bin and ships it', () => {
  const pkg = JSON.parse(emit(MODEL)['package.json'])
  assert.deepEqual(pkg.bin, { vibekit: 'bin/install.mjs' })
  assert.ok(pkg.files.includes('bin/install.mjs'))
})

// Fake runtimes that log their argv, so the run is checked without touching
// any real agent config.
test('installs into found runtimes, honours --skip, and reports a failing one', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibekit-bin-'))
  const log = join(dir, 'calls.log')
  for (const [name, code] of [['codex', 0], ['pi', 0], ['agy', 3]]) {
    writeFileSync(join(dir, name), '#!/bin/sh\necho "' + name + ' $*" >> "' + log + '"\nexit ' + code + '\n')
    chmodSync(join(dir, name), 0o755)
  }
  const result = spawnSync(process.execPath, ['bin/install.mjs', '--skip', 'pi'], {
    env: { PATH: dir }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
  assert.equal(result.status, 1, 'a failed runtime makes the exit code 1')
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), [
    'codex plugin marketplace add rizukirr/vibekit',
    'codex plugin add vibekit@vibekit',
    'agy plugin install https://github.com/rizukirr/vibekit',
  ])
  assert.match(result.stdout, /installed {2}Codex/)
  assert.match(result.stdout, /failed {5}Antigravity/)
  assert.match(result.stdout, /skipped {4}Pi/)
})

test('runs through an npm bin symlink', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibekit-link-'))
  execFileSync('ln', ['-s', join(process.cwd(), 'bin/install.mjs'), join(dir, 'vibekit')])
  const out = execFileSync(process.execPath, [join(dir, 'vibekit'), '--help'], { encoding: 'utf8' })
  assert.match(out, /Usage: npx @rizukirr\/vibekit/)
})
