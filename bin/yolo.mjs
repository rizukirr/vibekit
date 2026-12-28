#!/usr/bin/env node
// bin/yolo.mjs
// The unattended loop behind the yolo skill. Every task is built by its own fresh
// headless session, independent tasks at the same time, and one session at a time
// lands what they finished. The deadline, the task limit, the failure stop and the
// session time limit live here, so an agent that misreads the file cannot run past
// them.
//
// tasks.md has one writer at any moment: the landing session while it runs, this
// loop otherwise. A building session writes only its own result file, and the loop
// copies that into tasks.md.
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, closeSync, existsSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { availableParallelism, cpus, freemem, loadavg, totalmem } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { cleanRun, report } from './clean.mjs'
import { diskToKeep, join as joinRoom, keep, leave as leaveRoom } from './room.mjs'

// The prompt goes right after -p: Claude Code's --allowedTools reads every
// argument after it as one more tool name. Codex needs its sandbox off because
// the default one makes .git read-only.
export const COMMANDS = {
  claude: (prompt, extra = []) => ['claude', ['-p', prompt, ...extra, '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash', 'Agent', 'Skill']],
  codex: (prompt, extra = []) => ['codex', ['exec', '-s', 'danger-full-access', ...extra, prompt]],
  opencode: (prompt, extra = []) => ['opencode', ['run', ...extra, prompt]],
  agy: (prompt, extra = []) => ['agy', ['-p', prompt, ...extra]],
  pi: (prompt, extra = []) => ['pi', ['-p', prompt, ...extra]],
}

// Windows runtimes ship as .cmd shims, which Node only starts through a shell.
// vibekit: quoting covers spaces only, enough for these prompts, which hold no double quotes. Escape cmd.exe metacharacters if a prompt ever carries one.
function launch(cmd, args) {
  if (process.platform !== 'win32') return [cmd, args, {}]
  return [[cmd, ...args.map(arg => (/\s/.test(arg) ? `"${arg}"` : arg))].join(' '), [], { shell: true }]
}

export function parseTasks(text) {
  const header = {}
  const tasks = []
  for (const line of text.split(/\r?\n/)) {
    const task = line.match(/^- \[(\d+)\] (.*)$/)
    if (task) {
      const [sentence, ...fields] = task[2].split(' | ')
      const entry = { n: Number(task[1]), sentence: sentence.trim() }
      for (const field of fields) {
        const at = field.indexOf(':')
        if (at > 0) entry[field.slice(0, at).trim()] = field.slice(at + 1).trim()
      }
      tasks.push(entry)
    } else if (tasks.length === 0) {
      const field = line.match(/^([a-z][a-z ]*): (.*)$/)
      if (field) header[field[1]] = field[2].trim()
    }
  }
  return { header, tasks }
}

export function parseDeadline(value = 'none') {
  if (value === 'none') return null
  const date = new Date(value.replace(' ', 'T'))
  if (Number.isNaN(date.getTime())) throw new Error(`deadline is not a time: ${value}`)
  return date
}

// Local time, because the deadline and the lines the sessions write are local too.
export function localStamp(date) {
  const two = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`
}

const landable = task => task.state === 'built' || (task.state ?? '').startsWith('pr open')
const inFlight = task => task.state === 'building' || landable(task)

// Returns null when the loop should run a step, or the reason it stops.
export function stopReason({ header, tasks }, now) {
  if (header.status === 'review') return 'tasks.md is still in review: reply go in the yolo session first'
  if (header.status === 'done' || header.status === 'paused') return `status is ${header.status}`
  if (header.status !== 'ready') return `unknown status: ${header.status}`
  const deadline = parseDeadline(header.deadline)
  if (deadline && now >= deadline && !tasks.some(inFlight)) return 'the deadline passed with nothing in flight'
  return null
}

export function setHeader(text, key, value) {
  const line = new RegExp(`^${key}: .*$`, 'm')
  if (line.test(text)) return text.replace(line, () => `${key}: ${value}`)
  return text.replace(/^status: .*$/m, status => `${status}\n${key}: ${value}`)
}

// A field value never holds the separator or a line break, or the line stops parsing.
const oneLine = value => String(value).replace(/\s+/g, ' ').replace(/ \| /g, ' / ').trim()

export function setTask(text, n, fields) {
  return text.replace(new RegExp(`^- \\[${n}\\] .*$`, 'm'), line => {
    const { sentence, n: _, ...old } = parseTasks(line).tasks[0]
    return [`- [${n}] ${sentence}`, ...Object.entries({ ...old, ...fields }).map(([key, value]) => `${key}: ${oneLine(value)}`)].join(' | ')
  })
}

export const needs = task => (task.after ?? 'none').split(',').map(Number).filter(Number.isInteger)

// A task that waits on one that will never land can never be built.
export function skipBlocked(text) {
  for (;;) {
    const { tasks } = parseTasks(text)
    const lost = new Set(tasks.filter(task => ['set aside', 'skipped'].includes(task.state)).map(task => task.n))
    const task = tasks.find(task => task.state === 'todo' && needs(task).some(n => lost.has(n)))
    if (!task) return text
    text = setTask(text, task.n, { state: 'skipped', note: `waits on task ${needs(task).find(n => lost.has(n))}, which did not land` })
  }
}

// Tasks to start now, best first. A task left in building by a session that died
// comes after the new ones, so one bad task cannot use up the failure limit while
// others could run. Neither limit stops it: it already counts as started.
export function buildable({ header, tasks }, running, now) {
  const landed = new Set(tasks.filter(task => (task.state ?? '').startsWith('merged')).map(task => task.n))
  const again = tasks.filter(task => task.state === 'building' && !running.has(task.n))
  const deadline = parseDeadline(header.deadline)
  if (deadline && now >= deadline) return again
  const max = Number(header['max tasks'] ?? 'none')
  const started = tasks.filter(task => !['todo', 'skipped'].includes(task.state)).length
  const left = Number.isNaN(max) ? Infinity : Math.max(0, max - started)
  const fresh = tasks.filter(task => task.state === 'todo' && needs(task).every(n => landed.has(n)))
  return [...fresh.slice(0, left), ...again]
}

const GB = 2 ** 30
const CORES_EACH = 2
const GB_EACH = 2
const DEFAULT_SLOTS = 3

export function measureMachine(dir) {
  const disk = statfsSync(dir)
  return {
    cores: Math.min(availableParallelism(), cpus().length - keep(cpus().length).length),
    // Windows always reports a load of 0, which says nothing about how busy it is.
    load: process.platform === 'win32' ? null : loadavg()[0],
    // vibekit: macOS leaves reclaimable memory out of freemem, so it would always look full. Read vm_stat if the default of 3 is too few there.
    freeMem: process.platform === 'darwin' ? null : freemem(),
    totalMem: totalmem(),
    freeDisk: disk.bavail * disk.bsize,
    totalDisk: disk.blocks * disk.bsize,
  }
}

// How many more sessions the machine has room for. There is no fixed maximum: the
// default only applies when the processor or the memory cannot be measured.
// `running` sessions keep their share even while they wait for the model, and
// `fresh` ones have not shown up in the measurements yet.
// vibekit: flat 2 cores, 2 GB of memory and 2 GB of disk for each session. Measure a finished build if projects turn out heavier.
export function slots(machine, running = 0, fresh = 0) {
  const { cores, load, freeMem, totalMem, freeDisk, totalDisk } = machine
  const each = GB_EACH * GB
  const room = [(freeDisk - diskToKeep(totalDisk / GB) * GB - fresh * each) / each]
  if (load !== null) room.push((cores - Math.max(load + fresh * CORES_EACH, running * CORES_EACH)) / CORES_EACH)
  if (freeMem !== null) room.push((Math.min(freeMem - fresh * each, totalMem - running * each) * 0.75) / each)
  if (load === null || freeMem === null) room.push(DEFAULT_SLOTS - running)
  return Math.max(running === 0 ? 1 : 0, Math.floor(Math.min(...room)))
}

export function summary({ tasks }, reason, file) {
  const dir = dirname(file)
  const topic = basename(dir)
  const lines = [`yolo stopped: ${reason}`, '']
  for (const task of tasks) {
    const extra = [task.pr, task.note].filter(value => value && value !== 'none').join(', ')
    lines.push(`  ${task.n}. ${task.sentence}: ${task.state}${extra ? ` (${extra})` : ''}`)
  }
  const kept = tasks.filter(task => (task.state ?? '').startsWith('set aside'))
  if (kept.length > 0) {
    lines.push('', '# Cleanup: copy and paste once you are done with the set-aside tasks')
    for (const task of kept) lines.push(`git worktree remove ${join(dir, `task-${task.n}`)}`, `git branch -D yolo/${topic}-task-${task.n}`)
  }
  return lines.join('\n')
}

export function shellCheck(command, expected) {
  const [cmd, args] = command('Run the shell command git rev-parse HEAD and print exactly what it printed.')
  const [file, argv, options] = launch(cmd, args)
  const result = spawnSync(file, argv, { ...options, encoding: 'utf8', timeout: 10 * 60_000 })
  return (result.stdout ?? '').includes(expected)
}

function runStep(command, prompt, timeoutMs, logPath) {
  const [cmd, args] = command(prompt)
  const [file, argv, options] = launch(cmd, args)
  const fd = openSync(logPath, 'a')
  return new Promise(done => {
    let settled = false
    let timedOut = false
    const child = spawn(file, argv, { ...options, stdio: ['ignore', fd, fd] })
    // vibekit: on Windows this kills the shell, not the runtime under it. Kill the process tree if hung sessions show up there.
    const timer = setTimeout(() => { timedOut = true; child.kill() }, timeoutMs)
    const finish = code => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      closeSync(fd)
      done({ code, timedOut })
    }
    child.on('error', () => finish(-1))
    child.on('close', code => finish(code))
  })
}

const RESULT = /^(pr open #\d+|built|set aside)$/

export function parseResult(text) {
  const result = {}
  for (const line of text.split(/\r?\n/)) {
    const field = line.match(/^(state|pr|note|progress|pause): (.*)$/)
    if (field) result[field[1]] = field[2].trim()
  }
  return result.pause || RESULT.test(result.state ?? '') ? result : null
}

const git = (...args) => spawnSync('git', args, { encoding: 'utf8' })

// Worktrees are made here, one after another: git locks the repository's config
// while it adds one, so sessions doing it at the same time would fail at random.
export function addWorktree(task, header, dir) {
  const path = join(resolve(dir), `task-${task.n}`)
  if (existsSync(path)) return
  const branch = `yolo/${basename(resolve(dir))}-task-${task.n}`
  const fetched = git('fetch', 'origin')
  if (fetched.status !== 0) throw new Error(`git fetch failed: ${fetched.stderr}`)
  const added = git('worktree', 'add', '--no-track', '-b', branch, path, `origin/${header.base}`)
  if (added.status !== 0 && git('worktree', 'add', path, branch).status !== 0) throw new Error(`git worktree add failed: ${added.stderr}`)
}

const ROOM = fileURLToPath(new URL('./room.mjs', import.meta.url))

// Puts a session in the room every yolo run on this computer shares. The loop
// does it, so no session can forget to join or to leave. A room that cannot be
// written never stops the run.
export function attendRoom(runtime, topic) {
  return label => {
    const name = [runtime, basename(process.cwd()), topic, label].join('-').replace(/[^\w.-]+/g, '-')
    try {
      joinRoom(name, process.cwd())
    } catch {
      return { prompt: '', leave() {} }
    }
    return {
      prompt: ` Invoke the vibekit hardware-care skill as well. Your name in the room is ${name}, and the room command is: node ${/\s/.test(ROOM) ? `'${ROOM}'` : ROOM}`,
      leave() {
        try { leaveRoom(name) } catch { /* it stops counting on its own */ }
      },
    }
  }
}

export async function runLoop({ file, command, attend = () => ({ prompt: '', leave() {} }), prepare = () => {}, measure = measureMachine, now = () => new Date(), timeoutMs = 120 * 60_000, maxFailures = 3, out = console.log }) {
  const dir = dirname(file)
  const at = name => join(dir, name)
  const landPrompt = `Invoke the vibekit yolo skill in step mode. The tasks file is ${resolve(file)}. Do exactly one step, update the tasks file, and exit. Never wait for a person.`
  const buildPrompt = n => `Invoke the vibekit yolo skill in build mode for task ${n}. The tasks file is ${resolve(file)}. Read it and never write it. Build only this task, write ${resolve(at(`task-${n}.result.md`))}, and exit. Never wait for a person.`
  const running = new Map()
  const finished = []
  const tries = new Map()
  let failures = 0

  const failed = (text, why, log) => {
    failures += 1
    out(`step failed: ${why}`)
    if (failures < maxFailures) return text
    return setHeader(setHeader(text, 'status', 'paused'), 'note', oneLine(`the loop stopped after ${maxFailures} failed steps in a row, the last because ${why}. Read ${log} first.`))
  }
  const whyFailed = ({ code, timedOut }, otherwise) => (timedOut ? 'the session timed out' : code !== 0 ? `the session exited with ${code}` : otherwise)

  const build = task => {
    const result = at(`task-${task.n}.result.md`)
    rmSync(result, { force: true })
    const seat = attend(task.n)
    const session = runStep(command, buildPrompt(task.n) + seat.prompt, timeoutMs, at(`task-${task.n}.log`)).then(outcome => {
      seat.leave()
      running.delete(task.n)
      finished.push({ n: task.n, outcome, result: existsSync(result) ? parseResult(readFileSync(result, 'utf8')) : null })
    })
    running.set(task.n, { session, since: Date.now() })
  }
  const nextFinished = async () => {
    if (finished.length === 0) await Promise.race([...running.values()].map(entry => entry.session))
  }

  const record = (text, { n, outcome, result }) => {
    const stamp = localStamp(now())
    if (result) {
      failures = 0
      const { pause, progress, ...fields } = result
      appendFileSync(at('progress.md'), `${stamp} build ${n}: ${oneLine(progress ?? pause ?? result.state)}\n`)
      text = setHeader(text, 'last step', `${stamp} build ${n}`)
      if (pause) return setHeader(setHeader(text, 'status', 'paused'), 'note', oneLine(pause))
      return setTask(text, n, fields)
    }
    const why = `task ${n}: ${whyFailed(outcome, 'the session left no result')}`
    tries.set(n, (tries.get(n) ?? 0) + 1)
    appendFileSync(at('progress.md'), `${stamp} build ${n}: failed, ${why}\n`)
    text = failed(text, why, at(`task-${n}.log`))
    // Other tasks kept succeeding in between, so the trouble is this task and not the run.
    if (tries.get(n) >= maxFailures && failures < maxFailures) return setTask(text, n, { state: 'set aside', note: `${why}, ${maxFailures} times` })
    return text
  }

  for (;;) {
    const before = readFileSync(file, 'utf8')
    let text = before
    for (const entry of finished.splice(0)) text = record(text, entry)
    text = skipBlocked(text)
    if (text !== before) writeFileSync(file, text)

    const parsed = parseTasks(text)
    let reason = stopReason(parsed, now())
    if (reason && running.size > 0) {
      await nextFinished()
      continue
    }
    const ready = reason ? [] : buildable(parsed, running, now())
    if (!reason && ready.length === 0 && running.size === 0 && !parsed.tasks.some(landable)) reason = 'nothing is left to build or land'
    if (reason) {
      const ended = parsed.header.status === 'ready'
      if (ended) {
        const left = parsed.tasks.filter(task => task.state === 'todo').length
        text = setHeader(text, 'status', 'done')
        if (left > 0) text = setHeader(text, 'note', `${reason.startsWith('the deadline') ? 'the deadline' : 'a limit'} stopped the run with ${left} tasks still todo`)
        writeFileSync(file, text)
      }
      out(summary(parsed, reason, file))
      // No session runs any more, so nothing here is in use.
      try {
        for (const line of report(cleanRun(dir))) out(line)
      } catch (error) {
        out(`cleanup failed: ${error.message}`)
      }
      return parsed.header.status === 'done' || ended ? 0 : 1
    }

    if (ready.length > 0) {
      const fresh = [...running.values()].filter(entry => Date.now() - entry.since < 60_000).length
      const batch = ready.slice(0, slots(measure(dir), running.size, fresh))
      if (batch.length > 0) out(`building ${batch.map(task => task.n).join(', ')}: ${batch.length} of ${ready.length} ready, ${running.size} already running`)
      let stuck = false
      for (const task of batch) {
        try {
          prepare(task, parsed.header, dir)
        } catch (error) {
          text = setHeader(setHeader(text, 'status', 'paused'), 'note', oneLine(`task ${task.n} has no worktree: ${error.message}`))
          stuck = true
          break
        }
        text = setTask(text, task.n, { state: 'building' })
        // Saved before the session starts, so it never reads its own task as todo.
        writeFileSync(file, text)
        build(task)
      }
      if (stuck) {
        writeFileSync(file, text)
        continue
      }
    }

    // vibekit: a landing session that waits for CI also holds back new builds until it exits. Give it its own result file if that leaves the machine idle for long.
    if (parsed.tasks.some(landable)) {
      const seat = attend('land')
      const outcome = await runStep(command, landPrompt + seat.prompt, timeoutMs, at('steps.log'))
      seat.leave()
      const after = readFileSync(file, 'utf8')
      if (outcome.code === 0 && !outcome.timedOut && after !== text) failures = 0
      else writeFileSync(file, failed(after, whyFailed(outcome, 'the session left tasks.md unchanged'), at('steps.log')))
      continue
    }
    await nextFinished()
  }
}

const HELP = `Usage: npx @rizukirr/vibekit yolo --runtime <id> [--dir <path>] [--timeout-minutes <n>] [-- <runtime arguments>]

Runs a yolo task list while you are away, until it is done or paused. Each task gets a fresh agent session, and independent tasks run at the same time, as many as the free processor, memory and disk allow. Four processor threads stay free for you, or half on a small computer. Choose which with: npx @rizukirr/vibekit room keep 4,5,14,15

  -r, --runtime <id>         one of: ${Object.keys(COMMANDS).join(', ')}
  -d, --dir <path>           the run's directory, holding tasks.md. Defaults to the only one under .vibe-worktrees/yolo
      --timeout-minutes <n>  the time limit for one session, 120 by default
  -h, --help                 show this help
  -- <arguments>             passed to every runtime session, like -- --model sonnet
`

function onlyRun() {
  const root = join('.vibe-worktrees', 'yolo')
  const runs = existsSync(root)
    ? readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => join(root, entry.name))
    : []
  if (runs.length !== 1) throw new Error(`found ${runs.length} runs under ${root}: pass --dir`)
  return runs[0]
}

export async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      runtime: { type: 'string', short: 'r' },
      dir: { type: 'string', short: 'd' },
      'timeout-minutes': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) return void process.stdout.write(HELP)
  const pick = COMMANDS[values.runtime]
  if (!pick) throw new Error(`--runtime must be one of: ${Object.keys(COMMANDS).join(', ')}`)
  const command = prompt => pick(prompt, positionals)
  const file = join(values.dir ?? onlyRun(), 'tasks.md')
  if (!existsSync(file)) throw new Error(`no tasks.md at ${file}`)
  const minutes = Number(values['timeout-minutes'] ?? 120)
  if (!(minutes > 0)) throw new Error('--timeout-minutes must be a positive number')
  if (values.runtime === 'agy') {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
    if (!shellCheck(command, head)) {
      throw new Error('Antigravity turned down a shell command in headless mode, so yolo cannot run there: every step needs git and gh. Pick another runtime.')
    }
  }
  return runLoop({ file, command, attend: attendRoom(values.runtime, basename(resolve(dirname(file)))), prepare: addWorktree, timeoutMs: minutes * 60_000 })
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code ?? 0 }, error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
