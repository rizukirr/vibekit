#!/usr/bin/env node
// bin/room.mjs
// The room behind the hardware-care skill: one append-only file that every yolo
// session on this computer reads and writes, whichever runtime it runs in. This
// command measures, hands out processor threads by number, carries messages and
// listens. It never decides who gives way: when the computer is too full, the
// sessions settle that by talking here. What they agree on still has to fit.
//
// One line is `<epoch seconds> <name> <op> <arguments>`. The ops:
//   @ joined, where    + runs    ~ moved to    ? wants, but it is tight    ! says    - finished    . read    x left
// The arguments of + and ? are `<threads> <least threads> <gb> <minutes> <facts>`,
// with a count in a ?, and in a + the thread numbers and the count it asked for,
// such as 0-3,12/8. A . carries how many more
// threads were offered already, with a w when someone else was waiting for them.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { cpus, freemem, homedir, totalmem } from 'node:os'
import { dirname, join as joinPath } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const GB = 2 ** 30
const KEEP_THREADS = 4
// In GB. When less than this, or fewer cores than the above, would stay free,
// sessions talk before one of them starts more work.
const KEEP_MEMORY = 8
const KEEP_DISK = 20
// After this many seconds a session gets one thread it shares with other work,
// so nobody waits forever, and may go closer to the memory and drive limits.
const PATIENCE = 10 * 60
const LAST_MEMORY = 2
const LAST_DISK = 5
const MAX_BYTES = 64 * 1024
// A session that died without a word stops counting after these many seconds.
// Work that really still runs then keeps showing up in the measured load.
const HOLD_LASTS = 30 * 60
const ASK_LASTS = 10 * 60
const SEEN_LASTS = 3 * 60 * 60
// Work this new has not reached full speed, so the measured load misses it.
const FRESH = 30

export const parseThreads = text => String(text).split(',').flatMap(part => {
  const [, from, to = from] = part.match(/^(\d+)(?:-(\d+))?$/) ?? []
  return from === undefined ? [] : Array.from({ length: Math.min(4096, to - from + 1) }, (_, i) => Number(from) + i)
})

export const showThreads = list => [...list].sort((a, b) => a - b).reduce((runs, n) => {
  const run = runs.at(-1)
  if (run && run[1] === n - 1) run[1] = n
  else runs.push([n, n])
  return runs
}, []).map(([from, to]) => (from === to ? from : `${from}-${to}`)).join(',')

// The threads that stay free for the person at the computer: their own choice, or
// the first four, which are fast ones on a processor that mixes two kinds.
const keepFile = () => joinPath(homedir(), '.vibekit', 'keep')
export function keep(total, chosen = read(keepFile()).trim()) {
  const own = [...new Set(parseThreads(chosen))].filter(n => n < total)
  if (own.length > 0 && own.length < total) return own
  return Array.from({ length: Math.min(KEEP_THREADS, Math.floor(total / 2)) }, (_, n) => n)
}

// In GB. A small memory or drive keeps a quarter free instead.
export const diskToKeep = total => Math.min(KEEP_DISK, total / 4)

export const roomFile = () => joinPath(homedir(), '.vibekit', 'yolo.room')

const clock = () => Math.floor(Date.now() / 1000)
const clean = (text, max) => String(text).replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, max)
const read = file => (existsSync(file) ? readFileSync(file, 'utf8') : '')

function write(file, now, name, op, rest = '') {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  appendFileSync(file, `${now} ${name} ${op}${rest ? ' ' + rest : ''}\n`, { mode: 0o600 })
}

// Keeps the room from growing. An empty room is deleted. A long one keeps who is
// there, what they run or want, and the last half hour of talk.
// vibekit: a line another session adds during the swap is lost, and it only has to ask again. Lock the file if that ever shows up.
function tidy(file, now) {
  const text = read(file)
  const people = fold(text, now)
  if (people.size === 0) return rmSync(file, { force: true })
  if (text.length <= MAX_BYTES) return
  const kept = text.split('\n').filter(line => {
    const [time, name, op] = line.split(' ')
    return people.has(name) && (!['!', '.'].includes(op) || now - time <= HOLD_LASTS)
  })
  const next = `${file}.${process.pid}`
  writeFileSync(next, kept.join('\n') + '\n', { mode: 0o600 })
  renameSync(next, file)
}

export function join(name, where, { file = roomFile(), now = clock() } = {}) {
  tidy(file, now)
  write(file, now, name, '@', clean(where, 200))
}

export function leave(name, { file = roomFile(), now = clock() } = {}) {
  write(file, now, name, 'x')
  tidy(file, now)
}

const work = args => ({ threads: Number(args[0]), least: Number(args[1]), gb: Number(args[2]), minutes: Number(args[3]), facts: args.slice(4).join(' ') })
const line = ({ threads, least, gb, minutes, facts }) => `${threads} ${least} ${gb} ${minutes} ${facts}`

const onThreads = text => {
  const [on, asked] = text.split('/')
  return { on: parseThreads(on), threads: parseThreads(on).length, ...(asked && { asked: Number(asked) }) }
}

// Who is in the room, what each one runs, and what each one wants.
export function fold(text, now) {
  const people = new Map()
  for (const [at, entry] of text.split('\n').entries()) {
    const [time, name, op, ...rest] = entry.split(' ')
    if (!(Number(time) > 0) || !name || !op) continue
    if (op === 'x') {
      for (const key of people.keys()) if (key === name || key.startsWith(name + '.')) people.delete(key)
      continue
    }
    const one = people.get(name) ?? { name, where: '', ask: null, hold: null }
    people.set(name, one)
    one.seen = Number(time)
    if (op === '@') Object.assign(one, { where: rest.join(' '), ask: null, hold: null })
    // Asking again does not start the waiting time again.
    if (op === '?') Object.assign(one, { hold: null, ask: { ...work(rest), since: one.ask?.since ?? Number(time) } })
    if (op === '+') Object.assign(one, { ask: null, offered: 0, left: false, hold: { ...work(rest), ...onThreads(rest[0]), at, since: Number(time) } })
    // Threads a session just gave up are for whoever asked, so they are not offered back to it.
    if (op === '~' && one.hold) {
      one.offered = Math.max(0, one.hold.on.length - onThreads(rest[0]).on.length)
      one.left = one.offered > 0
      Object.assign(one.hold, onThreads(rest[0]), { at })
    }
    if (op === '.' && rest[0]) Object.assign(one, { offered: parseInt(rest[0], 10), left: rest[0].endsWith('w') })
    if (op === '-') Object.assign(one, { ask: null, hold: null })
  }
  for (const one of people.values()) {
    if (one.hold && now - one.hold.since > Math.max(HOLD_LASTS, one.hold.minutes * 120)) one.hold = null
    if (one.ask && now - one.seen > ASK_LASTS) one.ask = null
    if (now - one.seen > SEEN_LASTS) people.delete(one.name)
  }
  return people
}

const sum = (list, key) => list.reduce((total, item) => total + item[key], 0)

const taken = (people, name) => new Set([...people.values()].filter(one => one.name !== name).flatMap(one => one.hold?.on ?? []))

// Threads nobody uses and nobody is promised, after the ones that stay free.
// Load on a promised thread belongs to that promise. All other load counts too,
// because it is work from outside the room.
function free(name, people, machine) {
  const used = taken(people, name)
  const outside = machine.load.reduce((all, load, n) => (used.has(n) ? all : all + load), 0)
  return Math.max(0, Math.floor(machine.load.length - machine.keep.length - used.size - outside))
}

// The threads this work may run on, or what it is too tight for.
export function pick(name, want, people, machine, now) {
  const holds = [...people.values()].filter(one => one.name !== name).flatMap(one => one.hold ?? [])
  const late = now - (people.get(name)?.ask?.since ?? now) >= PATIENCE
  const memory = machine.freeGb === null ? Infinity : machine.freeGb - sum(holds.filter(hold => now - hold.since < FRESH), 'gb') - want.gb
  if (memory < Math.min(late ? LAST_MEMORY : KEEP_MEMORY, machine.totalGb / 4)) return { tight: 'memory' }
  if (machine.freeDisk < Math.min(late ? LAST_DISK : KEEP_DISK, diskToKeep(machine.totalDisk))) return { tight: 'disk' }

  const used = taken(people, name)
  const allowed = machine.allowed.filter(n => !machine.keep.includes(n))
  const open = allowed.filter(n => !used.has(n) && machine.load[n] < 0.5)
  const most = Math.min(want.threads, machine.allowed.length, machine.load.length - machine.keep.length)
  const count = Math.min(most, open.length, free(name, people, machine))
  if (count >= Math.min(want.least, most)) return { on: open.slice(0, count) }
  // One thread, shared with other work: nobody here to talk to, or the wait was long enough.
  if (holds.length === 0 || late) return { on: [(allowed.length > 0 ? allowed : machine.allowed).toSorted((a, b) => machine.load[a] - machine.load[b])[0]], shared: late }
  return { tight: 'cpu' }
}

// Threads that running work could still get, up to what it first asked for.
export function more(name, people, machine) {
  const { hold } = people.get(name)
  if (!machine.lock || !(hold.asked > hold.on.length)) return []
  if (machine.freeGb !== null && machine.freeGb < Math.min(KEEP_MEMORY, machine.totalGb / 4)) return []
  const used = taken(people, '')
  const open = machine.allowed.filter(n => !machine.keep.includes(n) && !used.has(n) && machine.load[n] < 0.5)
  return open.slice(0, Math.min(hold.asked - hold.on.length, free('', people, machine)))
}

// A one second sample. The load average is a minute late, and Windows has none.
export async function measureNow() {
  const before = cpus()
  await sleep(1000)
  const load = cpus().map(({ times }, i) => {
    const spent = key => times[key] - before[i].times[key]
    const total = Object.keys(times).reduce((all, key) => all + spent(key), 0)
    return total > 0 ? 1 - spent('idle') / total : 0
  })
  const disk = statfsSync(process.cwd())
  // Where there is no taskset, sessions share by count and nothing locks them.
  const mine = spawnSync('taskset', ['-cp', String(process.pid)], { encoding: 'utf8' })
  const allowed = mine.status === 0 ? parseThreads(mine.stdout.split(': ').at(-1).trim()).filter(n => n < load.length) : []
  // vibekit: macOS leaves reclaimable memory out of freemem, so only the processor counts there. Read vm_stat if memory runs out.
  return {
    load, keep: keep(load.length), lock: allowed.length > 0, allowed: allowed.length > 0 ? allowed : load.map((_, n) => n),
    freeGb: process.platform === 'darwin' ? null : freemem() / GB, totalGb: totalmem() / GB,
    freeDisk: disk.bavail * disk.bsize / GB, totalDisk: disk.blocks * disk.bsize / GB,
  }
}

// Moves a running process and everything it started onto other threads.
function move(pid, from, to) {
  const has = spawnSync('taskset', ['-cp', pid], { encoding: 'utf8' })
  if (has.status !== 0) throw new Error(`cannot move process ${pid}`)
  if (!parseThreads(has.stdout.split(': ').at(-1).trim()).every(n => from.includes(n))) throw new Error(`process ${pid} does not run on your threads, so it is not yours to move`)
  // Twice, for what it starts in the meantime.
  for (let round = 0; round < 2; round++) {
    const rows = spawnSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' }).stdout.trim().split('\n').map(row => row.trim().split(/\s+/))
    const family = [pid]
    for (const parent of family) family.push(...rows.filter(([, ppid]) => ppid === parent).map(([child]) => child))
    for (const one of family) spawnSync('taskset', ['-acp', showThreads(to), one])
  }
}

// What others said to this session since it last looked, up to its own newest
// line. Finishing does not count as looking: that runs in the background, where
// nobody reads the output.
function news(text, name, now, people) {
  const lines = text.split('\n').map(entry => entry.split(' '))
  const looked = lines.flatMap(([, from, op], at) => (from === name && op !== '-' ? [at] : []))
  return { lines, looked, between: (start, end) => lines.slice(start + 1, end).flatMap(([time, from, op, ...rest]) => {
    if (from === name || now - time > HOLD_LASTS) return []
    if (op === '!' && (rest[0] === '*' || rest[0] === name)) return `! ${from}: ${rest.slice(1).join(' ')}`
    if (op === '?' && people.get(from)?.ask) return `? ${wants(from, work(rest))}`
    return []
  }) }
}

const wants = (name, { threads, least, gb, minutes, facts }) => `${name} wants ${threads}t least ${least}t ${gb}G ${minutes}m: ${facts}`
const runs = (name, { threads, asked, least, gb, minutes, facts, since, on }, now) => `${name} runs ${threads}t${asked > threads ? ` of ${asked}t` : ''} on ${showThreads(on)} least ${least}t ${gb}G ${Math.floor((now - since) / 60)}/${minutes}m: ${facts}`
const state = (name, people, machine) => `${free(name, people, machine)} of ${machine.load.length - machine.keep.length} threads free, ${machine.freeGb === null ? '?' : Math.floor(machine.freeGb)}G memory free, ${Math.floor(machine.freeDisk)}G disk free`
const granted = (on, machine) => `go ${on.length}${machine.lock ? `: taskset -c ${showThreads(on)}` : ''}`

const HELP = `Usage: npx @rizukirr/vibekit room                       who is running, and how busy the computer is
       npx @rizukirr/vibekit room keep <threads>        always keep these threads free, such as 4,5,14,15
       room <name> start <threads> <least> <gb> <minutes> <facts>
       room <name> cut <threads> <process id>
       room <name> grow <process id>
       room <name> say <name or *> <text>
       room <name> listen [minutes]
       room <name> done
`

export async function room(argv, { file = roomFile(), now = clock, measure = measureNow, pause = () => sleep(3000 + Math.random() * 2000) } = {}) {
  const [name, op, ...args] = argv
  const look = () => fold(read(file), now())
  if (name === 'keep') {
    const total = cpus().length
    const own = parseThreads(op)
    if (own.length === 0 || own.length >= total || own.some(n => n >= total) || args.length > 0) throw new Error(HELP)
    mkdirSync(dirname(keepFile()), { recursive: true, mode: 0o700 })
    writeFileSync(keepFile(), showThreads(own) + '\n')
    return `threads ${showThreads(own)} stay free for you`
  }
  if (name === undefined) {
    const machine = await measure()
    return [state('', look(), machine), ...[...look().values()].map(one =>
      (one.hold ? runs(one.name, one.hold, now()) : one.ask ? wants(one.name, one.ask) : `${one.name} light`) + (one.where ? ` | ${one.where}` : ''))].join('\n')
  }
  if (!/^[\w.-]+$/.test(name) || !['start', 'cut', 'grow', 'say', 'listen', 'done'].includes(op)) throw new Error(HELP)

  // Adds a line, then gives back what was said before it and after the one it follows.
  // In that order, so a message that arrives meanwhile is kept for the next look.
  const post = (kind, rest) => {
    write(file, now(), name, kind, rest)
    const text = read(file)
    const { looked, between } = news(text, name, now(), fold(text, now()))
    return between(looked.at(-2) ?? -1, looked.at(-1))
  }

  if (op === 'done') {
    write(file, now(), name, '-')
    return 'ok'
  }
  if (op === 'say') {
    const [to = '', ...words] = args
    if (!/^([\w.-]+|\*)$/.test(to) || words.length === 0) throw new Error(HELP)
    return ['ok', ...post('!', `${to} ${clean(words.join(' '), 200)}`)].join('\n')
  }
  if (op === 'cut') {
    const hold = look().get(name)?.hold
    const count = Number(args[0])
    if (!hold) throw new Error('you run nothing here: use start first')
    if (!Number.isInteger(count) || count < 1 || count >= hold.on.length || !/^[1-9]\d*$/.test(args[1] ?? '')) throw new Error(HELP)
    const on = hold.on.slice(0, count)
    move(args[1], hold.on, on)
    return [`ok, now on ${showThreads(on)}`, ...post('~', showThreads(on))].join('\n')
  }
  if (op === 'grow') {
    const hold = look().get(name)?.hold
    if (!hold) throw new Error('you run nothing here: use start first')
    if (!/^[1-9]\d*$/.test(args[0] ?? '')) throw new Error(HELP)
    const machine = await measure()
    const extra = more(name, look(), machine)
    if (extra.length === 0) return ['no more now', ...post('.')].join('\n')
    const on = [...hold.on, ...extra]
    const back = () => write(file, now(), name, '~', showThreads(hold.on))
    const said = post('~', showThreads(on))
    // As with start: whoever wrote first keeps the threads.
    const after = look()
    const first = [...after.values()].filter(one => one.name !== name && one.hold && one.hold.at < after.get(name).hold.at)
    if (first.some(one => one.hold.on.some(n => extra.includes(n)))) {
      back()
      return ['no more now', ...said].join('\n')
    }
    try {
      move(args[0], hold.on, on)
    } catch (error) {
      back()
      throw error
    }
    return [`ok, now on ${showThreads(on)}`, ...said].join('\n')
  }
  if (op === 'start') {
    const want = work(args)
    want.facts = clean(want.facts, 120)
    const { threads, least, gb, minutes, facts } = want
    if (![threads, least].every(n => Number.isInteger(n) && n >= 1) || least > threads || !(gb >= 0) || !(minutes > 0) || !facts) throw new Error(HELP)
    for (;;) {
      const machine = await measure()
      const people = look()
      const { on, shared, tight } = pick(name, want, people, machine, now())
      if (on) {
        const said = post('+', line({ ...want, threads: `${showThreads(on)}/${threads}`, least: Math.min(least, on.length) }))
        // Two sessions can pick at the same instant. The later line gives way and picks again.
        const after = look()
        const mine = after.get(name).hold
        const first = [...after.values()].filter(one => one.name !== name && one.hold && one.hold.at < mine.at)
        if (!shared && first.some(one => one.hold.on.some(n => on.includes(n)))) {
          write(file, now(), name, '-')
          continue
        }
        return [granted(on, machine), ...said].join('\n')
      }
      // Everyone already heard the same wish, so it is not said twice.
      const old = people.get(name)?.ask
      const said = old && line(old) === line(want) ? post('.') : post('?', line(want))
      const others = [...people.values()].filter(one => one.name !== name)
      return [`tight ${tight}: ${state(name, people, machine)}`,
        ...others.filter(one => one.hold).map(one => runs(one.name, one.hold, now())),
        ...others.filter(one => one.ask).map(one => wants(one.name, one.ask)),
        ...said.filter(entry => entry.startsWith('!'))].join('\n')
    }
  }

  const minutes = Number(args[0] ?? 9)
  if (!(minutes >= 0)) throw new Error(HELP)
  const until = now() + minutes * 60
  let { offered = 0, left = false } = look().get(name) ?? {}
  for (;;) {
    const text = read(file)
    const people = fold(text, now())
    const { ask, hold } = people.get(name) ?? {}
    const { looked, between } = news(text, name, now(), people)
    const go = ask ? pick(name, ask, people, await measure(), now()).on : null
    // Offered once, and once more when nobody else waits, so a session that leaves
    // the threads to others is not asked again and again.
    const waiting = [...people.values()].filter(one => one.name !== name && one.ask).map(one => wants(one.name, one.ask))
    if (left && waiting.length === 0) [offered, left] = [0, false]
    const extra = hold?.asked > hold?.on.length ? more(name, people, await measure()).length : 0
    const why = !ask && !hold ? 'ended' : go ? `space ${go.length}` : extra > offered ? `more ${extra}` : between(looked.at(-1) ?? -1).length > 0 ? 'news' : now() >= until ? 'quiet' : null
    if (why?.startsWith('more')) [offered, left] = [extra, waiting.length > 0]
    offered = Math.min(offered, extra)
    if (why) {
      const shown = why.startsWith('more') ? waiting : []
      return [why, ...shown, ...post('.', `${offered}${left ? 'w' : ''}`).filter(entry => !shown.includes(entry.slice(2)))].join('\n')
    }
    await pause()
  }
}

export async function main(argv) {
  if (['-h', '--help'].includes(argv[0])) return void process.stdout.write(HELP)
  console.log(await room(argv))
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
