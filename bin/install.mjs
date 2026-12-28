#!/usr/bin/env node
// bin/install.mjs
// Installs vibekit into every agent runtime found on PATH, by running each
// runtime's own plugin command. It never writes another tool's config itself.
import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const REPO = 'rizukirr/vibekit'

// Each command was run against the real CLI with stdin closed, twice, and
// exited 0 both times.
export const RUNTIMES = [
  { id: 'claude', name: 'Claude Code', steps: [['plugin', 'marketplace', 'add', REPO], ['plugin', 'install', 'vibekit@vibekit-marketplace']] },
  { id: 'codex', name: 'Codex', steps: [['plugin', 'marketplace', 'add', REPO], ['plugin', 'add', 'vibekit@vibekit']] },
  { id: 'opencode', name: 'opencode', steps: [['plugin', 'add', 'vibekit@git+https://github.com/' + REPO + '.git']] },
  { id: 'agy', name: 'Antigravity', steps: [['plugin', 'install', 'https://github.com/' + REPO]] },
  { id: 'pi', name: 'Pi', steps: [['install', 'git:github.com/' + REPO]] },
]

export function onPath(command, env = process.env, platform = process.platform) {
  const exts = platform === 'win32' ? (env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : ['']
  return (env.PATH || '').split(platform === 'win32' ? ';' : delimiter)
    .some(dir => dir && exts.some(ext => existsSync(join(dir, command + ext))))
}

// Turns "2,4" or "codex pi" into runtime ids. Numbers index the list shown.
export function parseSkip(answer, shown) {
  const ids = new Set(RUNTIMES.map(r => r.id))
  return answer.split(/[\s,]+/).filter(Boolean).map(token => {
    if (/^\d+$/.test(token)) {
      const runtime = shown[Number(token) - 1]
      if (!runtime) throw new Error('no runtime numbered ' + token)
      return runtime.id
    }
    if (!ids.has(token)) throw new Error('unknown runtime ' + token + ', expected one of: ' + [...ids].join(', '))
    return token
  })
}

function run(command, args) {
  // Windows runtimes ship as .cmd shims, which Node only starts through a shell.
  // Every argument here is a constant without spaces or shell characters.
  const result = process.platform === 'win32'
    ? spawnSync([command, ...args].join(' '), { stdio: 'inherit', shell: true })
    : spawnSync(command, args, { stdio: 'inherit' })
  return result.status === 0
}

const HELP = `Usage: npx @rizukirr/vibekit [--yes] [--skip <runtimes>]

Installs vibekit into every supported runtime found on PATH:
${RUNTIMES.map(r => '  ' + r.id.padEnd(9) + r.name).join('\n')}

  -y, --yes            install into all found runtimes without asking
  -s, --skip <list>    leave these runtimes out, e.g. --skip codex,pi
  -h, --help           show this help
  yolo                 run a yolo task list while you are away, see: npx @rizukirr/vibekit yolo --help
  status               show a yolo run: what is being worked on, still to do and done
  room                 show which yolo sessions are running on this computer and what is free
  clean                remove worktrees that finished runs left behind, add --dry-run to only look
  check '<command>'    run a check, unless it already passed on the same committed code
`

async function main() {
  if (process.argv[2] === 'yolo') return (await import('./yolo.mjs')).main(process.argv.slice(3))
  if (process.argv[2] === 'room') return (await import('./room.mjs')).main(process.argv.slice(3))
  if (process.argv[2] === 'status') return (await import('./status.mjs')).main(process.argv.slice(3))
  if (process.argv[2] === 'clean') return (await import('./clean.mjs')).main(process.argv.slice(3))
  if (process.argv[2] === 'check') return (await import('./check.mjs')).main(process.argv.slice(3))
  const { values } = parseArgs({
    options: {
      yes: { type: 'boolean', short: 'y' },
      skip: { type: 'string', short: 's' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) return void process.stdout.write(HELP)

  const found = RUNTIMES.filter(r => onPath(r.id))
  if (found.length === 0) {
    console.error('No supported runtime found on PATH. Looked for: ' + RUNTIMES.map(r => r.id).join(', '))
    return 1
  }

  let skip = values.skip === undefined ? [] : parseSkip(values.skip, found)
  if (values.skip === undefined && !values.yes && process.stdin.isTTY) {
    console.log('Found these runtimes. vibekit installs into all of them unless you skip some.')
    found.forEach((r, i) => console.log('  ' + (i + 1) + '. ' + r.name + ' (' + r.id + ')'))
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    try {
      skip = parseSkip(await rl.question('Skip any? Enter numbers like 2,4, or press Enter for none: '), found)
    } finally {
      rl.close()
    }
  }

  const chosen = found.filter(r => !skip.includes(r.id))
  const failed = []
  for (const runtime of chosen) {
    console.log('\n== ' + runtime.name)
    if (!runtime.steps.every(args => run(runtime.id, args))) failed.push(runtime.name)
  }

  console.log('')
  for (const runtime of chosen) console.log((failed.includes(runtime.name) ? 'failed     ' : 'installed  ') + runtime.name)
  for (const runtime of found.filter(r => skip.includes(r.id))) console.log('skipped    ' + runtime.name)
  return failed.length ? 1 : 0
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code ?? 0 }, error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
