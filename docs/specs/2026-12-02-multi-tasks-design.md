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
3. The skill runs each task as a separate headless session with the measured command per runtime. Observable: the file contains `claude -p --permission-mode acceptEdits --allowedTools Bash Agent Skill`, `codex exec -s danger-full-access`, `opencode run`, `agy -p` and `pi -p`.
4. The skill carries the run as designed. Observable: the file contains each of: `decide`, `brainstorm`, `repl`, `retro`, `at most 3`, `.vibe-worktrees/<topic>.decisions.tsv`, `multi-tasks/<topic>`, `go`, `git worktree remove`, `git branch -d`, `git rm --cached`, and the ending names `done`, `partial` and `paused`.
5. `decide` and `brainstorm` name `multi-tasks` as a caller. Observable: their `trigger` lines, and `decide`'s scope sentence, name `multi-tasks`.
6. The opencode install text lists `/vibekit:multi-tasks` among the slash commands. Observable: `runtimes/opencode.mjs` and the generated `.opencode/INSTALL.md` name it after `npm run generate`.
7. `README.md` names `multi-tasks` in one sentence beside its `repl` sentence.
8. `npm run check` exits 0 and `npm test` exits 0.

## Non-goals

- No eval scenarios: running them is a paid run.
- No change to `exec`, `verify`, `debug`, `plan`, `repl` or `retro` bodies. A task session runs `repl`, and the session prompt answers what `repl` would wait on.
- `quick`'s gate does not offer `multi-tasks`.
- The lead never runs the cleanup block.

## Constraints

- Every edited string obeys `plain`, which `npm test` checks.
- Generated files change only through `npm run generate`.
- No shipped file names an outside source.
- Run limits: at most 3 verify rounds, at most $0 on paid runs.

## Approach

Pushback: a helper started with a runtime's agent tool cannot start helpers of its own (measured on Claude Code), so it cannot run `exec`. The user picked separate sessions: the lead starts one headless session per task from the shell, and each session is a top-level agent that runs the whole pipeline with its own helpers.

Measured on 2026-12-02 in scratch repos, each headless session ran a shell command, started a helper, and committed in a git worktree:

| Runtime | Task session | Helpers inside it |
|---|---|---|
| Claude Code | `claude -p --permission-mode acceptEdits --allowedTools Bash Agent Skill` | its agent tool |
| Codex | `codex exec -s danger-full-access` (its default sandbox makes `.git` read-only, so commits fail) | its agent tool |
| opencode | `opencode run` | its agent tool |
| Antigravity | `agy -p` | its agent tool |
| pi | `pi -p` | none built in. A `pi -p` session started `pi -p` from its shell and got the reply, so the session prompt tells it to start helpers that way |

### Start

1. Invoke `decide`. Add `.vibe-worktrees/` to `.git/info/exclude`. Start the log at `.vibe-worktrees/<topic>.decisions.tsv`.
2. Ask both start questions in one message: task cap (3, 5 or other) and landing option, defaults 5 and 1. An other cap is the number the user gives, or no limit. Both answers are settled for the run. A landing answer of 2, 3 or 4 is the user's explicit permission for the pushes, pull requests and merges it names, and nothing beyond them.

### Split and the go

The lead brainstorms alone through `decide`, only to the depth of the split: each task one thing a user could see or use, with the tasks it waits for. More tasks than the cap: the first ones in dependency order are this run, the rest go to `.vibe-worktrees/<topic>.next.md`.

The summary shows each task in one plain sentence, the count against the cap, the tasks left for the next run, the landing option in plain words, the session command it will start each task with and that it runs without asking, and the limits. On Codex it adds that the sandbox is off. Option 3 adds `This will merge into main without you reviewing it.` Option 4 is rewritten as concrete steps, and a step that breaks a landing rule is flagged and the run waits. After `go`, nothing waits for the user until the closing summary.

### Waves

A wave is every task whose blockers have landed, at most 3 at a time. For each task the lead creates branch `multi-tasks/<topic>-task-<N>` in a worktree at `.vibe-worktrees/<topic>-task-<N>` and installs dependencies there. With options 1, 2 and 4 the task starts from the run branch `multi-tasks/<topic>`. With option 3 it starts from the base branch as the remote has it, so the blockers' merged pull requests are in it.

The lead starts the task session in the background from the shell, in the worktree, with its output to `.vibe-worktrees/<topic>-task-<N>.out`. The session prompt: invoke `repl` with the task, treat the go as given, take `retro`'s recommended suggestion if it fires, never wait for a person, and, for options 2 and 3, finish by taking specs and plans out of tracking, pushing the branch and opening a pull request against the base the lead names. On pi it adds that a helper is a `pi -p` session started from the shell.

When a session ends, its `repl` report's ending decides. `done` lands. `paused` or `capped` sets the task aside with its resume note, and every task waiting for it is skipped.

### Landing

Option 1 and option 2: cherry-pick the task onto the run branch in task order and run its plan's clauses there. Option 2 pull requests of dependent tasks target the base branch and say which pull requests to merge first. Option 3: the lead merges each pull request with a merge commit once its checks pass, in task order. Option 4: the confirmed steps.

A conflict or a failed clause goes to a fresh repair session in the task's worktree, which rebases onto the run branch or the base branch, runs `debug` on a failure and fixes through `exec`. A second failure sets the task aside. The lead never edits code or resolves a conflict.

Before any push, spec and plan files the run committed come out of tracking with `git rm --cached`. Nothing is pushed to the base branch directly, no branch the run did not create is force-pushed, and no pull request merges before its checks pass.

### Endings and cleanup

Endings: `done` (every task landed), `partial` (one or more set aside or skipped), `paused` (a one-way door no start answer covers). The closing summary lists each task with its result and evidence, pull request links, retro picks, the next run file and the logs, then a cleanup block of copy-paste commands with this run's real paths: `git worktree remove` and `git branch -d` only, never `--force` or `-D`, then `git worktree prune`. Option 1 keeps the run branch. Option 2 keeps remote branches and comments the deletes for after each merge. Option 3 deletes merged branches after `git pull --ff-only`. Option 4 comments out anything uncertain. Set-aside work stays, commented with why.

## Alternatives considered

- Helpers plan, lead builds. Works with agent-tool helpers, but the lead runs every task's build, and the user wanted each task's helper to run the whole pipeline.
- Helpers build their own steps. Breaks `exec`'s rule that every step goes to a fresh helper.
- Run `repl` once per task, one after another. No parallelism.

## Testing

`npm run generate`, then `npm run check` and `npm test`. A grep of `skills/multi-tasks/SKILL.md` for each token in Goals 2, 3 and 4.

## Open questions

N/A: every question was settled by the user or decided and logged.
