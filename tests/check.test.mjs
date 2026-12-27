// tests/check.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const INSTALL = resolve('bin/install.mjs')
const git = (dir, ...args) => {
  const { status, stdout, stderr } = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' })
  assert.equal(status, 0, stderr)
  return stdout.trim()
}
const save = (dir, name, text) => {
  writeFileSync(join(dir, name), text)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', name)
}

// A repository whose check counts its runs in a file outside it.
function setup() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'vibekit-check-')))
  const dir = join(base, 'app')
  const count = join(base, 'runs')
  git(base, 'init', '-q', '-b', 'main', 'app')
  save(dir, 'exit.txt', '0')
  save(dir, 'check.mjs', `import { appendFileSync, readFileSync } from 'node:fs'
appendFileSync(${JSON.stringify(count)}, 'x')
process.exit(Number(readFileSync(new URL('./exit.txt', import.meta.url), 'utf8')))
`)
  const go = (cwd, ...args) => spawnSync(process.execPath, [INSTALL, 'check', ...args], { cwd, encoding: 'utf8' })
  return { base, dir, go, runs: () => (existsSync(count) ? readFileSync(count, 'utf8').length : 0) }
}

test('a pass is not run again on the same code, also from another worktree or an equal commit', () => {
  const { base, dir, go, runs } = setup()
  assert.match(go(dir, 'node check.mjs').stdout, /^check passed in \d+s: node check\.mjs$/m)
  const again = go(dir, 'node check.mjs')
  assert.equal(again.status, 0)
  assert.match(again.stdout, /passed earlier on the same code/)
  git(dir, 'worktree', 'add', '-q', '-b', 'other', join(base, 'other'))
  git(join(base, 'other'), 'commit', '-q', '--allow-empty', '-m', 'same files')
  assert.match(go(join(base, 'other'), 'node check.mjs').stdout, /passed earlier/)
  assert.equal(runs(), 1)
})

test('changed code, another command, another folder and --fresh all run', () => {
  const { dir, go, runs } = setup()
  go(dir, 'node check.mjs')
  save(dir, 'a.txt', 'new')
  go(dir, 'node check.mjs')
  assert.equal(runs(), 2)
  go(dir, 'node ./check.mjs')
  assert.equal(runs(), 3)
  go(dir, '--fresh', 'node check.mjs')
  assert.equal(runs(), 4)
  mkdirSync(join(dir, 'sub'))
  save(dir, 'sub/b.txt', 'x')
  go(dir, 'node ../app/check.mjs')
  go(join(dir, 'sub'), 'node ../app/check.mjs')
  assert.equal(runs(), 5, 'the second has no such file, so it failed on its own')
})

test('uncommitted code runs every time and is never remembered', () => {
  const { dir, go, runs } = setup()
  writeFileSync(join(dir, 'new.txt'), 'x')
  assert.match(go(dir, 'node check.mjs').stdout, /not remembered/)
  go(dir, 'node check.mjs')
  assert.equal(runs(), 2)
  save(dir, 'new.txt', 'x')
  go(dir, 'node check.mjs')
  assert.equal(runs(), 3)
})

test('a failure keeps its exit status and is never remembered', () => {
  const { dir, go, runs } = setup()
  save(dir, 'exit.txt', '3')
  for (let i = 0; i < 2; i++) {
    const { status, stdout } = go(dir, 'node check.mjs')
    assert.equal(status, 3)
    assert.match(stdout, /check failed with 3/)
  }
  assert.equal(runs(), 2)
})

test('a pass older than a day, and a broken record, do not count', () => {
  const { dir, go, runs } = setup()
  go(dir, 'node check.mjs')
  const file = join(dir, '.git', 'vibekit-checks.jsonl')
  const old = { ...JSON.parse(readFileSync(file, 'utf8')), at: Date.now() - 25 * 3600 * 1000 }
  writeFileSync(file, `{"broken\n${JSON.stringify(old)}\n`)
  go(dir, 'node check.mjs')
  assert.equal(runs(), 2)
  assert.match(go(dir, 'node check.mjs').stdout, /passed earlier/)
})

test('works outside git, and one quoted command is required', () => {
  const { base, dir, go } = setup()
  assert.equal(go(base, 'node --version').status, 0)
  for (const args of [[], ['node', 'check.mjs'], ['--wrong'], ['--fresh']]) {
    const { status, stderr } = go(dir, ...args)
    assert.equal(status, 2, args.join(' '))
    assert.match(stderr, /Usage/)
  }
})
