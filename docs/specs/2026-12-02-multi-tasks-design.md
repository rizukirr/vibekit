---
title: multi-tasks
date: 2026-12-02
status: approved
---

# multi-tasks: Design

## Problem

A vibekit run carries one spec and one plan. A goal too large for one spec has to be split by hand and run one session at a time, or in several terminals with nobody merging the results. There is no way to hand vibekit a large goal, approve one split, and get every part built in parallel and landed in order.

## Goals

1. A new skill `skills/multi-tasks/SKILL.md` exists with frontmatter `name: multi-tasks`, `gate: none`, `command: true` and the trigger `Invoked explicitly as a slash command, never fires on its own`. Observable: the file has those values, and after `npm run generate` a `multi-tasks` row exists in the `CLAUDE.md` trigger table and `commands/multi-tasks.toml` exists.
2. The skill asks the two start questions. Observable: `skills/multi-tasks/SKILL.md` contains the task cap choices `3`, `5 (default)` and `Other (you describe: any number, or no limit)`, and the landing question with these four options verbatim:
   - `1. The lead merges every task into its own branch. You get one branch to review. (default)`
   - `2. Each helper opens its own pull request. The lead only reports. You review and merge them.`
   - `3. Each helper opens its own pull request, and the lead merges them into main, fixing conflicts along the way.`
   - `4. Other (you describe what the agent should do)`
3. The skill carries the run as designed. Observable: the file contains each of: `decide`, `brainstorm`, `plan`, `exec`, `verify`, `debug`, `retro`, `at most 3`, `.vibe-worktrees/<topic>.decisions.tsv`, `multi-tasks/<topic>`, `go`, `git worktree remove`, `git branch -d`, `git rm --cached`, and the ending names `done`, `partial` and `paused`.
4. `decide` and `brainstorm` name `multi-tasks` as a caller. Observable: their `trigger` lines, and `decide`'s first paragraph scope sentence, name `multi-tasks`.
5. The opencode install text lists `/vibekit:multi-tasks` among the slash commands. Observable: `runtimes/opencode.mjs` and the generated `.opencode` output name it after `npm run generate`.
6. `README.md` names `multi-tasks` in one sentence beside its `repl` sentence.
7. `npm run check` exits 0 and `npm test` exits 0.

## Non-goals

- No eval scenarios: running them is a paid run.
- No change to `exec`, `verify`, `debug`, `plan` or `retro` bodies. `multi-tasks` answers in the user's seat the way `repl` does.
- `quick`'s gate does not offer `multi-tasks`.
- The lead never runs the cleanup block.

## Constraints

- Every edited string obeys `plain`, which `npm test` checks.
- Generated files change only through `npm run generate`.
- No shipped file names an outside source.
- Run limits: at most 3 verify rounds, at most $0 on paid runs.

## Approach

Pushback: a helper agent cannot start its own helpers on Claude Code (an experiment in this session returned no Agent tool inside a subagent). Picked the larger framing: helpers plan, the lead builds. Approach A below.

### Start

1. Invoke `decide`. Add `.vibe-worktrees/` to `.git/info/exclude`. Start the log at `.vibe-worktrees/<topic>.decisions.tsv`.
2. Ask the user both start questions in one message, task cap (3, 5 or other) and landing option, defaults 5 and 1. An other cap is the number the user gives, or no limit. Their answers are settled for the run. A landing answer of 2, 3 or 4 is the user's explicit permission for the pushes, pull requests and merges it names, and nothing beyond them.

### Split and the go

The lead brainstorms alone, as `repl` does, but only to the depth of the split: each task one thing a user could see or use, with the tasks it depends on. It does not design inside a task. More tasks than the cap: the first ones in dependency order up to the cap are this run, the rest are written to `.vibe-worktrees/<topic>.next.md` as the next run's goal.

The summary shows each task in one plain sentence, the task count against the cap, which tasks wait for which, the tasks left for the next run, the landing option in plain words, and the limits. Option 3 adds the line `This will merge into main without you reviewing it.` Option 4 is rewritten as concrete steps, and an instruction that breaks a safety rule (stripping specs and plans before a push, no merge before checks pass) is flagged and the run waits. After `go`, nothing waits for the user until the closing summary.

### Waves

A wave is every task whose blockers have landed, at most 3 at a time.

1. Plan in parallel. For each task the lead creates branch `multi-tasks/<topic>-task-<N>` in a worktree at `.vibe-worktrees/<topic>-task-<N>`, off the run branch `multi-tasks/<topic>`. One helper per task brainstorms and plans alone as `repl` sections 2 to 4 do, with `decide`, commits spec and plan on its branch, writes its own log at `.vibe-worktrees/<topic>-task-<N>.decisions.tsv`, and returns `planned` or `paused`. It never writes code.
2. Build. The lead runs `exec`, `verify` and `debug` for each planned task in its worktree, answering in the user's seat by `repl`'s section 5 table, step helpers of different tasks dispatched together. If the runtime cannot dispatch concurrently, one task at a time.
3. Land, in plan order. Cherry-pick the task's commits onto the run branch and run its plan's `→ verify:` clauses there. A conflict: abort, dispatch a fresh helper to rebase the task branch onto the run branch, run its clauses in the worktree, land again. Twice failed: set aside.

A task that ends paused or capped is set aside with its resume note, and every task that waits for it is skipped. The others carry on.

### Landing options

1. Nothing pushed. The run branch is the review branch.
2. Each landed task branch is moved to its spot on the run branch, so task k holds tasks 1 to k. Before any push, the spec and plan files the run committed are taken out of tracking with `git rm --cached` and committed. Each branch is pushed and gets a pull request against the previous task's branch, the first against the base branch. The lead only reports.
3. As 2, then the lead merges the pull requests in order with a merge commit, each only after its checks pass, retargeting the next to the base branch. A conflict with a moved base branch goes to a fresh helper as in step 3 of Waves.
4. The steps confirmed in the summary.

### Retro and endings

When a `debug` report carried a `Class:` other than `none`, `retro` runs and the lead takes its recommended suggestion. A rule or pointer is written on the run branch. A check gets its spec written, not built, and is listed as next work.

Endings: `done` (every task landed), `partial` (some landed, some set aside or skipped), `paused` (a one-way door no start answer covers). The closing summary lists each task with its result and evidence, pull request links, the retro pick, the next run file, and a cleanup block.

### Cleanup block

Copy-paste commands, filled with this run's real paths and names, never run by the lead. `git worktree remove` for each worktree and `git branch -d` for each branch the run created, then `git worktree prune`. Option 1 keeps the run branch. Option 2 keeps remote branches and adds one commented `git push origin --delete` line per pull request. Option 3 deletes remote branches of merged pull requests and comments out the rest. Option 4 comments out anything uncertain. Set-aside task worktrees stay out of the active lines, with a comment saying why.

## Alternatives considered

- B: each helper runs the whole pipeline and builds its own steps. Rejected: it breaks `exec`'s rule that every step goes to a fresh helper.
- C: run `repl` once per task, one after another. Laziest, but no parallelism, which is the point of the request.
- Merge-based landing instead of cherry-pick. Cherry-pick matches `exec`'s waves and keeps the run branch straight for the stacked pull requests.

## Testing

`npm run generate`, then `npm run check` and `npm test`. A grep of `skills/multi-tasks/SKILL.md` for each token in Goals 2 and 3.

## Open questions

N/A: every question was settled by the user or decided and logged.
