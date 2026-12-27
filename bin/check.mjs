// Runs one check, and remembers that it passed on exactly this code. The same
// check on the same code is not run twice, whichever session or worktree asks,
// so a slow test run is paid for once. The exit status is recorded here and never
// taken from an agent's report. Failures are not remembered.
import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DAY = 24 * 3600 * 1000
const MAX_BYTES = 64 * 1024

const git = (...args) => {
  const { status, stdout } = spawnSync('git', args, { encoding: 'utf8' })
  return status === 0 ? stdout.trim() : null
}

// The committed code and the folder the check runs in, or null when something is
// not committed, because then no commit says what was checked.
function code() {
  if (git('status', '--porcelain') !== '') return null
  const tree = git('rev-parse', 'HEAD^{tree}')
  return tree && `${tree}:${git('rev-parse', '--show-prefix')}`
}

function passes(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').flatMap(line => {
      try { return [JSON.parse(line)] } catch { return [] }
    }).filter(one => Date.now() - one.at < DAY)
  } catch {
    return []
  }
}

// A record that cannot be written only means the check runs again next time.
function remember(file, pass) {
  try {
    appendFileSync(file, JSON.stringify(pass) + '\n')
    if (statSync(file).size > MAX_BYTES) writeFileSync(file, passes(file).slice(-100).map(one => JSON.stringify(one) + '\n').join(''))
  } catch { /* as above */ }
}

const HELP = `Usage: npx @rizukirr/vibekit check [--fresh] '<command>'

Runs the command and exits with its status. When the same command already passed on the same committed code in the last day, it says so and does not run it again. --fresh always runs it.`

export function main(args) {
  if (args.includes('-h') || args.includes('--help')) return void console.log(HELP)
  const fresh = args[0] === '--fresh'
  const rest = fresh ? args.slice(1) : args
  if (rest.length !== 1 || !rest[0].trim() || rest[0].startsWith('--')) {
    console.error(HELP)
    return 2
  }
  const [command] = rest
  const common = git('rev-parse', '--path-format=absolute', '--git-common-dir')
  const file = common && join(common, 'vibekit-checks.jsonl')
  const before = file && code()
  const earlier = before && !fresh && passes(file).findLast(one => one.code === before && one.command === command)
  if (earlier) {
    console.log(`check passed earlier on the same code, not run again: ${command}\nit ran at ${new Date(earlier.at).toISOString()} on commit ${earlier.commit} and took ${earlier.seconds}s`)
    return 0
  }
  const at = Date.now()
  const { status, error } = spawnSync(command, { shell: true, stdio: 'inherit' })
  if (error) console.error(error.message)
  const exit = status ?? 1
  const seconds = Math.round((Date.now() - at) / 1000)
  // A check that changed the code did not check what is there now.
  const same = before && code() === before
  if (exit === 0 && same) remember(file, { code: before, command, at, seconds, commit: git('rev-parse', '--short', 'HEAD') })
  console.log(`check ${exit === 0 ? 'passed' : `failed with ${exit}`} in ${seconds}s: ${command}${exit === 0 && !same ? '\nnot remembered, because not everything is committed' : ''}`)
  return exit
}
