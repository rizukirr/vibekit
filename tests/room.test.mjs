// tests/room.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join as path, resolve } from 'node:path'
import { fold, join, keep, leave, measureNow, parseThreads, room, showThreads } from '../bin/room.mjs'

const all = Array.from({ length: 16 }, (_, n) => n)
const quiet = { load: all.map(() => 0), keep: [0, 1, 2, 3], allowed: all, lock: true, freeGb: 32, totalGb: 38, freeDisk: 100, totalDisk: 400 }
// Work from outside the room on these threads.
const busyOn = text => all.map(n => (parseThreads(text).includes(n) ? 1 : 0))

// A room in a temporary folder with a clock the test moves.
function setup(machine = quiet) {
  const file = path(mkdtempSync(path(tmpdir(), 'vibekit-room-')), 'sub', 'yolo.room')
  const state = { at: 1000, machine: { ...machine }, onPause: () => {} }
  const now = () => state.at
  const options = { file, now, measure: async () => state.machine, pause: async () => { state.at += 5; await state.onPause() } }
  // What a session leaves behind when it cuts, without a real process to move.
  const cut = (name, threads) => appendFileSync(file, `${state.at} ${name} ~ ${threads}\n`)
  return { file, state, cut, run: line => room(line === '' ? [] : line.split(' '), options), enter: name => join(name, '/work', { file, now: state.at }), exit: name => leave(name, { file, now: state.at }) }
}

test('thread numbers read and write the way taskset does', () => {
  assert.deepEqual(parseThreads('0-3,12,13'), [0, 1, 2, 3, 12, 13])
  assert.equal(showThreads([13, 0, 1, 12, 5]), '0-1,5,12-13')
  assert.deepEqual(parseThreads('x,-1,3-'), [])
})

test('keeps four threads for the user, half on a small computer, or the ones they chose', () => {
  assert.deepEqual([16, 4, 2, 1].map(total => keep(total, '').length), [4, 2, 1, 0])
  assert.deepEqual(keep(16, '4,5,14,15'), [4, 5, 14, 15])
  assert.deepEqual(keep(4, '4,5'), [0, 1], 'a choice from another computer is ignored')
  assert.equal(keep(4, '0-3').length, 2, 'never all of them')
})

test('with space, everyone gets threads of their own and nobody hears about it', async () => {
  const { run } = setup()
  assert.equal(await run('a start 6 2 2 5 build'), 'go 6: taskset -c 4-9')
  assert.equal(await run('b start 4 2 2 5 lint'), 'go 4: taskset -c 10-13')
  assert.equal(await run('c start 8 2 2 5 lint'), 'go 2: taskset -c 14-15', 'fewer threads beat a discussion')
  assert.match(await run('d start 1 1 0 5 x'), /^tight cpu: 0 of 12 threads free/)
})

test('stays off the threads the user chose, and off busy ones', async () => {
  const { run } = setup({ ...quiet, keep: [4, 5, 14, 15], load: busyOn('6-11') })
  assert.equal(await run('docs start 6 2 2 30 dashboard'), 'go 6: taskset -c 0-3,12-13')
  assert.match(await run('b start 2 1 1 5 test'), /^tight cpu/)
})

test('work from outside the room on the free threads still leaves four free', async () => {
  const { run } = setup({ ...quiet, load: busyOn('0-3') })
  assert.equal(await run('a start 12 2 2 5 build'), 'go 8: taskset -c 4-11')
})

test('never goes past the threads its own session is locked to', async () => {
  const { run } = setup({ ...quiet, allowed: [6, 7, 8] })
  assert.equal(await run('a start 8 8 2 5 build'), 'go 3: taskset -c 6-8')
  assert.equal(await setup({ ...quiet, lock: false }).run('a start 2 1 2 5 build'), 'go 2')
})

test('talks when few GB would be left, also for memory promised a moment ago', async () => {
  const { run } = setup({ ...quiet, freeGb: 20 })
  assert.match(await run('a start 2 1 8 5 link'), /^go 2/)
  assert.match(await run('b start 2 1 5 5 link'), /^tight memory: 10 of 12 threads free, 20G memory free/)
  assert.match(await run('b start 2 1 4 5 link'), /^go 2/)
  assert.match(await setup({ ...quiet, freeGb: null }).run('a start 2 1 64 5 link'), /^go 2/)
  assert.match(await setup({ ...quiet, freeGb: 3, totalGb: 4 }).run('a start 2 1 1 5 link'), /^go 2/, 'a small computer keeps a quarter')
})

test('talks when the drive has under 20 GB free, or under a quarter of a small one', async () => {
  const { run, state } = setup({ ...quiet, freeDisk: 20 })
  assert.match(await run('a start 2 1 1 5 build'), /^go 2/)
  await run('a done')
  state.machine.freeDisk = 19.9
  assert.match(await run('a start 2 1 1 5 build'), /^tight disk: .* 19G disk free$/)
  // The trial's false alarm: a 20 GB /tmp with 19 GB free is fine.
  Object.assign(state.machine, { freeDisk: 19, totalDisk: 20 })
  assert.match(await run('a start 2 1 1 5 build'), /^go 2/)
})

test('goes on slowly when the load is not from anyone here', async () => {
  const { run } = setup({ ...quiet, load: busyOn('0-15') })
  assert.equal(await run('a start 8 2 2 5 build'), 'go 1: taskset -c 4')
})

test('on a full computer, two that start in the same instant do not share the slow thread', async () => {
  const { run, state, file } = setup({ ...quiet, load: busyOn('0-15') })
  // b writes its line while a is still choosing.
  const measure = async () => {
    if (!existsSync(file)) await run('b start 1 1 0 5 build')
    return state.machine
  }
  assert.match(await room('a start 2 1 0 5 build'.split(' '), { file, now: () => state.at, measure }), /^tight cpu/)
  const between = setup({ ...quiet, load: busyOn('0-15') })
  let calls = 0
  const now = () => {
    // The third look at the clock is after choosing and right before writing.
    if (++calls === 3) appendFileSync(between.file, '1000 b + 4/1 1 0 5 build\n')
    return 1000
  }
  between.enter('b')
  assert.match(await room('a start 2 1 0 5 build'.split(' '), { file: between.file, now, measure: async () => between.state.machine }), /^tight cpu/)
})

test('only real waiting earns a shared thread, and never one of the user', async () => {
  const { run, state } = setup()
  await run('a start 12 12 1 60 build')
  for (let i = 0; i < 5; i++) assert.match(await run('b start 4 2 1 5 test'), /^tight cpu/, 'asking in a row changes nothing')
  assert.equal(await run('b listen'), 'quiet')
  assert.match(await run('b start 4 2 1 5 test'), /^tight cpu/)
  assert.equal(await run('b listen'), 'space 1')
  assert.equal(await run('b start 4 2 1 5 test'), 'go 1: taskset -c 4')
  state.at += 60
  assert.match(await run('c start 4 2 1 5 test'), /^tight cpu/)
})

test('waiting does not make up for memory or a drive that is really full', async () => {
  for (const [short, why] of [[{ freeGb: 2.5 }, 'memory'], [{ freeDisk: 4 }, 'disk']]) {
    const { run, state } = setup({ ...quiet, ...short })
    for (let i = 0; i < 4; i++) {
      assert.match(await run('a start 4 1 1 5 test'), new RegExp(`^tight ${why}`))
      state.at += 540
    }
  }
})

test('a whole discussion: heard and answered while the work runs, and given only once there is room', async () => {
  const { run, state, cut } = setup()
  await run('api-1 start 8 8 4 6 linking')
  await run('web-3 start 4 2 2 30 lint, nobody waits')
  state.at += 240
  assert.equal(await run('app-10 start 8 2 4 5 ctest, 2 tasks wait'), [
    'tight cpu: 0 of 12 threads free, 32G memory free, 100G disk free',
    'api-1 runs 8t on 4-11 least 8t 4G 4/6m: linking',
    'web-3 runs 4t on 12-15 least 2t 2G 4/30m: lint, nobody waits',
  ].join('\n'))
  const wish = '? app-10 wants 8t least 2t 4G 5m: ctest, 2 tasks wait'
  await run('app-10 say * api-1 finish, web-3 cut to 2t, I take 2t')
  const plan = '! app-10: api-1 finish, web-3 cut to 2t, I take 2t'
  assert.equal(await run('web-3 listen'), `news\n${wish}\n${plan}`)
  assert.equal(await run('api-1 listen'), `news\n${wish}\n${plan}`)
  await run('web-3 say app-10 ok, 2t from now')
  assert.equal(await run('app-10 listen 1'), 'news\n! web-3: ok, 2t from now')
  assert.match(await run('app-10 start 2 2 4 9 ctest'), /^tight cpu/, 'a promise is not room')
  cut('web-3', '12-13')
  assert.equal(await run('app-10 listen 1'), 'space 2')
  assert.equal(await run('app-10 start 2 2 4 9 ctest'), 'go 2: taskset -c 14-15')
})

test('work that got less than it asked for hears about free threads, once, with who waits', async () => {
  const { run, state } = setup()
  await run('a start 10 10 1 9 build')
  assert.equal(await run('b start 6 1 1 20 soak, 2 tasks wait'), 'go 2: taskset -c 14-15')
  await run('c start 4 4 1 5 lint')
  assert.equal(await run('b listen 0'), 'news\n? c wants 4t least 4t 1G 5m: lint')
  await run('a done')
  assert.equal(await run('b listen'), 'more 4\nc wants 4t least 4t 1G 5m: lint')
  assert.equal(await run('b listen 0'), 'quiet', 'it may leave them to c')
  assert.match(await run('c start 4 4 1 5 lint'), /^go 4/)
  assert.equal(await run('b listen 0'), 'more 4', 'the rest is still open')
  assert.equal(await run('b listen 0'), 'quiet', 'and that is said once as well')
  state.machine.freeGb = 5
  assert.equal(await run('b grow 1'), 'no more now', 'not when memory is short')
  assert.equal(await run('c listen 0'), 'quiet', 'c has all it asked for')
  assert.match(await run(''), /b runs 2t of 6t on 14-15/)
})

test('threads given up for someone else are not offered back', async () => {
  const { run, cut } = setup()
  await run('a start 12 2 1 9 build')
  await run('b start 4 4 1 5 test')
  await run('a listen 0')
  cut('a', '4-11')
  assert.equal(await run('a listen 0'), 'quiet')
  assert.match(await run('b start 4 4 1 5 test'), /^go 4: taskset -c 12-15/)
  assert.equal(await run('a listen 0'), 'quiet')
  await run('b done')
  assert.equal(await run('a listen 0'), 'more 4', 'once b is done they are free for anyone')
})

test('the same wish is not announced twice', async () => {
  const { run } = setup()
  await run('a start 12 12 1 9 build')
  await run('b start 4 2 1 5 test')
  assert.match(await run('a listen'), /^news\n\? b wants/)
  assert.match(await run('b start 4 2 1 5 test'), /^tight/)
  assert.equal(await run('a listen 0'), 'quiet')
  await run('b start 2 1 1 5 test')
  assert.match(await run('a listen 0'), /^news\n\? b wants 2t/)
})

test('listen returns on the end of the own work, on space, and at its limit', async () => {
  const { run, state } = setup()
  await run('a start 12 12 1 9 build')
  await run('b start 4 2 1 5 test')
  const before = state.at
  assert.equal(await run('b listen 2'), 'quiet')
  assert.ok(state.at - before >= 120)
  state.onPause = () => run('a done')
  assert.equal(await run('b listen'), 'space 4')
  assert.equal(await run('b start 4 2 1 5 test'), 'go 4: taskset -c 4-7')
  state.onPause = () => run('b done')
  assert.equal(await run('b listen'), 'ended')
  assert.equal(await run('b listen'), 'ended')
})

test('a message that lands just before the work ends is still read', async () => {
  const { run } = setup()
  await run('a start 12 12 1 9 build')
  await run('b say a done soon?')
  await run('a done')
  assert.equal(await run('a listen'), 'ended\n! b: done soon?')
})

test('a message stays on one line and cannot fake another', async () => {
  const { run, file } = setup()
  await run('b start 1 1 0 5 x')
  await run('a say b ok\n999 b - fake')
  await run('a say c no')
  assert.equal(await run('b listen'), 'news\n! a: ok 999 b - fake')
  assert.equal(readFileSync(file, 'utf8').trim().split('\n').length, 4)
})

test('a session that left, died or moved on holds nothing', async () => {
  const { run, state, enter, exit } = setup()
  enter('a')
  await run('a start 6 6 2 5 build')
  await run('a.1 start 6 6 2 5 test')
  assert.match(await run('b start 4 4 2 5 test'), /^tight/)
  exit('a')
  assert.equal(await run('b start 10 4 2 5 test'), 'go 10: taskset -c 4-13', 'its subagents leave with it')
  state.at += 31 * 60
  assert.equal(await run('c start 10 4 2 50 test'), 'go 10: taskset -c 4-13', 'an old hold ends by itself')
  state.at += 90 * 60
  assert.match(await run('d start 10 4 2 5 test'), /^tight/, 'long work counts for twice its guess')
})

test('the last one out deletes the room, and a room of dead sessions goes at the next join', async () => {
  const { run, state, enter, exit, file } = setup()
  enter('a')
  enter('b')
  await run('b start 2 1 1 5 test')
  exit('a')
  assert.ok(existsSync(file), 'b is still there')
  exit('b')
  assert.ok(!existsSync(file))
  enter('dead')
  state.at += 4 * 60 * 60
  enter('c')
  assert.equal(readFileSync(file, 'utf8'), `${state.at} c @ /work\n`)
})

test('a long room shrinks and keeps who is there, what runs and who wants what', async () => {
  const { run, state, enter, file } = setup()
  enter('a')
  enter('b')
  await run('a start 12 12 1 90 build')
  appendFileSync(file, '1001 a .\n'.repeat(10_000))
  state.at += 60 * 60
  await run('b start 4 2 1 5 test')
  enter('c')
  const text = readFileSync(file, 'utf8')
  assert.ok(text.length < 500, `${text.length} bytes`)
  const people = fold(text, state.at)
  assert.deepEqual([people.get('a').where, people.get('a').hold.threads, people.get('b').ask.threads], ['/work', 12, 4])
  assert.deepEqual(readdirSync(dirname(file)), ['yolo.room'], 'no second file is left')
})

test('lists who is there and what they do', async () => {
  const { run, enter } = setup()
  enter('a')
  enter('b')
  await run('b start 4 1 2 5 ctest unit')
  assert.equal(await run(''), '8 of 12 threads free, 32G memory free, 100G disk free\na light | /work\nb runs 4t on 4-7 least 1t 2G 0/5m: ctest unit | /work')
})

test('refuses what it cannot read, and ignores a broken line in the file', async () => {
  const { run, file } = setup()
  for (const bad of ['a', 'a start 4', 'a start 2 4 1 5 x', 'a start x 1 2 5 y', 'a start 2 1 1 5', 'a say b', 'a listen x', 'a fly', 'a take 4 2 1 5 x', 'a/b done', 'keep', 'keep x', 'keep 0-9999']) await assert.rejects(run(bad), /Usage/, bad)
  await run('a done')
  writeFileSync(file, 'junk\n\n5 a\n')
  assert.equal(fold(readFileSync(file, 'utf8'), 5).size, 0)
  assert.match(await run('a start 2 1 1 5 x'), /^go 2/)
})

test('measures this computer', async () => {
  const { load, allowed, keep: kept } = await measureNow()
  assert.ok(load.length >= 1 && load.every(one => one >= 0 && one <= 1), String(load))
  assert.ok(allowed.length >= 1 && allowed.every(n => n < load.length) && kept.length < load.length)
})

// Separate processes, as real sessions are. Memory and drive are asked for as 0 and
// the tests only look at threads, because the computer they run on can be busy.
const home = () => {
  const dir = mkdtempSync(path(tmpdir(), 'vibekit-room-'))
  const env = { ...process.env, HOME: dir, USERPROFILE: dir }
  const script = resolve('bin/room.mjs')
  return { dir, env, script, go: (...args) => spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' }) }
}

test('real processes: the end of the work ends the listening, and a bad command says how to use it', async () => {
  const { dir, env, script, go } = home()
  join('a', '/work', { file: path(dir, '.vibekit', 'yolo.room') })
  appendFileSync(path(dir, '.vibekit', 'yolo.room'), `${Math.floor(Date.now() / 1000)} a + 0 1 0 5 build\n`)
  assert.equal(go('b', 'say', 'a', 'eta?').stdout, 'ok\n')
  assert.equal(go('a', 'listen').stdout, 'news\n! b: eta?\n')
  const listening = new Promise(done => {
    let out = ''
    const child = spawn(process.execPath, [script, 'a', 'listen', '1'], { env })
    child.stdout.on('data', data => (out += data))
    child.on('close', () => done(out))
  })
  assert.equal(go('a', 'done').stdout, 'ok\n')
  assert.equal(await listening, 'ended\n')
  const bad = go('a', 'fly')
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /Usage/)
  assert.equal(go('keep', '0').stdout, 'threads 0 stay free for you\n')
  assert.equal(readFileSync(path(dir, '.vibekit', 'keep'), 'utf8'), '0\n')
})

const lockable = spawnSync('taskset', ['-cp', String(process.pid)], { encoding: 'utf8' })
const mine = lockable.status === 0 ? parseThreads(lockable.stdout.split(': ').at(-1).trim()) : []

test('six sessions asking in the same instant never get the same thread', { skip: mine.length < 4 }, async () => {
  const { dir, env, script } = home()
  const names = ['s0', 's1', 's2', 's3', 's4', 's5']
  await Promise.all(names.map(name => new Promise(done => {
    spawn(process.execPath, [script, name, 'start', '2', '1', '0', '5', 'build'], { env }).on('close', done)
  })))
  const text = readFileSync(path(dir, '.vibekit', 'yolo.room'), 'utf8')
  const given = [...fold(text, Math.floor(Date.now() / 1000)).values()].flatMap(one => one.hold?.on ?? [])
  assert.equal(new Set(given).size, given.length, text)
})

test('cut and grow move running work and what it started, and only your own', { skip: mine.length < 3 }, async () => {
  const { dir, go } = home()
  const [one, two, three] = mine
  const file = path(dir, '.vibekit', 'yolo.room')
  join('a', '/work', { file })
  appendFileSync(file, `${Math.floor(Date.now() / 1000)} a + ${one},${two}/2 1 0 5 build\n`)
  // The scanner reads a template string this close to a process call as an injection.
  const start = on => spawn('taskset', ['-c', String(on), 'sh', '-c', 'sleep 20 & sleep 20; true'])
  const own = start([one, two].join(','))
  const other = start(three)
  const where = pid => spawnSync('taskset', ['-cp', String(pid)], { encoding: 'utf8' }).stdout.split(': ').at(-1).trim()
  const children = pid => spawnSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' }).stdout.split('\n').map(row => row.trim().split(/\s+/)).filter(([, parent]) => parent === String(pid)).map(([child]) => child)
  const held = () => fold(readFileSync(file, 'utf8'), Math.floor(Date.now() / 1000)).get('a').hold.on
  try {
    while (children(own.pid).length < 2 || where(other.pid) !== String(three)) await new Promise(done => setTimeout(done, 50))
    assert.match(go('a', 'cut', '1', String(other.pid)).stderr, /not yours to move/)
    assert.equal(where(other.pid), String(three))
    assert.equal(go('a', 'cut', '1', String(own.pid)).stdout, `ok, now on ${one}\n`)
    for (const pid of [own.pid, ...children(own.pid)]) assert.equal(where(pid), String(one))
    assert.deepEqual(held(), [one])
    // And back again, with this computer's real threads but a quiet load, so it always has room.
    const machine = { ...quiet, load: Array(Math.max(...mine) + 9).fill(0), keep: [], allowed: [one, two] }
    const options = { file, measure: async () => machine }
    await assert.rejects(room(['a', 'grow', String(other.pid)], options), /not yours to move/)
    assert.deepEqual(held(), [one], 'a failed move takes nothing')
    assert.equal(await room(['a', 'grow', String(own.pid)], options), `ok, now on ${showThreads([one, two])}`)
    for (const pid of [own.pid, ...children(own.pid)]) assert.deepEqual(parseThreads(where(pid)), [one, two])
    assert.equal(await room(['a', 'grow', String(own.pid)], options), 'no more now')
  } finally {
    for (const child of [own, other]) {
      for (const pid of children(child.pid)) process.kill(Number(pid))
      child.kill()
    }
  }
})
