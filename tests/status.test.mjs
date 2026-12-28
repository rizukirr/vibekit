// tests/status.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pickRun, render } from '../bin/status.mjs'
import { parseTasks } from '../bin/yolo.mjs'
import { emit } from '../runtimes/core.mjs'
import { MODEL } from './helpers.mjs'

const file = (status = 'ready') => `# yolo: demo

goal: build the demo
base: main
mode: normal
status: ${status}
note: gh is not logged in

## Tasks

- [1] first | after: none | state: merged #11
- [2] second | after: 1 | state: pr open #12 | pr: https://example.com/12
- [3] third | after: none | state: building
- [4] fourth | after: 1, 3 | state: todo
- [5] fifth | after: 1 | state: todo
- [6] sixth | after: none | state: set aside | note: the check failed
`

test('every task shows once, under what is happening to it', () => {
  const text = render(parseTasks(file()), { topic: 'demo', last: 'land 1: merged' })
  assert.equal(text, `yolo: demo (ready, normal mode)
[#####.........................] 1 of 6 done, 2 working, 2 to do, 1 set aside
last: land 1: merged

Working
[~]  2 second: pr open #12
[~]  3 third: building

Set aside
[-]  6 sixth: set aside, the check failed

To do
[ ]  4 fourth: after 3
[ ]  5 fifth: can start

Done
[x]  1 first: merged #11`)
})

test('a paused run says why', () => {
  assert.match(render(parseTasks(file('paused')), { topic: 'demo' }), /^paused: gh is not logged in$/m)
})

test('it says how the full tests at the end went', () => {
  const text = render(parseTasks(file().replace('note:', 'full check: running\nnote:')), { topic: 'demo' })
  assert.match(text, /^full tests: running$/m)
})

test('a small window never wraps or scrolls, and text cannot send terminal codes', () => {
  const long = file().replace('third', `\x1b[2J${'long '.repeat(80)}`)
  const lines = render(parseTasks(long), { topic: 'demo', columns: 40, rows: 8 }).split('\n')
  assert.equal(lines.length, 8)
  assert.ok(lines.every(line => line.length <= 40), lines.join('\n'))
  assert.ok(!lines.join('').includes('\x1b'))
})

test('the running run is picked, then the latest', () => {
  const root = mkdtempSync(join(tmpdir(), 'vibekit-status-'))
  const add = (name, status, time) => {
    mkdirSync(join(root, name))
    writeFileSync(join(root, name, 'tasks.md'), file(status))
    utimesSync(join(root, name, 'tasks.md'), time, time)
  }
  assert.throws(() => pickRun(root), /no yolo run/)
  add('old', 'done', 1000)
  add('new', 'done', 3000)
  assert.equal(pickRun(root), join(root, 'new'))
  add('live', 'ready', 2000)
  assert.equal(pickRun(root), join(root, 'live'))
})

test('the vibekit command prints it once when nobody is at a terminal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibekit-status-'))
  writeFileSync(join(dir, 'tasks.md'), file())
  const result = spawnSync(process.execPath, ['bin/install.mjs', 'status', '--dir', dir], { encoding: 'utf8', timeout: 30_000 })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /1 of 6 done, 2 working, 2 to do/)
})

test('the package ships it', () => {
  assert.ok(JSON.parse(emit(MODEL)['package.json']).files.includes('bin/status.mjs'))
})
