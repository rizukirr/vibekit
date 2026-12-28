#!/usr/bin/env node
// bin/status.mjs
// Shows a yolo run in the terminal: what is being worked on, what is still to do
// and what is done. It only reads the run's files, so it can never disturb a run.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, styleText } from 'node:util'
import { needs, parseTasks } from './yolo.mjs'

// In the order they are shown, so a short window cuts off finished work first.
const GROUPS = [
  { title: 'Working', mark: '[~]', color: 'yellow', has: state => /^(building|built|pr open)/.test(state) },
  { title: 'Set aside', mark: '[-]', color: 'red', has: state => /^(set aside|skipped)/.test(state) },
  { title: 'To do', mark: '[ ]', color: 'cyan', has: state => state === 'todo' },
  { title: 'Done', mark: '[x]', color: 'green', has: state => state.startsWith('merged') },
]
const BAR = 30

// Agents write these files, so no control character in them may reach the terminal.
const clean = text => String(text).replace(/\p{Cc}+/gu, ' ').trim()
const cut = (text, width) => (text.length <= width ? text : `${text.slice(0, Math.max(0, width - 3))}...`)

export function render({ header, tasks }, { topic, last = '', columns = 100, rows = Infinity, paint = (color, text) => text }) {
  const groups = GROUPS.map(group => ({ ...group, tasks: tasks.filter(task => group.has(task.state ?? '')) }))
  const [working, aside, todo, done] = groups.map(group => group.tasks.length)
  const landed = new Set(groups[3].tasks.map(task => task.n))
  const filled = tasks.length ? Math.floor((done / tasks.length) * BAR) : 0

  const lines = [
    paint('bold', cut(`yolo: ${clean(topic)} (${clean(header.status)}, ${clean(header.mode ?? 'normal')} mode)`, columns)),
    cut(`[${'#'.repeat(filled)}${'.'.repeat(BAR - filled)}] ${done} of ${tasks.length} done, ${working} working, ${todo} to do${aside ? `, ${aside} set aside` : ''}`, columns),
  ]
  if ((header['full check'] ?? 'none') !== 'none') lines.push(cut(`full tests: ${clean(header['full check'])}`, columns))
  if (last) lines.push(paint('dim', cut(`last: ${clean(last)}`, columns)))
  if (header.status === 'paused') lines.push(paint('red', cut(`paused: ${clean(header.note)}`, columns)))

  const detail = task => {
    if (task.state !== 'todo') return [task.state, task.note].filter(value => value && value !== 'none').join(', ')
    const waits = needs(task).filter(n => !landed.has(n))
    return waits.length ? `after ${waits.join(', ')}` : 'can start'
  }
  for (const group of groups.filter(group => group.tasks.length)) {
    lines.push('', paint('bold', group.title))
    for (const task of group.tasks) {
      const start = `${group.mark} ${String(task.n).padStart(2)} `
      const end = cut(clean(detail(task)), Math.floor(columns / 2))
      lines.push(paint(group.color, `${start}${cut(clean(task.sentence), columns - start.length - end.length - 2)}: ${end}`))
    }
  }
  if (lines.length <= rows) return lines.join('\n')
  return [...lines.slice(0, rows - 1), cut('... make the window taller to see the rest', columns)].join('\n')
}

// A running run wins over any other, then the one that changed last.
export function pickRun(root) {
  const runs = (existsSync(root) ? readdirSync(root) : [])
    .map(name => join(root, name, 'tasks.md'))
    .filter(file => existsSync(file))
    .map(file => ({ file, live: parseTasks(readFileSync(file, 'utf8')).header.status === 'ready', changed: statSync(file).mtimeMs }))
    .sort((a, b) => b.live - a.live || b.changed - a.changed)
  if (runs.length === 0) throw new Error(`no yolo run under ${root}: run this from the repository root, or pass --dir`)
  return dirname(runs[0].file)
}

function load(dir) {
  const progress = join(dir, 'progress.md')
  return {
    parsed: parseTasks(readFileSync(join(dir, 'tasks.md'), 'utf8')),
    last: existsSync(progress) ? readFileSync(progress, 'utf8').trim().split(/\r?\n/).at(-1) : '',
  }
}

const HELP = `Usage: npx @rizukirr/vibekit status [--dir <path>] [--once]

Shows a yolo run: what is being worked on, what is still to do and what is done. It stays open and updates until the run is done. Press Ctrl+C to close it, the run goes on.

  -d, --dir <path>  the run's directory, holding tasks.md. Defaults to the running one under .vibe-worktrees/yolo, or the latest
      --once        print it one time and exit
  -h, --help        show this help
`

export async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      dir: { type: 'string', short: 'd' },
      once: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) return void process.stdout.write(HELP)
  const dir = values.dir ?? pickRun(join('.vibe-worktrees', 'yolo'))
  if (!existsSync(join(dir, 'tasks.md'))) throw new Error(`no tasks.md in ${dir}`)
  const out = process.stdout
  const topic = basename(resolve(dir))
  let seen = load(dir)
  const frame = rows => render(seen.parsed, { topic, last: seen.last, columns: out.columns, rows, paint: styleText })
  const over = () => seen.parsed.header.status === 'done'

  if (!values.once && out.isTTY && !over()) {
    // The other screen keeps what was in the terminal before.
    out.write('\x1b[?1049h\x1b[?25l')
    let shown
    await new Promise(end => {
      const draw = () => {
        try {
          const next = load(dir)
          // A file caught halfway through a write has fewer tasks: keep the last good one.
          if (next.parsed.tasks.length >= seen.parsed.tasks.length) seen = next
        } catch { /* the next look reads it */ }
        const text = frame(out.rows)
        if (text !== shown) out.write(`\x1b[H\x1b[J${text}`)
        shown = text
        if (over()) stop()
      }
      const timer = setInterval(draw, 1000)
      const stop = () => {
        clearInterval(timer)
        out.write('\x1b[?25h\x1b[?1049l')
        end()
      }
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
      draw()
    })
  }
  out.write(`${frame()}\n`)
  return 0
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code ?? 0 }, error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
