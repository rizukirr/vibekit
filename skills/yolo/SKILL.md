---
name: yolo
description: "Use when the user types /vibekit:yolo: turns a goal into a task list the user reviews once, then builds it while the user is away, with no human input, one fresh session per step, each task through repl's pipeline into its own pull request, merged in task order once its checks pass, or straight onto the base branch in brave mode."
trigger: Invoked explicitly as a slash command, never fires on its own
gate: none
command: true
---

# yolo

You build a goal while the user is away. The user reviews one thing, the task list, and says go. After the go, nobody is asked anything until the run ends and you report the summary.

yolo runs in two modes. Start mode is what the user types. Step mode is what the loop starts, once per step, in a fresh session. A prompt that says step mode and names a tasks file is step mode. Anything else is start mode.

## The tasks file

One run, one file: `.vibe-worktrees/yolo/<topic>/tasks.md`, the topic taken from the goal in kebab case. The loop parses it, so keep this exact shape:

```
# yolo: <topic>

goal: <the goal, in one sentence>
base: <the base branch>
mode: normal
deadline: none
max tasks: none
status: review
last step: none
note: none

## Tasks

- [1] <a task, in one plain sentence> | after: none | state: todo
- [2] <a task> | after: 1 | state: pr open #12 | pr: <the pull request link> | rounds: 1
```

`mode` is `normal` or `brave`, and a file without it is `normal`. In normal mode each task goes through a pull request. In brave mode it goes straight onto the base branch. `deadline` is `none` or a local time written `YYYY-MM-DD HH:MM`. `max tasks` is `none` or a number. `status` is `review`, `ready`, `done` or `paused`. `last step` is the time, the action and the task number of the last step. `note` says why the run paused and the first action on resume, or `none`.

A task sentence never contains ` | `. The fields after it are `name: value`, separated by ` | `. `after` is `none` or earlier task numbers separated by commas. `state` is one of `todo`, `building`, `pr open #<PR>`, `merged #<PR>`, `set aside` or `skipped`. In brave mode there is no pull request, so `pr open` never appears and a landed task is `merged <short commit>`. A set-aside or skipped task carries a `note` field saying why. `rounds` counts fix rounds on a task whose checks failed while landing.

The task worktree is `<tasks file directory>/task-<task>`, on branch `yolo/<topic>-task-<task>`.

## Start mode

1. Check that the repo has an `origin` remote and that the working tree is clean. If one fails, say which in plain words and stop. Record the current branch as the base.
2. Add `.vibe-worktrees/` to `.git/info/exclude` if it is not there. Never edit `.gitignore`.
3. If the goal reads more than one way, invoke `brainstorm` with the goal and run its clarifying questions with the user until it reads one way. Stop it there, before any spec: each task gets its own spec later. A goal that already reads one way skips this step.
4. Invoke `decide` and split the goal into tasks without the user. A task is one thing a user could see or use, small enough for one spec and one plan. A task waits for another when it needs a file, an interface or a passing check the other produces.
5. Ask for the mode and both limits in one message, word for word, and wait for the reply:

```
How should finished tasks reach your base branch?

1. Normal (default): each task gets its own pull request, and I merge it once its checks pass.
2. Brave: no pull requests. I pull the latest base branch, fix any conflict on this machine, run the checks here, and push straight to the base branch. Nobody reviews the code first, and your CI only runs after it is already in.

Two limits for this run. Both are optional: leave one out and the run keeps going until every task is done.

Deadline: a time like 07:00. When it comes, I finish the task I am working on and merge it, then stop. I start nothing new after the deadline.

Max tasks: how many tasks I start in this run, like 5. Fixing or merging a task does not count as a new one.
```

A mode the reply leaves out is normal. Never pick brave for the user. A time without a date means the next time the clock reads it.

In normal mode, check now that `gh auth status` passes and that `origin` is on GitHub. If one fails, say which in plain words and stop. Brave mode needs neither.

6. Write the tasks file with `status: review` and every task `state: todo`. Print it and wait for the user to edit it or reply go. A correction is a settled answer: rewrite the file and print it again.
7. On go, set `status: ready` and start the loop yourself, from the repository root, in the background and detached from this session, so it keeps running if the session closes. Fill in the runtime this session runs in (`claude`, `codex`, `opencode`, `agy` or `pi`) and the tasks file's directory:

```
nohup npx @rizukirr/vibekit yolo --runtime <runtime> --dir <directory> > <directory>/loop.out 2>&1 &
```

When the goal gave runs in more than one repository, chain them in one detached shell, each starting only if the one before it exited 0, in the order their tasks wait on each other.

8. Watch the run until it ends, without spending a turn on anything that did not change. Start one background watcher with your runtime's background or monitor tool. It emits a line only when `progress.md` gains a line or the loop process exits, and does its own waiting in the shell. Never check on a timer by taking turns. Show the user the task list once right after the go, then again on each event. Read it from the tasks file, one line per task, marked by its state (a brave task shows its commit, such as `merged 4d7b0bb`), with the new `progress.md` line under it:

```
[x] 1 <task>: merged #12
[~] 2 <task>: PR #14 open, checks running
[~] 3 <task>: building
[ ] 4 <task>, after 3
[-] 5 <task>: set aside, <its note>
```

`merged` is `[x]`, `pr open` and `building` are `[~]`, `todo` is `[ ]`, and `set aside` and `skipped` are `[-]` with their note. If your runtime has a todo-list tool, keep it in step with the same states as well: `merged` done, `pr open` and `building` in progress, the rest pending. Read nothing else. When the loop process exits, report the summary from the end of `loop.out`. If this session cannot wait, say that the loop runs on without it, and give the user the path of `loop.out` and the tasks file to read later.

9. Recover instead of stopping. When the run pauses, the loop exits without `status: done`, or a task is set aside, read `note`, the end of `loop.out` and `steps.log` once, then:

- The cause is a one-way door in `decide` (GitHub refuses the merge or the push, `gh` is not logged in, secrets, a trust boundary, a new dependency the task's spec does not name): stop and tell the user what it is and the first thing to do. Only the user can open it.
- Anything else, such as a failed check, a crashed or hung session, a session that left the tasks file unchanged, or a task `repl` capped: invoke `debug` on it, fix through `exec` in the task's worktree, set the task back to the state it was in before it failed and `status: ready`, write the cause and the fix into `note`, and start the loop again the same way as step 7. Chained runs that did not start yet start after it.
- At most 2 recoveries per run. A third failure is a dead end: stop and tell the user what failed each time.

## What the go allows

In normal mode, the go permits exactly these, for this run: pushing branches yolo created, opening pull requests from them against the base branch, squash-merging them, and deleting their worktrees and their local and remote branches after the merge.

In brave mode, the go permits exactly these, for this run: pushing finished tasks to the base branch as plain fast-forward pushes, and deleting the worktrees and local branches yolo created once their task has landed.

Never push to the base branch directly in normal mode. Never force-push the base branch in any mode. Never merge with `--admin`, and never go past branch protection. Never force-push a branch yolo did not create. Every other one-way door in `decide` still pauses.

## Step mode

Invoke `decide`. Read the tasks file, run `git fetch`, and refresh every `pr open` task with `gh pr view`. A pull request someone merged by hand becomes `merged #<PR>`. A closed one becomes `set aside` with that as its note.

Then take the first of the actions below that applies, write `last step` and every changed state into the tasks file, append one line to `progress.md` beside it, and exit. One step, one action. The line is the time, the action, the task number, and one or two sentences of what happened and what comes next, such as `2026-12-05 14:58 build 2: PR #14 open, CI running, task 3 waits for it`. It is the only thing the lead reads about this step.

In brave mode nothing is ever in `pr open`, so Land and Wait never apply: Build lands its own task.

### 1. Land

The front of the queue is the lowest-numbered task in `pr open`. Set-aside and skipped tasks are out of the queue. Look at the front only:

- Its checks passed and it merges cleanly: run `gh pr merge <PR> --squash --delete-branch`, then `git worktree remove` its worktree, `git branch -D yolo/<topic>-task-<task>`, and delete the remote branch if it is still there. Set `merged #<PR>`. `-D` is safe here because the squash commit is on the base branch, and it only ever touches a `yolo/` branch this run created.
- It conflicts with the base branch: in its worktree, rebase onto `origin/<base>`, resolve keeping the intent of both sides, run every `→ verify:` clause of its plan, then `git push --force-with-lease`.
- A check failed: invoke `debug` on the failure, fix through `exec` as `repl` does, push, and add one to `rounds`. When `rounds` reaches 3, set it `set aside` with a note, and set every task that waits on it, directly or through another task, to `skipped` with a note naming it.
- No checks reported, 2 minutes or more after its last push: the repo has no CI, so merge it as above. Its `verify` passed before the pull request opened.
- Its checks are still running: go on to Build.

### 2. Build

Skip this action once max tasks tasks have left `todo`, or once the deadline has passed. Otherwise pick the lowest-numbered `todo` task whose `after` tasks are all `merged`.

1. Set it `building` and save the tasks file.
2. Run `git worktree add -b yolo/<topic>-task-<task> <tasks file directory>/task-<task> origin/<base>`, then install the project's dependencies there the way the base branch has them, such as `npm ci`.
3. In that worktree, invoke `repl` with the task sentence. Skip its set up step: the worktree is its run branch. The go is already given, so print the summary and continue without waiting. If `retro` fires, take its recommended suggestion as the user's pick. Keep the decision log at `<tasks file directory>/task-<task>.decisions.tsv` and any resume note at `<tasks file directory>/task-<task>.resume.md`.
4. When `repl` ends `done`, take every spec and plan file the task committed out of tracking with `git rm --cached` and commit that. Then move those files, keeping their paths under `docs/`, into `<tasks file directory>/task-<task>.docs/`, so the worktree holds no untracked files and `git worktree remove` works after the merge. In brave mode, go on to Land in brave mode below, in this same step. In normal mode, push the branch, open a pull request against the base with `gh pr create`, and set `pr open #<PR>` and `pr: <link>`.
5. When `repl` ends `paused` or `capped`, set the task `set aside` with a note pointing at its resume note, and skip the tasks that wait on it as Land does.

#### Land in brave mode

Work in the task's worktree.

1. Pull: run `git fetch origin`, put the task into one commit with `git reset --soft $(git merge-base HEAD origin/<base>)` and `git commit`, its message saying what the task does, then `git rebase origin/<base>`. The one commit keeps specs and plans out of the base branch's history. On a conflict, resolve it keeping the intent of both sides and run `git rebase --continue`.
2. Check: run every `→ verify:` clause of the task's plan, from `<tasks file directory>/task-<task>.docs/`, and the project's full test and check commands. Nothing else checks this code before it is in. On a failure, invoke `debug` on it, fix through `exec` as `repl` does, add one to `rounds`, and start again from 1. When `rounds` reaches 3, set the task `set aside` with a note and skip the tasks that wait on it as Land does.
3. Push: run `git push origin HEAD:<base>`, never with a force flag. `[rejected]` means someone pushed in between, so start again from 1. After 3 of those in a row, pause the run. `[remote rejected]`, or a login failure, is a door: pause the run.
4. Run `git worktree remove` on the worktree from the repository root and `git branch -D yolo/<topic>-task-<task>`, and set `merged <short commit>`. `-D` is safe here because the commit is on the base branch.

### 3. Wait

Nothing landed and nothing was built, and a task is in `pr open`: run `gh pr checks <front PR> --watch`, then exit. The next step lands it.

### 4. Finish

No task is `building` or `pr open`, and nothing can be built: set `status: done`.

## Pausing the run

A one-way door met inside a task's `repl` sets only that task aside, and the run goes on. A door met while landing pauses the whole run, because every later pull request would hit it too: GitHub refuses the merge, `gh` is not logged in, or the remote refuses a push. A brave push that only lost a race is retried first, as Land in brave mode says. Set `status: paused`, write the door and the first action on resume into `note`, and exit.

## Never

- Never land a task out of order, or one whose checks failed.
- Never start a task past the deadline or past max tasks.
- Never wait for a person in step mode.
- Never delete the worktree or branch of a set-aside task. `debug` needs it when the user is back.

## Handoff

None. When the loop stops, it prints the summary and the cleanup block, and start mode reports them.
