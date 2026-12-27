// tests/clean.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { clean, cleanRun } from '../bin/clean.mjs'
import { runLoop } from '../bin/yolo.mjs'

const LATER = Date.now() + 2 * 24 * 3600 * 1000
const git = (dir, ...args) => {
  const { status, stdout, stderr } = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' })
  assert.equal(status, 0, stderr)
  return stdout.trim()
}

// A repository with a remote, and one commit on main.
function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibekit-clean-')))
  const root = join(dir, 'app')
  git(dir, 'init', '-q', '--bare', '-b', 'main', 'origin.git')
  git(dir, 'init', '-q', '-b', 'main', 'app')
  git(root, 'remote', 'add', 'origin', join(dir, 'origin.git'))
  writeFileSync(join(root, '.gitignore'), '.vibe-worktrees/\n')
  save(root, 'a.txt', 'one\n')
  git(root, 'push', '-q', '-u', 'origin', 'main')
  return { dir, root, at: name => join(root, '.vibe-worktrees', name) }
}

function save(dir, name, text) {
  writeFileSync(join(dir, name), text)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', `add ${name}`)
}

function branch(root, path, name) {
  git(root, 'worktree', 'add', '-q', '-b', `repl-run/${name}`, path)
  save(path, `${name}.txt`, 'work\n')
}

const results = rows => Object.fromEntries(rows.map(([path, what]) => [basename(path), what]))

test('removes only merged, saved, old worktrees, and keeps every branch', () => {
  const { root, at } = repo()
  for (const name of ['squashed', 'open', 'dirty']) branch(root, at(name), name)
  git(root, 'worktree', 'add', '-q', '-b', 'fresh', at('fresh'))
  git(root, 'worktree', 'add', '-q', '--detach', at('loose'))
  mkdirSync(at('notes'))
  for (const name of ['squashed', 'dirty']) {
    git(root, 'merge', '-q', '--squash', `repl-run/${name}`)
    git(root, 'commit', '-q', '-m', name)
  }
  writeFileSync(join(at('dirty'), 'new.txt'), 'not saved')

  assert.equal(results(clean(root)).squashed, 'kept: used in the last day')
  assert.equal(results(clean(root, { now: LATER, dry: true })).squashed, 'would remove')
  assert.ok(existsSync(at('squashed')))
  assert.deepEqual(results(clean(root, { now: LATER })), {
    squashed: 'removed',
    open: 'kept: its work is not merged',
    dirty: 'kept: it has unsaved changes',
    fresh: 'kept: nothing was committed in it',
    loose: 'kept: it is on no branch',
  })
  assert.ok(!existsSync(at('squashed')))
  for (const name of ['open', 'dirty', 'fresh', 'loose', 'notes']) assert.ok(existsSync(at(name)), name)
  git(root, 'rev-parse', '--verify', 'repl-run/squashed')
})

const tasks = (status, ...states) => `# yolo: demo\n\ngoal: x\nbase: main\nstatus: ${status}\nnote: none\n\n## Tasks\n\n${states.map((state, i) => `- [${i + 1}] thing ${i + 1} | after: none | state: ${state}`).join('\n')}\n`

function yoloRun(status, ...states) {
  const { dir, root, at } = repo()
  const other = repo()
  const run = at('yolo/demo')
  mkdirSync(run, { recursive: true })
  writeFileSync(join(run, 'tasks.md'), tasks(status, ...states))
  git(other.root, 'worktree', 'add', '-q', '--detach', join(run, 'server'))
  git(other.root, 'worktree', 'add', '-q', '--detach', join(run, 'edited'))
  save(join(run, 'edited'), 'b.txt', 'only here\n')
  branch(root, join(run, 'task-1'), 'task-1')
  mkdirSync(join(run, 'target'))
  writeFileSync(join(run, 'target', 'CACHEDIR.TAG'), 'Signature: 8a477f597d28d172789f06886806bc55\n')
  mkdirSync(join(run, 'task-1.shots'))
  git(dir, 'clone', '-q', 'origin.git', join(run, 'clone'))
  // A link to a real project and to real build output, both of which must survive.
  symlinkSync(other.root, join(run, 'linked'), 'junction')
  const output = join(dir, 'output')
  mkdirSync(output)
  writeFileSync(join(output, 'CACHEDIR.TAG'), 'Signature: 8a477f597d28d172789f06886806bc55\n')
  symlinkSync(output, join(run, 'linked-output'), 'junction')
  return { root, run, other: other.root, output }
}

test('a finished yolo run loses its checkouts and build output, and nothing behind a link', () => {
  const { run, other, output } = yoloRun('done', 'merged #1', 'todo')
  assert.deepEqual(results(cleanRun(run)), {
    server: 'removed',
    edited: 'kept: it has commits that are not on a remote',
    'task-1': 'removed',
    target: 'removed',
  })
  for (const name of ['server', 'task-1', 'target']) assert.ok(!existsSync(join(run, name)), name)
  for (const name of ['edited', 'clone', 'task-1.shots', 'tasks.md', 'linked', 'linked-output']) assert.ok(existsSync(join(run, name)), name)
  assert.ok(existsSync(join(other, 'a.txt')))
  assert.ok(existsSync(join(output, 'CACHEDIR.TAG')))
  assert.doesNotMatch(git(other, 'worktree', 'list'), /server/)
})

test('a run that is not done, or set a task aside, keeps everything', () => {
  for (const states of [['paused', 'merged #1'], ['ready', 'building'], ['done', 'merged #1', 'set aside'], ['done', 'merged #1', 'skipped']]) {
    const { run } = yoloRun(...states)
    assert.deepEqual(cleanRun(run), [], states.join())
    assert.ok(existsSync(join(run, 'server')))
  }
})

test('the loop cleans up when it ends, and clean finds old runs from any worktree', async () => {
  const one = yoloRun('ready', 'merged #1')
  const lines = []
  assert.equal(await runLoop({ file: join(one.run, 'tasks.md'), command: () => assert.fail('no session is needed'), out: line => lines.push(line) }), 0)
  assert.ok(lines.some(line => line.startsWith('removed: ') && line.endsWith('server')), lines.join('\n'))
  assert.ok(!existsSync(join(one.run, 'server')))

  const two = yoloRun('done', 'merged #1')
  assert.deepEqual(clean(two.root), [], 'finished less than a day ago')
  const old = new Date(Date.now() - 2 * 24 * 3600 * 1000)
  utimesSync(join(two.run, 'tasks.md'), old, old)
  assert.equal(results(clean(join(two.run, 'edited', '..', 'task-1'))).server, 'removed')
})

test('the command only looks with --dry-run, and refuses what it does not know', () => {
  const { root, run } = yoloRun('done', 'merged #1')
  const old = new Date(Date.now() - 2 * 24 * 3600 * 1000)
  utimesSync(join(run, 'tasks.md'), old, old)
  const script = join(import.meta.dirname, '..', 'bin', 'install.mjs')
  const go = (...args) => spawnSync(process.execPath, [script, 'clean', ...args], { cwd: root, encoding: 'utf8' })
  assert.match(go('--dry-run').stdout, /^would remove: .*server$/m)
  assert.ok(existsSync(join(run, 'server')))
  assert.equal(go('--force').status, 1)
  assert.ok(existsSync(join(run, 'server')))
  assert.match(go().stdout, /^removed: .*server$/m)
})
