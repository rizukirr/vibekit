---
title: yolo
date: 2026-12-02
status: approved
---

# yolo: Design

## Problem

A vibekit run stops at the user: `repl` never pushes, opens a pull request or merges, and every run handles one intent. A user who wants a goal built overnight has to come back after each task to integrate it and start the next one. There is no way to hand the agent a list of tasks before bed and wake up to merged work.

## Goals

1. `/vibekit:yolo <goal>` runs `brainstorm` with the user when the goal reads more than one way, and skips straight to the split when it reads one way. Observable: a two-way goal produces at least one clarifying question before any `tasks.md` exists.
2. Start mode splits the goal into tasks without asking the user, each task one thing a user could see or use, each naming the tasks it waits for. Observable: `tasks.md` lists every task with an `after` field, empty or naming earlier task numbers only.
3. Before writing `tasks.md`, start mode asks for a deadline and for max tasks, explaining each in plain words, and both default to no limit. Observable: the question text contains both explanations, and an empty reply writes `deadline: none` and `max tasks: none`.
4. Start mode writes `tasks.md` with the goal, deadline, max tasks and status at the top, waits for the user to review it or say go, and on go prints the exact loop command for the user's runtime and ends without starting the loop. Observable: no headless session starts before the user's go, and the printed command runs as pasted.
5. `npx @rizukirr/vibekit yolo --runtime <id> [--dir <path>]` runs steps until `tasks.md` says `done` or `paused`, starting one fresh headless session per step. Observable: `tests/yolo.test.mjs` with a fake runtime shows one session per step and an exit after the status turns `done`.
6. Each step does exactly one of land, build, wait or finish, in that priority, as the Approach describes. Observable: the end-to-end run's session logs each show one action.
7. Pull requests merge to the base branch in task order, never out of order, only after CI passes, or two minutes after the last push with no checks reported. Observable: in the end-to-end run, task 2's merge commit comes after task 1's on `main`, and no merged PR has a failed check.
8. After a merge, the step removes the task's worktree, deletes its local branch and deletes its remote branch. Observable: after the end-to-end run, `git worktree list`, `git branch --list 'yolo/*'` and `git ls-remote --heads origin 'yolo/*'` show nothing for merged tasks.
9. A red PR gets at most 3 fix rounds through `debug` and `exec`, then is set aside with a note, and every task waiting on it is skipped. Observable: `tasks.md` shows the round count and the note, and dependents read `skipped`.
10. Once the deadline passes, no new task starts, and PRs already open still land. Once max tasks are started, no new task starts. Observable: `tests/yolo.test.mjs` shows the loop exits after the deadline once nothing is in flight, and the step skill's build rule names both limits.
11. The loop stops with status `paused` after 3 failed steps in a row, and kills a session that passes its time limit, 2 hours by default. Observable: `tests/yolo.test.mjs` covers both with a fake runtime that fails and one that hangs.
12. On Antigravity, the loop runs a shell check before the first step and refuses with a plain reason if it fails. Observable: `tests/yolo.test.mjs` with a fake `agy` that denies the check shows the refusal and no step.
13. When the loop stops, it prints a summary from `tasks.md` (each task with its PR link, set-aside reason or the task it waited for) and a cleanup block for worktrees it left, which it never runs. Observable: the end-to-end run prints both, and the cleanup block lists only set-aside tasks.
14. Anything after `--` on the loop's command line is passed to every runtime session, so `npx @rizukirr/vibekit yolo --runtime claude -- --plugin-dir <path> --model sonnet` loads a local plugin and a cheaper model. Observable: `tests/yolo.test.mjs` shows the extra arguments in every runtime's command, and for Claude Code before `--allowedTools`.

## Non-goals

- Running tasks as parallel sessions. One step runs at a time. Running ahead covers the CI wait only.
- Merging past branch protection, required reviews or failed checks.
- Picking tasks from GitHub issues or any source other than `tasks.md`.
- Relying on runtime auto-compact. Each step is a fresh session that reads its state from disk.

## Constraints

- Supported runtimes: Claude Code, Codex, opencode, Antigravity and pi. Codex runs with its sandbox off, because its default sandbox makes `.git` read-only. Antigravity refuses unless the shell check passes, because `agy -p` denies shell commands today.
- The user's go on `tasks.md` permits exactly four things: pushing branches yolo created, opening PRs from them, squash-merging them, and deleting their local and remote branches and worktrees after merge. Every other one-way door in `decide` holds. Never push to the base branch directly, never merge with `--admin`, never force-push a branch yolo did not create.
- A one-way door met while building a task sets that task aside and the run continues. A one-way door met while landing (merge refused, `gh` not authenticated, push rejected) pauses the whole run.
- `tasks.md` and session logs live under `.vibe-worktrees/yolo/<topic>/`, excluded through `.git/info/exclude`, never `.gitignore`.
- Spec and plan files a task commits are taken out of tracking before its branch is pushed, so they never reach the base branch.
- Merges are squash merges, matching this repo's history.
- No new runtime dependency. The loop uses Node's stdlib and the `gh` and `git` CLIs.
- Run limits per task: `repl`'s own, at most 3 verify rounds and $0 on paid runs.

## Approach

Three parts.

The `yolo` skill (`skills/yolo/SKILL.md`, `command: true`) has a start mode and a step mode.

Start mode, typed by the user: check that `gh auth status` passes, the repo has a GitHub remote, the tree is clean, and record the current branch as the base. If the goal reads more than one way, run `brainstorm` with the user until it reads one way. Then split it into tasks through `decide`, as `repl` does for brainstorm questions. Ask for the deadline and max tasks, explaining that at the deadline the agent finishes and merges what is in flight and starts nothing new, and that max tasks is how many tasks it starts tonight, with fixes and merges not counted. Write `tasks.md`, wait for review or go, then print the loop command and end.

Step mode, invoked only by the loop: `git fetch`, refresh every task's state from `gh`, then take the first that applies.

1. Land. The front of the queue is the lowest-numbered task with an open PR. Set-aside and skipped tasks leave the queue. CI passed and mergeable: squash-merge, then remove the worktree, `git branch -D` the local branch and delete the remote branch. Conflict: rebase onto the base branch, resolve, rerun the plan's verify clauses, push with `--force-with-lease`. CI failed: `debug`, fix through `exec`, push, count the round, set aside at the third. No checks two minutes after the last push: merge as above. CI running: fall through.
2. Build. The next `todo` task whose blockers are all `merged`, while max tasks and the deadline allow. Worktree off the base branch as the remote has it, `repl`'s pipeline with the go given and retro taking its recommended pick, specs and plans out of tracking, push, open the PR. `repl` ending `paused` or `capped` sets the task aside.
3. Wait. `gh pr checks <front PR> --watch`, then exit.
4. Finish. Nothing open and nothing buildable: status `done`.

Each step writes the new state into `tasks.md` and exits.

The loop (`bin/yolo.mjs`), reached as `npx @rizukirr/vibekit yolo` through a first-argument dispatch in `bin/install.mjs`, holds a table of headless commands per runtime, checks `tasks.md` status and the deadline between sessions, applies the session time limit and the 3-failures stop, and prints the summary and cleanup block at the end.

Pushback outcome: I proposed strictly serial tasks (build, PR, wait, merge, next) to avoid unattended conflict fixes. The user kept running ahead past CI waits, because merges stay in task order and so conflicts are resolved one rebase at a time.

## Alternatives considered

- Only the skill, with a shell loop the user pastes. Zero code, but the deadline and max tasks would be enforced by the agent alone, and Windows shells need separate lines. Rejected for the loop script, because a safety limit enforced in code cannot be argued past.
- One long session relying on auto-compact. All five runtimes have auto-compact in their code, unproven in headless mode, and a summary loses details such as which fix was already tried. Rejected for fresh sessions per step.
- A stop hook in the style of `ralph-loop`. Needs a change under `hooks/` proven on Windows CI and behaves differently per runtime. Rejected.
- A task file written by hand as the only source. Kept as an option, since the loop only reads the file, but start mode writes it from a goal by default.

## Testing

- `tests/yolo.test.mjs`: the loop with a fake runtime script that edits `tasks.md`. Covers stopping on `done` and `paused`, no step after the deadline with nothing in flight, the 3-failures stop, killing a hung session, the per-runtime command table and the Antigravity refusal.
- `tests/yolo.test.mjs`: the `tasks.md` parser reads the header and every task state and `after` field.
- `npm run generate`, then `npm run check` and `npm test`, which include the `plain` and `terse` lint tests over every skill.
- One end-to-end run by hand on a throwaway GitHub repository: two tasks, the second after the first, a CI job that sleeps about 60 seconds. Pass is both PRs merged in order, no `yolo/*` branch or worktree left, status `done`.

## Open questions

N/A: every question was settled in the brainstorm.
