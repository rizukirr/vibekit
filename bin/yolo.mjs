#!/usr/bin/env node
// bin/yolo.mjs
// The unattended loop behind the yolo skill. It starts one fresh headless session
// per step until tasks.md says done or paused. The deadline, the failure stop and
// the session time limit live here, between sessions, so an agent that misreads
// the file cannot run past them.
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, openSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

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

const inFlight = task => task.state === 'building' || (task.state ?? '').startsWith('pr open')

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

export async function runLoop({ file, command, now = () => new Date(), timeoutMs = 120 * 60_000, maxFailures = 3, out = console.log }) {
  const log = join(dirname(file), 'steps.log')
  const prompt = `Invoke the vibekit yolo skill in step mode. The tasks file is ${resolve(file)}. Do exactly one step, update the tasks file, and exit. Never wait for a person.`
  let failures = 0
  for (;;) {
    const before = readFileSync(file, 'utf8')
    const parsed = parseTasks(before)
    const reason = stopReason(parsed, now())
    if (reason) {
      const deadline = reason.startsWith('the deadline')
      if (deadline) {
        // The step that writes done never runs once the deadline stops the loop, so the loop writes it.
        const left = parsed.tasks.filter(task => task.state === 'todo').length
        let text = setHeader(before, 'status', 'done')
        if (left > 0) text = setHeader(text, 'note', `the deadline stopped the run with ${left} tasks still todo`)
        writeFileSync(file, text)
      }
      out(summary(parsed, reason, file))
      return parsed.header.status === 'done' || deadline ? 0 : 1
    }
    const { code, timedOut } = await runStep(command, prompt, timeoutMs, log)
    const changed = readFileSync(file, 'utf8') !== before
    if (code === 0 && !timedOut && changed) {
      failures = 0
      continue
    }
    failures += 1
    const why = timedOut ? 'the session timed out' : code !== 0 ? `the session exited with ${code}` : 'the session left tasks.md unchanged'
    out(`step failed: ${why}`)
    if (failures >= maxFailures) {
      const note = `the loop stopped after ${maxFailures} failed steps in a row, the last because ${why}. Read ${log} first.`
      writeFileSync(file, setHeader(setHeader(readFileSync(file, 'utf8'), 'status', 'paused'), 'note', note))
    }
  }
}

const HELP = `Usage: npx @rizukirr/vibekit yolo --runtime <id> [--dir <path>] [--timeout-minutes <n>] [-- <runtime arguments>]

Runs a yolo task list while you are away, one fresh agent session per step, until it is done or paused.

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
  return runLoop({ file, command, timeoutMs: minutes * 60_000 })
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code ?? 0 }, error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
