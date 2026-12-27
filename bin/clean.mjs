// Removes worktrees that finished runs left behind in .vibe-worktrees. It only
// removes what can be made again: a worktree goes when its work is merged, it
// holds no unsaved change, and nobody touched it for a day. Branches always stay,
// so no commit is ever lost. A linked folder is somebody's real project: it is
// never followed and never removed.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseTasks } from './yolo.mjs'

const DAY = 24 * 3600 * 1000
const run = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
const ask = (dir, ...args) => {
  const { status, stdout } = run(dir, ...args)
  return status === 0 ? stdout.trim() : null
}

const read = file => { try { return readFileSync(file, 'utf8') } catch { return '' } }
const age = (file, now) => { try { return now - statSync(file).mtimeMs } catch { return 0 } }
// isDirectory is false for a link, on every system.
const folders = dir => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter(one => one.isDirectory()).map(one => join(dir, one.name)) : [])

// The repository a worktree belongs to, or null for a plain folder and for a
// clone, which has its history inside and nowhere else.
function owner(dir) {
  if (!existsSync(join(dir, '.git')) || statSync(join(dir, '.git')).isDirectory()) return null
  const [own, common] = (ask(dir, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir') ?? '').split('\n')
  return own && common && own !== common ? { own, common } : null
}

// Merging it would change nothing, so a squash merge counts as well.
function merged(dir, root) {
  return [ask(root, 'rev-parse', '--verify', '-q', 'refs/remotes/origin/HEAD'), ask(root, 'rev-parse', 'HEAD')].some(base => {
    if (!base) return false
    const tree = ask(dir, 'merge-tree', '--write-tree', base, 'HEAD')
    return tree !== null && tree === ask(dir, 'rev-parse', `${base}^{tree}`)
  })
}

const onRemote = dir => ask(dir, 'rev-list', '-n', '1', 'HEAD', '--not', '--remotes') === ''

// Without --force, git itself refuses a worktree with changes, and a locked one.
function drop(dir, common, dry) {
  if (ask(dir, 'status', '--porcelain') !== '') return 'kept: it has unsaved changes'
  if (dry) return 'would remove'
  const { status, stderr } = run(dirname(common), '--git-dir', common, 'worktree', 'remove', resolve(dir))
  return status === 0 ? 'removed' : `kept: ${stderr.trim().split('\n')[0]}`
}

// What the sessions of one yolo run left beside its tasks: worktrees of landed
// tasks, checkouts of other repositories, and build output. A set-aside task keeps
// everything, because debug needs it.
export function cleanRun(dir, { dry = false } = {}) {
  const { header, tasks } = parseTasks(read(join(dir, 'tasks.md')))
  if (header.status !== 'done' || tasks.length === 0) return []
  if (tasks.some(task => !/^(merged|todo)/.test(task.state ?? ''))) return []
  return folders(dir).flatMap(path => {
    const task = tasks.find(one => basename(path) === `task-${one.n}`)
    const repo = owner(path)
    if (repo) {
      if (task ? !task.state.startsWith('merged') : !onRemote(path)) return [[path, 'kept: it has commits that are not on a remote']]
      return [[path, drop(path, repo.common, dry)]]
    }
    // The standard mark build tools leave on folders that are safe to delete.
    if (!read(join(path, 'CACHEDIR.TAG')).startsWith('Signature: 8a477f597d28d172789f06886806bc55')) return []
    if (!dry) rmSync(path, { recursive: true, force: true })
    return [[path, dry ? 'would remove' : 'removed']]
  })
}

function cleanBranch(path, root, dry, now) {
  const repo = owner(path)
  if (!repo) return []
  const log = join(repo.own, 'logs', 'HEAD')
  if (ask(path, 'symbolic-ref', '-q', 'HEAD') === null) return [[path, 'kept: it is on no branch']]
  if (!/\t(commit|rebase|cherry-pick|merge)/.test(read(log))) return [[path, 'kept: nothing was committed in it']]
  if (age(log, now) < DAY) return [[path, 'kept: used in the last day']]
  if (!merged(path, root)) return [[path, 'kept: its work is not merged']]
  return [[path, drop(path, repo.common, dry)]]
}

export function clean(cwd, { dry = false, now = Date.now() } = {}) {
  const common = ask(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  if (common === null) throw new Error('not a git repository')
  const root = dirname(common)
  const home = join(root, '.vibe-worktrees')
  return [
    ...folders(home).filter(path => basename(path) !== 'yolo').flatMap(path => cleanBranch(path, root, dry, now)),
    ...folders(join(home, 'yolo')).filter(dir => age(join(dir, 'tasks.md'), now) >= DAY).flatMap(dir => cleanRun(dir, { dry })),
  ]
}

export const report = rows => rows.map(([path, what]) => `${what}: ${path}`)

const HELP = `Usage: npx @rizukirr/vibekit clean [--dry-run]

Removes worktrees that finished runs left in .vibe-worktrees, when their work is merged, nothing in them is unsaved, and nobody touched them for a day. Branches stay. --dry-run only shows what it would do.`

export function main(args) {
  if (args.includes('-h') || args.includes('--help')) return void console.log(HELP)
  try {
    if (args.some(arg => arg !== '--dry-run')) throw new Error(HELP)
    console.log(report(clean(process.cwd(), { dry: args.includes('--dry-run') })).join('\n') || 'nothing to clean')
  } catch (error) {
    console.error(error.message)
    return 1
  }
}
