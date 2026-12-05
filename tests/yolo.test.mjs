// tests/yolo.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { COMMANDS, parseTasks, runLoop, shellCheck, summary } from '../bin/yolo.mjs'
import { RUNTIMES } from '../bin/install.mjs'
import { emit } from '../runtimes/core.mjs'
import { MODEL } from './helpers.mjs'

const tasksFile = ({ status = 'ready', deadline = 'none', state = 'todo' } = {}) => `# yolo: demo

goal: build the demo
base: main
deadline: ${deadline}
max tasks: none
status: ${status}
last step: none
note: none

## Tasks

- [1] add the first thing | after: none | state: ${state}
- [2] add the second thing | after: 1 | state: todo
`

function setup(text) {
  const dir = mkdtempSync(join(tmpdir(), 'vibekit-yolo-'))
  const file = join(dir, 'tasks.md')
  writeFileSync(file, text)
  return { dir, file }
}

// A fake runtime: a node script that counts its runs, then runs `then` with the
// tasks file text in `text`. It ignores the prompt.
function fake(dir, file, then) {
  const script = join(dir, 'fake.mjs')
  writeFileSync(script, `
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
const FILE = ${JSON.stringify(file)}
appendFileSync(FILE + '.runs', 'x')
const runs = readFileSync(FILE + '.runs', 'utf8').length
let text = readFileSync(FILE, 'utf8')
${then}
`)
  return () => [process.execPath, [script]]
}

const runsOf = file => (existsSync(file + '.runs') ? readFileSync(file + '.runs', 'utf8').length : 0)

async function loop(file, command, extra = {}) {
  const lines = []
  const code = await runLoop({ file, command, out: line => lines.push(line), ...extra })
  return { code, out: lines.join('\n') }
}

test('parseTasks reads the header and every task field', () => {
  const { header, tasks } = parseTasks(tasksFile({ state: 'pr open #12' }))
  assert.equal(header.status, 'ready')
  assert.equal(header['max tasks'], 'none')
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].state, 'pr open #12')
  assert.equal(tasks[1].after, '1')
  assert.equal(tasks[1].sentence, 'add the second thing')
})

test('runs one session per step until the status is done', async () => {
  const { dir, file } = setup(tasksFile())
  const command = fake(dir, file, `
text = text.replace(/^last step: .*$/m, 'last step: ' + runs)
if (runs === 3) text = text.replace(/^status: .*$/m, 'status: done')
writeFileSync(FILE, text)`)
  const { code } = await loop(file, command)
  assert.equal(code, 0)
  assert.equal(runsOf(file), 3)
})

test('runs no step while tasks.md is in review', async () => {
  const { dir, file } = setup(tasksFile({ status: 'review' }))
  const { code, out } = await loop(file, fake(dir, file, 'process.exit(1)'))
  assert.equal(code, 1)
  assert.equal(runsOf(file), 0)
  assert.match(out, /review/)
})

test('runs no step after the deadline with nothing in flight', async () => {
  const { dir, file } = setup(tasksFile({ deadline: '2000-01-01 00:00' }))
  const { code } = await loop(file, fake(dir, file, 'process.exit(1)'))
  assert.equal(code, 0)
  assert.equal(runsOf(file), 0)
  const { header } = parseTasks(readFileSync(file, 'utf8'))
  assert.equal(header.status, 'done')
  assert.match(header.note, /2 tasks still todo/)
})

test('marks the run done when the deadline stops it after every task merged', async () => {
  const text = tasksFile({ deadline: '2000-01-01 00:00', state: 'merged #12' }).replace('after: 1 | state: todo', 'after: 1 | state: merged #13')
  const { dir, file } = setup(text)
  const { code } = await loop(file, fake(dir, file, 'process.exit(1)'))
  assert.equal(code, 0)
  const { header } = parseTasks(readFileSync(file, 'utf8'))
  assert.equal(header.status, 'done')
  assert.equal(header.note, 'none')
})

test('keeps landing a pull request in flight after the deadline', async () => {
  const { dir, file } = setup(tasksFile({ deadline: '2000-01-01 00:00', state: 'pr open #12' }))
  const command = fake(dir, file, `writeFileSync(FILE, text.replace('pr open #12', 'merged #12').replace(/^status: .*$/m, 'status: done'))`)
  const { code } = await loop(file, command)
  assert.equal(code, 0)
  assert.equal(runsOf(file), 1)
})

test('pauses after three failed steps in a row', async () => {
  const { dir, file } = setup(tasksFile())
  const { code } = await loop(file, fake(dir, file, 'process.exit(1)'))
  assert.equal(code, 1)
  assert.equal(runsOf(file), 3)
  const { header } = parseTasks(readFileSync(file, 'utf8'))
  assert.equal(header.status, 'paused')
  assert.match(header.note, /exited/)
})

test('counts a step that leaves tasks.md unchanged as failed', async () => {
  const { dir, file } = setup(tasksFile())
  const { code } = await loop(file, fake(dir, file, ''))
  assert.equal(code, 1)
  assert.equal(runsOf(file), 3)
  assert.match(parseTasks(readFileSync(file, 'utf8')).header.note, /unchanged/)
})

test('kills a session that passes its time limit', async () => {
  const { dir, file } = setup(tasksFile())
  const { code } = await loop(file, fake(dir, file, 'setInterval(() => {}, 1000)'), { timeoutMs: 300, maxFailures: 1 })
  assert.equal(code, 1)
  assert.equal(runsOf(file), 1)
  assert.match(parseTasks(readFileSync(file, 'utf8')).header.note, /timed out/)
})

test('has one headless command per installer runtime, with the prompt right after -p for Claude Code', () => {
  assert.deepEqual(Object.keys(COMMANDS).sort(), RUNTIMES.map(r => r.id).sort())
  for (const command of Object.values(COMMANDS)) assert.ok(command('PROMPT')[1].includes('PROMPT'))
  assert.deepEqual(COMMANDS.claude('PROMPT')[1].slice(0, 2), ['-p', 'PROMPT'])
  assert.ok(COMMANDS.codex('PROMPT')[1].includes('danger-full-access'))
})

test('shellCheck passes only when the session printed the expected output', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibekit-yolo-'))
  const say = text => {
    const script = join(dir, `say-${text}.mjs`)
    writeFileSync(script, `console.log(${JSON.stringify(text)})`)
    return () => [process.execPath, [script]]
  }
  assert.equal(shellCheck(say('abc123'), 'abc123'), true)
  assert.equal(shellCheck(say('denied'), 'abc123'), false)
})

test('refuses Antigravity when it turns down the shell check, before any step', { skip: process.platform === 'win32' }, () => {
  const bin = mkdtempSync(join(tmpdir(), 'vibekit-agy-'))
  writeFileSync(join(bin, 'agy'), '#!/bin/sh\necho "shell command denied"\n')
  chmodSync(join(bin, 'agy'), 0o755)
  const { dir, file } = setup(tasksFile())
  const result = spawnSync(process.execPath, ['bin/yolo.mjs', '--runtime', 'agy', '--dir', dir], {
    encoding: 'utf8',
    env: { ...process.env, PATH: bin + delimiter + process.env.PATH },
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Antigravity/)
  assert.equal(readFileSync(file, 'utf8'), tasksFile())
})

test('the summary lists cleanup only for set-aside tasks', () => {
  const text = tasksFile({ state: 'merged #12 | pr: https://example.test/pr/12' })
    .replace('after: 1 | state: todo', 'after: 1 | state: set aside | note: red after 3 rounds')
  const out = summary(parseTasks(text), 'status is done', join('runs', 'demo', 'tasks.md'))
  assert.match(out, /https:\/\/example\.test\/pr\/12/)
  assert.match(out, /git branch -D yolo\/demo-task-2/)
  assert.doesNotMatch(out, /yolo\/demo-task-1/)
})

test('package.json ships the loop', () => {
  assert.ok(JSON.parse(emit(MODEL)['package.json']).files.includes('bin/yolo.mjs'))
})

test('passes extra arguments to every runtime, before --allowedTools for Claude Code', () => {
  for (const command of Object.values(COMMANDS)) {
    const args = command('PROMPT', ['--model', 'cheap'])[1]
    assert.ok(args.includes('--model') && args.includes('cheap'))
    assert.ok(args.includes('PROMPT'))
  }
  const claude = COMMANDS.claude('PROMPT', ['--model', 'cheap'])[1]
  assert.ok(claude.indexOf('--model') < claude.indexOf('--allowedTools'))
})

test('the loop hands arguments after -- to the runtime', { skip: process.platform === 'win32' }, () => {
  // The fake agy passes the shell check only when it received --model cheap,
  // then leaves tasks.md unchanged, so the loop pauses after its failed steps.
  const bin = mkdtempSync(join(tmpdir(), 'vibekit-agy-'))
  writeFileSync(join(bin, 'agy'), '#!/bin/sh\ncase "$*" in *"--model cheap"*) git rev-parse HEAD ;; esac\n')
  chmodSync(join(bin, 'agy'), 0o755)
  const { dir, file } = setup(tasksFile())
  const result = spawnSync(process.execPath, ['bin/yolo.mjs', '--runtime', 'agy', '--dir', dir, '--timeout-minutes', '1', '--', '--model', 'cheap'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: bin + delimiter + process.env.PATH },
  })
  assert.doesNotMatch(result.stderr, /Antigravity/)
  assert.equal(parseTasks(readFileSync(file, 'utf8')).header.status, 'paused')
})
