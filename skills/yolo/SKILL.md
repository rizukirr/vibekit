---
name: yolo
description: "Use when the user types /vibekit:yolo: turns a goal into a task list the user reviews once, then builds it while the user is away, with no human input, one fresh session per task and independent tasks at the same time, each through repl's pipeline into its own pull request, merged once its checks pass, or straight onto the base branch in brave mode."
trigger: Invoked explicitly as a slash command, never fires on its own
gate: none
command: true
---

# yolo

You build a goal while the user is away. The user reviews one thing, the task list, and says go. After the go, nobody is asked anything until the run ends and you report the summary.

yolo runs in three modes, and the prompt says which:

- **Start mode** is what the user types. Anything that names neither of the other two is start mode.
- **Build mode** builds one task. The loop starts one fresh session for each task, and independent tasks run at the same time.
- **Step mode** lands finished tasks, one step in a fresh session. The loop never runs two of these at once.

The loop decides what runs. It starts every task whose `after` tasks have landed, as many as the free CPU, memory and disk allow, with no fixed maximum, and 3 when it cannot measure them. Four processor threads stay free for the user, or half on a small computer. Every session it starts joins one room shared by all yolo runs on this computer, and `hardware-care` says how they share it. `npx @rizukirr/vibekit room` shows who is in it. It keeps the deadline and max tasks, retries a session that died, and skips what waits on a task that was set aside.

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
full check: none
note: none

## Tasks

- [1] <a task, in one plain sentence> | after: none | state: todo
- [2] <a task> | after: 1 | state: pr open #12 | pr: <the pull request link> | rounds: 1
```

`mode` is `normal` or `brave`, and a file without it is `normal`. In normal mode each task goes through a pull request. In brave mode it goes straight onto the base branch. `deadline` is `none` or a local time written `YYYY-MM-DD HH:MM`. `max tasks` is `none` or a number. `status` is `review`, `ready`, `done` or `paused`. `last step` is the time, the action and the task number of the last step. `full check` is about the full tests, which the session that started the run does once after the last task: `none`, `running`, `passed <short commit>`, `failed <short commit>`, or `skipped, <why>` when the project has no tests. A file without this line comes from an older version, which has no such step, so there `verify` runs the full tests for each task. `note` says why the run paused and the first action on resume, or `none`.

A task sentence never contains ` | `. The fields after it are `name: value`, separated by ` | `. `after` is `none` or earlier task numbers separated by commas. `state` is one of `todo`, `building`, `built`, `pr open #<PR>`, `merged #<PR>`, `set aside` or `skipped`. In brave mode there is no pull request, so a finished task is `built` instead of `pr open`, and a landed one is `merged <short commit>`. A set-aside or skipped task carries a `note` field saying why. `rounds` counts fix rounds on a task whose checks failed while landing.

The task worktree is `<tasks file directory>/task-<task>`, on branch `yolo/<topic>-task-<task>`. The loop creates both.

The tasks file has one writer at a time: a step mode session while it runs, and the loop otherwise. Once the loop has exited, it is the session that started the run. A build mode session reads it and never writes it.

## Start mode

1. Check that the repo has an `origin` remote and that the working tree is clean. If one fails, say which in plain words and stop. Record the current branch as the base.
2. Add `.vibe-worktrees/` to `.git/info/exclude` if it is not there. Never edit `.gitignore`.
3. If the goal reads more than one way, invoke `brainstorm` with the goal and run its clarifying questions with the user until it reads one way. Stop it there, before any contract: each task gets its own later. A goal that already reads one way skips this step.
4. Invoke `decide` and split the goal into tasks without the user. A task is one thing a user could see or use, small enough for one contract. A task waits for another when it needs a file, an interface or a passing check the other produces, or when both would change the same files. Everything else is `after: none`, because those tasks are built at the same time.
5. Ask for the mode and both limits in one message, word for word, and wait for the reply:

```
How should finished tasks reach your base branch?

1. Normal (default): each task gets its own pull request, and I merge it once its checks pass.
2. Brave: no pull requests. I pull the latest base branch, fix any conflict on this machine, run the tests that cover the change here, and push straight to the base branch. Nobody reviews the code first, and your CI only runs after it is already in. The full tests run once, after the last task, so a break in some other part can sit in your base branch until then.

Two limits for this run. Both are optional: leave one out and the run keeps going until every task is done.

Deadline: a time like 07:00. When it comes, I finish the tasks I am working on and merge them, then stop. I start nothing new after the deadline.

Max tasks: how many tasks I start in this run, like 5. Fixing or merging a task does not count as a new one.
```

A mode the reply leaves out is normal. Never pick brave for the user. A time without a date means the next time the clock reads it.

In normal mode, check now that `gh auth status` passes and that `origin` is on GitHub. If one fails, say which in plain words and stop. Brave mode needs neither.

6. Write the tasks file with `status: review` and every task `state: todo`. Print it and wait for the user to edit it or reply go. A correction is a settled answer: rewrite the file and print it again.
7. On go, set `status: ready` and start the loop yourself, from the repository root, in the background and detached from this session, so it keeps running if the session closes. Fill in the runtime this session runs in (`claude`, `codex`, `opencode`, `agy` or `pi`) and the tasks file's directory:

```
nohup npx @rizukirr/vibekit yolo --runtime <runtime> --dir <directory> > <directory>/loop.out 2>&1 &
```

Then tell the user they can watch it in another terminal, from the repository root: `npx @rizukirr/vibekit status --dir <directory>`. It only reads the run's files.

When the goal gave runs in more than one repository, chain them in one detached shell, each starting only if the one before it exited 0, in the order their tasks wait on each other.

8. Watch the run until it ends, without spending a turn on anything that did not change. Start one background watcher with your runtime's background or monitor tool. It emits a line only when `progress.md` gains a line or the loop process exits, and does its own waiting in the shell. Never check on a timer by taking turns. Show the user the task list once right after the go, then again on each event. Read it from the tasks file, one line per task, marked by its state (a brave task shows its commit, such as `merged 4d7b0bb`), with the new `progress.md` line under it:

```
[x] 1 <task>: merged #12
[~] 2 <task>: PR #14 open, checks running
[~] 3 <task>: building
[ ] 4 <task>, after 3
[-] 5 <task>: set aside, <its note>
```

`merged` is `[x]`, `pr open`, `built` and `building` are `[~]`, `todo` is `[ ]`, and `set aside` and `skipped` are `[-]` with their note. If your runtime has a todo-list tool, keep it in step with the same states as well: `merged` done, `pr open`, `built` and `building` in progress, the rest pending. Read nothing else. When the loop process exits with `status: done`, do step 10 and then report the summary from the end of `loop.out`. If this session cannot wait, say that the loop runs on without it, and give the user the path of `loop.out` and the tasks file to read later. Say too that the full tests still have to run at the end, and that asking this session, or a new one, to do step 10 of yolo for that tasks file runs them.

9. Recover instead of stopping. When the run pauses, the loop exits without `status: done`, or a task is set aside, read `note`, the end of `loop.out`, and the log that `note` names once (`task-<task>.log` for a build, `steps.log` for landing), then:

- The cause is a one-way door in `decide` (GitHub refuses the merge or the push, `gh` is not logged in, secrets, a trust boundary, a new dependency the task's contract does not name): stop and tell the user what it is and the first thing to do. Only the user can open it.
- Anything else, such as a failed check, a crashed or hung session, a session that left no result, or a task `repl` capped: invoke `debug` on it, fix through `exec` in the task's worktree, set the task back to the state it was in before it failed, which is `building` for one that died while building, and `status: ready`, write the cause and the fix into `note`, and start the loop again the same way as step 7. Chained runs that did not start yet start after it.
- At most 2 recoveries per run. A third failure is a dead end: stop and tell the user what failed each time.

10. Run the full tests yourself, once, when every task is done: the loop ended with `status: done`, the recoveries of step 9 are over, and at least one task is merged. With chained runs, wait for the last one and do this for each repository. Skip it when `full check` already says `passed` or `skipped`, or the line is not there.

   1. Set `full check: running`. Run `git fetch origin` and `git worktree add -b yolo/<topic>-full-check <tasks file directory>/full-check origin/<base>`, and install the dependencies there. When an earlier session left that worktree, carry on in it.
   2. Run the project's full test suite in it, in the background, through `npx @rizukirr/vibekit check '<command>'`. Let it finish.
   3. On failures, list them all and invoke `quick` in that worktree to fix them together. The go is already given: where `quick` would ask about the size, the answer is "quick anyway". It runs the covering tests while it works and the full tests once at the end. A one-way door in `decide`, or a point where `quick` stops, ends this step: set `full check: failed <short commit>`, keep the worktree, and tell the user what still fails and the first thing to do.
   4. Land the fix, if there is one, the way the mode lands a task. In normal mode, push the branch, open a pull request and squash-merge it once its checks pass. In brave mode, commit, run `git fetch origin` and `git rebase origin/<base>`, run the covering tests again if the base branch moved, and run `git push origin HEAD:<base>`, never with a force flag.
   5. Set `full check: passed <short commit>`, or `skipped, <why>` when the project has no tests. Remove the worktree and its branch, and put the result in the report.

## What the go allows

In both modes, the go also permits the loop to clean up the tasks file directory at the end, as Handoff says.

In normal mode, the go permits exactly these, for this run: pushing branches yolo created, opening pull requests from them against the base branch, squash-merging them, and deleting their worktrees and their local and remote branches after the merge.

In brave mode, the go permits exactly these, for this run: pushing finished tasks, and the fix for the full tests at the end, to the base branch as plain fast-forward pushes, and deleting the worktrees and local branches yolo created once their task has landed.

Never push to the base branch directly in normal mode. Never force-push the base branch in any mode. Never merge with `--admin`, and never go past branch protection. Never force-push a branch yolo did not create. Every other one-way door in `decide` still pauses.

## Build mode

The prompt names the task. Other sessions are building other tasks right now, so touch nothing outside this task's worktree and its own files beside it.

1. Invoke `decide` and `hardware-care`, and read the tasks file. Never write it.
2. Work in the task's worktree. If it already holds commits or a units file for this task, an earlier session died part-way: carry on from there. Install the project's dependencies there the way the base branch has them, such as `npm ci`. Build output stays inside the worktree, so it goes when the worktree goes. A checkout of another repository the task needs is a `git worktree add --detach` directly in the tasks file directory.
3. Invoke `repl` with the task sentence. This is a yolo build, so `verify` runs the tests that cover the change and leaves the full tests to the session that started the run. Skip its set up step: the worktree is its run branch. The go is already given, so print the summary and continue without waiting. If `retro` fires, take its recommended suggestion as the user's pick. Keep the contract at `<tasks file directory>/task-<task>.contract.md`, the units file beside it as `task-<task>.units.md`, the decision log at `<tasks file directory>/task-<task>.decisions.tsv` and any resume note at `<tasks file directory>/task-<task>.resume.md`.
4. When `repl` ends `done` in normal mode, push the branch with `git push -u origin <branch>` and open a pull request against the base with `gh pr create`, its body written from the contract as `verify` says. In brave mode push nothing: step mode lands it.
5. As the last thing you do, write the result file the prompt names, one field on each line, and exit:

```
state: <pr open #14 | built | set aside>
pr: <the pull request link, or leave the line out>
note: <why it was set aside and the path of its resume note, or none>
progress: <one or two sentences: what happened and what comes next>
```

`built` is for brave mode. A run that ends `paused` or `capped` is `set aside`. If GitHub or the remote refuses the push or the pull request, or `gh` is not logged in, write only `pause: <what is wrong and the first action on resume>`: every other task would hit it too, so the loop stops the run.

A session that ends without this file counts as failed, and the loop starts the task again.

## Step mode

Invoke `decide` and `hardware-care`. Read the tasks file, run `git fetch`, and refresh every `pr open` task with `gh pr view`. A pull request someone merged by hand becomes `merged #<PR>`. A closed one becomes `set aside` with that as its note.

Then take the first of the actions below that applies, write `last step` and every changed state into the tasks file, append one line to `progress.md` beside it, and exit. One step, one action. Leave every task that is `todo` or `building` as it is: other sessions are building those. The line is the time, the action, the task number, and one or two sentences of what happened and what comes next, such as `2026-12-05 14:58 land 2: PR #14 merged, task 3 can start`. It is the only thing the lead reads about this step.

### 1. Land

The queue is every task in `pr open` or `built`. Its front is the lowest-numbered one whose checks have finished, or the lowest-numbered one when none has. Look at the front only. In brave mode, do Land in brave mode below instead of this list:

- Its checks passed and it merges cleanly: run `gh pr merge <PR> --squash --delete-branch`, then `git worktree remove` its worktree, `git branch -D yolo/<topic>-task-<task>`, and delete the remote branch if it is still there. Set `merged #<PR>`. `-D` is safe here because the squash commit is on the base branch, and it only ever touches a `yolo/` branch this run created.
- It conflicts with the base branch: in its worktree, rebase onto `origin/<base>`, resolve keeping the intent of both sides, run every unit check in its units file and every done check in its contract, then `git push --force-with-lease`.
- A check failed: invoke `debug` on the failure, fix through `exec` as `repl` does, push, and add one to `rounds`. When `rounds` reaches 3, set it `set aside` with a note. The loop skips what waits on it.
- No checks reported, 2 minutes or more after its last push: the repo has no CI, so merge it as above. Its `verify` passed before the pull request opened.
- Its checks are still running: go on to Wait.

#### Land in brave mode

Work in the task's worktree.

1. Pull: run `git fetch origin`, put the task into one commit with `git reset --soft $(git merge-base HEAD origin/<base>)` and `git commit`, its message saying what the task does, then `git rebase origin/<base>`. One commit per task keeps the base branch's history readable. On a conflict, resolve it keeping the intent of both sides and run `git rebase --continue`.
2. Check: run the project's build or check command, the tests that cover the task's diff as `verify` picks them, every unit check in the task's units file, and every done check in its contract, each through `npx @rizukirr/vibekit check '<command>'`. When the base branch did not move, this is the code `verify` saw, and those that passed there are not run again. When it moved, they all run, with the tests that cover the files both sides changed. Never run the full tests here: the session that started the run does that once, at the end. Let every one finish. On failures, list them all, then invoke `debug` on them, fix them together through `exec` as `repl` does, add one to `rounds`, and start again from 1. When `rounds` reaches 3, set the task `set aside` with a note.
3. Push: run `git push origin HEAD:<base>`, never with a force flag. `[rejected]` means someone pushed in between, so start again from 1. After 3 of those in a row, pause the run. `[remote rejected]`, or a login failure, is a door: pause the run.
4. Run `git worktree remove` on the worktree from the repository root and `git branch -D yolo/<topic>-task-<task>`, and set `merged <short commit>`. `-D` is safe here because the commit is on the base branch.

### 2. Wait

Nothing could land and a task is in `pr open`: run `gh pr checks <front PR> --watch`, then exit. The next step lands it. Give up after 10 minutes and exit anyway, because the loop starts no new task while you wait.

## Pausing the run

A one-way door met inside a task's `repl` sets only that task aside, and the run goes on. When the run pauses, tasks already building finish first. A door met while landing pauses the whole run, because every later pull request would hit it too: GitHub refuses the merge, `gh` is not logged in, or the remote refuses a push. A brave push that only lost a race is retried first, as Land in brave mode says. Set `status: paused`, write the door and the first action on resume into `note`, and exit.

## Never

- Never land a task before the ones it waits for, or one whose checks failed.
- Never write the tasks file in build mode.
- Never wait for a person in build or step mode.
- Never delete the worktree or branch of a set-aside task. `debug` needs it when the user is back.

## Handoff

None. When the loop stops, it prints the summary and the cleanup block, and start mode reports them after the full tests. A run that ends `done` with no task set aside also removes what its sessions left in the tasks file directory: worktrees with nothing unsaved or unpushed, and build output. It prints one line for each, with the reason for any it kept.
