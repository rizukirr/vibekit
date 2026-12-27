// tests/yolo.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { COMMANDS, buildable, localStamp, parseDeadline, parseResult, parseTasks, runLoop, setTask, shellCheck, skipBlocked, slots, summary } from '../bin/yolo.mjs'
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

test('counts a landing step that leaves tasks.md unchanged as failed', async () => {
  const { dir, file } = setup(tasksFile({ state: 'pr open #12' }))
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
    env: { ...process.env, HOME: bin, PATH: bin + delimiter + process.env.PATH },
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
  assert.ok(JSON.parse(emit(MODEL)['package.json']).files.includes('bin/room.mjs'))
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
  // It runs in a throwaway repository, because the real loop fetches and adds worktrees.
  const repo = mkdtempSync(join(tmpdir(), 'vibekit-repo-'))
  spawnSync('git', ['init', '-q', '-b', 'main', repo])
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', 'commit', '-q', '--allow-empty', '-m', 'base'], { cwd: repo })
  const { dir, file } = setup(tasksFile({ state: 'pr open #12' }))
  const result = spawnSync(process.execPath, [resolve('bin/yolo.mjs'), '--runtime', 'agy', '--dir', dir, '--timeout-minutes', '1', '--', '--model', 'cheap'], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, HOME: bin, PATH: bin + delimiter + process.env.PATH },
  })
  assert.doesNotMatch(result.stderr, /Antigravity/)
  assert.equal(parseTasks(readFileSync(file, 'utf8')).header.status, 'paused')
})

// A fake runtime that tells the two kinds of session apart by the prompt. A build
// logs when it starts and ends, then runs `build` with its task number in `n`. A
// landing step merges the lowest task that is ready to land.
function crew(dir, file, build, land = '') {
  const script = join(dir, 'crew.mjs')
  writeFileSync(script, `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
const FILE = ${JSON.stringify(file)}
const DIR = ${JSON.stringify(dir)}
const log = line => appendFileSync(DIR + '/crew.log', line + '\\n')
const sleep = ms => new Promise(done => setTimeout(done, ms))
const task = process.argv[2].match(/build mode for task (\\d+)/)
const result = text => writeFileSync(DIR + '/task-' + n + '.result.md', text)
const n = task && Number(task[1])
if (task) {
  log('start ' + n)
  ${build}
  log('end ' + n)
} else {
  ${land}
  const text = readFileSync(FILE, 'utf8')
  log('land')
  writeFileSync(FILE, text.replace(/state: (?:pr open #(\\d+)|built)/, (_, pr) => 'state: merged #' + (pr ?? 'x')))
}
`)
  return prompt => [process.execPath, [script, prompt]]
}
const crewLog = dir => readFileSync(join(dir, 'crew.log'), 'utf8').trim().split('\n')
const many = (...afters) => tasksFile().replace(/- \[1\][\s\S]*$/, '') + afters.map((after, i) => `- [${i + 1}] thing ${i + 1} | after: ${after} | state: todo\n`).join('')
const GB = 2 ** 30
const idle = { cores: 16, load: 0, freeMem: 32 * GB, totalMem: 40 * GB, freeDisk: 500 * GB, totalDisk: 1000 * GB }
const roomy = () => idle
const statesOf = file => parseTasks(readFileSync(file, 'utf8')).tasks.map(task => task.state)

test('builds independent tasks at the same time and loses no result', async () => {
  const { dir, file } = setup(many('none', 'none', 'none'))
  // Each build waits until all three have started, so the test hangs into the time limit unless they overlap.
  const command = crew(dir, file, `
while (readFileSync(DIR + '/crew.log', 'utf8').split('start').length < 4) await sleep(20)
result('state: pr open #' + n + '\\npr: https://example.test/' + n + '\\nprogress: built')`)
  const { code } = await loop(file, command, { measure: roomy, timeoutMs: 20_000 })
  assert.equal(code, 0)
  assert.deepEqual(statesOf(file), ['merged #1', 'merged #2', 'merged #3'])
  assert.equal(parseTasks(readFileSync(file, 'utf8')).header.status, 'done')
  assert.equal(readFileSync(join(dir, 'progress.md'), 'utf8').trim().split('\n').length, 3)
})

test('starts a waiting task only after the one it waits for has landed', async () => {
  const { dir, file } = setup(many('none', '1'))
  const { code } = await loop(file, crew(dir, file, `result('state: built')`), { measure: roomy })
  assert.equal(code, 0)
  assert.deepEqual(crewLog(dir), ['start 1', 'end 1', 'land', 'start 2', 'end 2', 'land'])
})

test('builds one at a time when the machine has room for one', async () => {
  const { dir, file } = setup(many('none', 'none'))
  await loop(file, crew(dir, file, `await sleep(50); result('state: built')`), { measure: () => ({ ...idle, load: 16 }) })
  const log = crewLog(dir).filter(line => line !== 'land')
  assert.deepEqual(log, ['start 1', 'end 1', 'start 2', 'end 2'])
})

test('a result that arrives while a landing step runs is kept', async () => {
  const { dir, file } = setup(many('none', 'none'))
  // Task 2 ends in the middle of the landing step for task 1.
  const command = crew(dir, file, `if (n === 2) while (!existsSync(DIR + '/landing')) await sleep(10)
result('state: built')`, `writeFileSync(DIR + '/landing', ''); await sleep(300)`)
  const { code } = await loop(file, command, { measure: roomy, timeoutMs: 20_000 })
  assert.equal(code, 0)
  assert.deepEqual(statesOf(file), ['merged #x', 'merged #x'])
})

test('sets a task aside when only that task keeps failing, and skips what waits on it', async () => {
  const { dir, file } = setup(many('none', 'none', '1'))
  const command = crew(dir, file, `if (n === 1) process.exit(1); result('state: built')`)
  // Room for one: task 2 succeeds between the two failures of task 1.
  const { code } = await loop(file, command, { measure: () => ({ ...idle, load: 16 }), maxFailures: 2 })
  assert.equal(code, 0)
  assert.deepEqual(statesOf(file), ['set aside', 'merged #x', 'skipped'])
})

test('a pause from one build lets the others finish, then stops the run', async () => {
  const { dir, file } = setup(many('none', 'none', '1'))
  const command = crew(dir, file, `if (n === 1) result('pause: gh is not logged in, run gh auth login')
else { await sleep(200); result('state: built') }`)
  const { code } = await loop(file, command, { measure: roomy })
  assert.equal(code, 1)
  const { header } = parseTasks(readFileSync(file, 'utf8'))
  assert.equal(header.status, 'paused')
  assert.match(header.note, /gh auth login/)
  assert.deepEqual(statesOf(file), ['building', 'built', 'todo'])
})

test('pauses with the reason when a worktree cannot be made', async () => {
  const { dir, file } = setup(many('none'))
  const { code } = await loop(file, crew(dir, file, ''), { measure: roomy, prepare: () => { throw new Error('no origin') } })
  assert.equal(code, 1)
  assert.match(parseTasks(readFileSync(file, 'utf8')).header.note, /no origin/)
})

test('max tasks and the deadline stop new tasks but not one already started', () => {
  const now = new Date()
  const picks = text => buildable(parseTasks(text), new Map(), now).map(task => task.n)
  const text = many('none', 'none', 'none')
  assert.deepEqual(picks(text), [1, 2, 3])
  assert.deepEqual(picks(text.replace('max tasks: none', 'max tasks: 2')), [1, 2])
  const begun = setTask(text, 2, { state: 'building' })
  assert.deepEqual(picks(begun.replace('max tasks: none', 'max tasks: 1')), [2])
  assert.deepEqual(picks(begun.replace('deadline: none', 'deadline: 2000-01-01 00:00')), [2])
})

test('the room follows the machine, with no fixed maximum and 3 when it cannot be measured', () => {
  assert.equal(slots(idle), 8)
  assert.equal(slots({ ...idle, cores: 64, freeMem: 200 * GB, totalMem: 256 * GB }), 32)
  assert.equal(slots({ ...idle, load: 11 }), 2)
  assert.equal(slots({ ...idle, freeMem: 6 * GB }), 2)
  assert.equal(slots({ ...idle, freeDisk: 25 * GB }), 2)
  assert.equal(slots({ ...idle, load: null }), 3)
  assert.equal(slots({ ...idle, load: null }, 2), 1)
  assert.equal(slots({ ...idle, load: 16 }), 1, 'a busy machine still makes progress')
  assert.equal(slots({ ...idle, load: 16 }, 1), 0)
  assert.equal(slots(idle, 5, 5), 3, 'sessions too new to measure keep their share')
})

test('a result needs a known state or a pause, and a field cannot break the task line', () => {
  assert.equal(parseResult('state: probably fine'), null)
  assert.equal(parseResult(''), null)
  assert.equal(parseResult('state: pr open #4\npr: x').state, 'pr open #4')
  const text = setTask(many('none'), 1, { state: 'set aside', note: 'a | b\nc' })
  assert.equal(parseTasks(text).tasks[0].note, 'a / b c')
})

test('skipping follows a chain of waiting tasks', () => {
  const text = setTask(many('none', '1', '2', 'none'), 1, { state: 'set aside' })
  assert.deepEqual(parseTasks(skipBlocked(text)).tasks.map(task => task.state), ['set aside', 'skipped', 'skipped', 'todo'])
})

test('the real command builds each task in its own worktree off the base branch', { skip: process.platform === 'win32' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'vibekit-e2e-'))
  const repo = join(root, 'repo')
  const git = (cwd, ...args) => {
    const done = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], { cwd, encoding: 'utf8' })
    assert.equal(done.status, 0, done.stderr)
    return done.stdout.trim()
  }
  git(root, 'init', '-q', '--bare', '-b', 'main', 'origin.git')
  git(root, 'clone', '-q', 'origin.git', 'repo')
  git(repo, 'switch', '-q', '-C', 'main')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'base')
  git(repo, 'push', '-q', 'origin', 'main')
  const { dir, file } = setup(many('none', 'none'))
  writeFileSync(join(root, 'agy'), `#!/bin/sh
case "$*" in
  *"rev-parse HEAD"*) git rev-parse HEAD ;;
  *"build mode for task"*)
    n=$(echo "$*" | sed 's/.*build mode for task \\([0-9]*\\).*/\\1/')
    git -C '${dir}'/task-$n rev-parse --abbrev-ref HEAD > '${dir}'/branch-$n
    echo "$*" > '${root}'/prompt-$n
    cp '${root}/.vibekit/yolo.room' '${root}'/room-$n
    echo 'state: built' > '${dir}'/task-$n.result.md ;;
  *) cp '${root}/.vibekit/yolo.room' '${root}/room-land'
    sed 's/state: built/state: merged abc1234/' '${file}' > '${file}.new' && mv '${file}.new' '${file}' ;;
esac
`)
  chmodSync(join(root, 'agy'), 0o755)
  const result = spawnSync(process.execPath, [resolve('bin/yolo.mjs'), '--runtime', 'agy', '--dir', dir, '--timeout-minutes', '1'], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, HOME: root, PATH: root + delimiter + process.env.PATH },
  })
  assert.equal(result.status, 0, result.stdout + result.stderr + readFileSync(file, 'utf8'))
  assert.deepEqual(statesOf(file), ['merged abc1234', 'merged abc1234'])
  const topic = dir.split('/').pop()
  for (const label of ['1', '2', 'land']) {
    assert.ok(readFileSync(join(root, `room-${label}`), 'utf8').includes(` agy-repo-${topic}-${label} @ `), `${label} joined the room`)
  }
  assert.ok(!existsSync(join(root, '.vibekit', 'yolo.room')), 'the run leaves no room behind')
  assert.match(readFileSync(join(root, 'prompt-1'), 'utf8'), /hardware-care skill.* name in the room is agy-repo-.*-1, and the room command is: node .*room\.mjs/)
  for (const n of [1, 2]) assert.equal(readFileSync(join(dir, `branch-${n}`), 'utf8').trim(), `yolo/${topic}-task-${n}`)
})

test('the loop stamps local time, the same clock the deadline uses', () => {
  const stamp = '2026-12-05 04:08'
  assert.equal(localStamp(parseDeadline(stamp)), stamp)
})
