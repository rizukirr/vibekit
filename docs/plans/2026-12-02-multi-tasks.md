# multi-tasks: Implementation Plan

**Spec:** docs/specs/2026-12-02-multi-tasks-design.md
**Goal:** Ship a `multi-tasks` skill that splits a large goal into tasks, plans them in parallel helpers, builds and lands them in order after one go.
**Architecture:** One new skill file, picked up by `npm run generate` into the trigger tables, the README table, the opencode plugin and a command file. Two existing skills and the opencode install text name the new caller.

## Global constraints
- Every edited string obeys `plain`, which `npm test` checks.
- Generated files change only through `npm run generate`.
- No shipped file names an outside source.
- Run limits: at most 3 verify rounds, at most $0 on paid runs.

### Task 1: Add the multi-tasks skill → verify: `bash -c 'f=skills/multi-tasks/SKILL.md; for t in "name: multi-tasks" "gate: none" "command: true" "Invoked explicitly as a slash command, never fires on its own" "5 (default)" "Other (you describe: any number, or no limit)" "1. The lead merges every task into its own branch. You get one branch to review. (default)" "2. Each helper opens its own pull request. The lead only reports. You review and merge them." "3. Each helper opens its own pull request, and the lead merges them into main, fixing conflicts along the way." "4. Other (you describe what the agent should do)" decide brainstorm exec verify debug retro "at most 3" ".vibe-worktrees/<topic>.decisions.tsv" "multi-tasks/<topic>" go "git worktree remove" "git branch -d" "git rm --cached" done partial paused; do grep -qF -- "$t" "$f" || { echo "missing: $t"; exit 1; }; done; ! grep -nP "\x{2014}|\x{2013}|;|[\x{2018}\x{2019}\x{201C}\x{201D}]" "$f"; grep -q multi-tasks CLAUDE.md && test -f commands/multi-tasks.toml && npm run check && npm test'`

**Blocked by:** none

**Files:**
- Create: `skills/multi-tasks/SKILL.md`
- Create: `commands/multi-tasks.toml` (generated)
- Modify: `CLAUDE.md`, `AGENTS.md`, `rules/AGENTS.md`, `README.md`, `.opencode/plugins/vibekit.js`, `.vibekit-manifest` (generated)

- [ ] Step 1: Create `skills/multi-tasks/SKILL.md` with exactly this content (the run log header row is separated by tab characters):

~~~~markdown
---
name: multi-tasks
description: "Use when the user types /vibekit:multi-tasks: splits a goal too large for one plan into tasks, shows one summary and waits for a go, then plans the tasks in parallel helpers, builds and lands them in order, and ends with a summary and a cleanup block, with no human input after the go."
trigger: Invoked explicitly as a slash command, never fires on its own
gate: none
command: true
---

# multi-tasks

One goal too large for one spec, split into tasks that are planned side by side and landed in order. The user answers two questions at the start and reviews one summary. After the go, nobody is asked anything until the closing summary.

You are the lead. You split the goal, dispatch helpers, run the pipeline for each task and land the results. You never write a task's code, resolve a conflict or fix a finding yourself.

## 1. Start

1. Invoke `decide`. It stays on for the rest of the run.
2. Add `.vibe-worktrees/` to `.git/info/exclude` if it is not there. Never edit `.gitignore`.
3. Start the decision log at `.vibe-worktrees/<topic>.decisions.tsv`, the topic taken from the goal, with the header row `ts	phase	decision	why	evidence	result`.
4. Ask both start questions in one message, word for word, and wait for the reply:

```
How many tasks can this run build?
- 3
- 5 (default)
- Other (you describe: any number, or no limit)

When a task is finished, what should happen to it?
1. The lead merges every task into its own branch. You get one branch to review. (default)
2. Each helper opens its own pull request. The lead only reports. You review and merge them.
3. Each helper opens its own pull request, and the lead merges them into main, fixing conflicts along the way.
4. Other (you describe what the agent should do)
```

A question the reply leaves out takes its default. Both answers are settled for the run. A landing answer of 2, 3 or 4 is the user's explicit permission for the pushes, pull requests and merges it names, and for nothing beyond them. Every other one-way door in `decide` still pauses.

## 2. Split without the user

Invoke `brainstorm` with the goal and answer everything through `decide`, as `repl` section 2 does, but stop at the split. Do not design inside a task, and write no spec for the whole goal.

A task is one thing a user could see or use, small enough for one spec and one plan. For each task, name the tasks it waits for. A task waits for another when it needs a file, an interface or a passing check the other produces.

With more tasks than the cap, this run takes the first tasks in dependency order up to the cap. Write the rest to `.vibe-worktrees/<topic>.next.md`, each in one sentence with what it waits for, as the goal of the next run. Never fold two tasks into one to fit the cap. An other answer sets the cap to the number the user gave, and with no limit this run takes every task.

Log the split, with one row per task.

## 3. The summary

Print it and wait for the reply:

```
Summary
Build <the goal, in one plain sentence>, as <N> tasks (cap: <cap>):

1. <a task, in one plain sentence>
2. <a task>, after 1

Left for the next run: <the tasks, or none>
When a task is done: <the landing answer, in plain words>
Limits: at most 3 tasks at once, up to 3 review rounds per task, $0 on paid checks.

Reply "go" to start, or tell me what to change.
```

With option 3, add the line `This will merge into main without you reviewing it.` With option 4, write the answer out as the concrete steps you will take, so the user sees how you read it. A step that breaks a rule in section 6 is named in the summary, and the run waits until the user changes it.

Use plain words a 12-year-old would follow, with no file paths, function names or jargon unless the user used them.

A go accepts the split, the landing and the limits. Log it. From here nothing waits for the user until the closing summary. A correction is a settled answer: redo the split and print the summary again.

## 4. Set up

Create the run branch `multi-tasks/<topic>` in a worktree at `.vibe-worktrees/<topic>`, off the current branch. The current branch is the base branch. Every task lands on the run branch.

## 5. Waves

A wave is every task not yet landed or set aside whose blockers have all landed, in task order, at most 3. A task waiting for a task that was set aside or skipped is skipped, with a log row.

### Plan in parallel

For each task in the wave:

1. Create branch `multi-tasks/<topic>-task-<N>` in a worktree at `.vibe-worktrees/<topic>-task-<N>`, off the run branch's HEAD. Install the project's dependencies there the way the base branch has them, such as `npm ci`.
2. Dispatch one helper in the background, every task of the wave at once. Its prompt carries the task sentence, its worktree path, what landed tasks produced that it can build on, and these instructions: invoke `decide`, `lazy`, `terse` and `plain`. Run `brainstorm` and then `plan` alone in the worktree, as `repl` sections 2 to 4 do, answering every question through `decide`. Approve the spec with the run limits of at most 3 verify rounds and at most $0 on paid runs. Commit the spec and the plan on the task branch, force-adding them if their path is ignored. Keep the decision log at `.vibe-worktrees/<topic>-task-<N>.decisions.tsv`. Write no code. Return `planned` with the spec and plan paths, or `paused` with the door and the reason.

On some runtimes a helper cannot start helpers of its own, so planning is the whole of the helper's job. Building needs step helpers, and only you can start them.

If the runtime cannot dispatch helpers concurrently, plan the wave's tasks one at a time.

### Build

For each planned task, run `exec`, `verify` and `debug` in its worktree exactly as written. Answer in the user's seat by the table in `repl` section 5, and count rounds as `repl` section 6 does. Dispatch the step helpers of different tasks together. If the runtime cannot dispatch concurrently, build one task at a time.

A task that returns `paused`, or whose run would end `paused` or `capped` by `repl`'s endings, is set aside. Write its resume note to `.vibe-worktrees/<topic>-task-<N>.resume.md`, log it, and keep going with the other tasks. Never wait for the user mid-run.

### Land

In task order, for each task `verify` returned `ready` for:

1. Cherry-pick the task's commits onto the run branch: `git cherry-pick <fork point>..multi-tasks/<topic>-task-<N>`, the fork point being the run branch HEAD the task branch was created from.
2. Run every `→ verify:` clause of the task's plan on the run branch. A failure goes to `debug`, and its fix goes through `exec` in the task's worktree as a new task in its plan, then the task lands again.
3. On a conflict, run `git cherry-pick --abort`. Dispatch one fresh helper to rebase the task branch onto the run branch in the task's worktree, keeping the intent of both tasks. Run the task's clauses in the worktree, then land again. A second conflict sets the task aside.
4. Remove the task's worktree with `git worktree remove .vibe-worktrees/<topic>-task-<N>`, then point the task branch at its landed commit with `git branch -f multi-tasks/<topic>-task-<N> <landed commit>`. Each task branch now holds every task landed before it, and its own.

## 6. Landing

Before any push, take every spec and plan file this run committed out of tracking with `git rm --cached` and commit that on its own, so specs and plans never reach the base branch. Never push to the base branch directly. Never force-push a branch this run did not create. Never merge a pull request whose checks have not passed.

With option 1, nothing is pushed. The run branch is the branch to review.

With option 2, push each landed task branch and open its pull request against the branch of the task landed just before it, the first against the base branch. Each pull request then shows only its own task. You only report.

With option 3, do as option 2, then merge the pull requests in order with a merge commit, never a squash or a rebase, so the next pull request in the stack stays valid. Merge each one only after its checks pass, then retarget the next one to the base branch. A pull request with no checks counts as passed on `verify`'s `ready`. A conflict with a base branch that moved goes to a fresh helper, as in Land step 3.

With option 4, take the steps confirmed in the summary, under the rules above.

## 7. Retro

If a `debug` report in the run carried a `Class:` other than `none`, invoke `retro` on the run branch and take its recommended suggestion as the user's pick. A rule or a pointer is written as `retro` writes it. A check is written into `retro`'s check spec and committed, but not planned or built: list it as next work. With option 2 or 3, the closing summary says the retro commit sits on the run branch only.

## 8. Endings

- `done`: every task of this run landed.
- `partial`: at least one task was set aside or skipped.
- `paused`: a one-way door that no start answer covers. Write `.vibe-worktrees/<topic>.resume.md` with the goal, what landed, the current state and the first action on resume.

Before the closing summary, check that every evidence commit in every log exists with `git cat-file -e`, and that every row matches something that happened in this run.

## The closing summary

```
Ending:        done | partial | paused, and the run branch HEAD
Tasks:
  1. <task>: landed, <verify's verdict and evidence>
  2. <task>: set aside, <the reason and the resume note>
  3. <task>: skipped, waits for 2
Pull requests: <links in landing order, merged or open> | none
Retro:         <the suggestion taken, and where it was written> | none
Next run:      .vibe-worktrees/<topic>.next.md | none
Logs:          <the lead's log and each task's log>
```

Then print the cleanup block.

## The cleanup block

Print commands the user can copy and paste, filled with this run's real paths and branch names. Never run them yourself. List only worktrees and branches this run created.

```
# Cleanup: copy and paste when you are done reviewing
git worktree remove .vibe-worktrees/<topic>
git branch -d multi-tasks/<topic>-task-1
git branch -d multi-tasks/<topic>-task-2
git worktree prune
```

Use `git worktree remove` and `git branch -d`, never `--force` or `-D`. They refuse a worktree with uncommitted work and a branch whose work has not reached the current branch, so nothing unsaved is lost.

With option 1, the run branch stays, as a commented line to delete it after the user merges it. With option 2, remote branches stay because the open pull requests need them: add one commented `git push origin --delete <branch>` line and one commented `git branch -d <branch>` line per pull request, to run after it merges. With option 3, start with `git switch <base> && git pull --ff-only`, then delete the local and remote branch of every merged pull request, and comment out the rest. With option 4, comment out every line you are not sure of.

A task that was set aside keeps its worktree and branch: list them commented out, with a comment saying why. Its worktree is what `debug` needs on resume.

## Never

- Never write a task's code, resolve a conflict or fix a finding yourself.
- Never run more than 3 tasks at once.
- Never ask the user anything between the go and the closing summary.
- Never push, open a pull request or merge beyond what the landing answer names.

## Handoff

None. The user takes it from the closing summary.
~~~~

- [ ] Step 2: Run `npm run generate`
- [ ] Step 3: Run `npm run check && npm test`
- [ ] Step 4: Commit with message `feat(multi-tasks): plan tasks in parallel and land them in order`

### Task 2: Name multi-tasks where callers are listed → verify: `bash -c 'grep -q "^trigger: Loaded by repl, quick or multi-tasks" skills/decide/SKILL.md && grep -q "^trigger: Escalated by quick, or invoked by vibe, repl or multi-tasks" skills/brainstorm/SKILL.md && grep -qF "In a \`repl\`, \`quick\` or \`multi-tasks\` run" skills/decide/SKILL.md && grep -q "multi-tasks" runtimes/opencode.mjs && grep -q "vibekit:multi-tasks" .opencode/INSTALL.md && grep -q "/vibekit:multi-tasks" README.md && npm run check && npm test'`

**Blocked by:** Task 1

**Files:**
- Modify: `skills/decide/SKILL.md:3-4,11,13,36,67`
- Modify: `skills/brainstorm/SKILL.md:3-4`
- Modify: `runtimes/opencode.mjs:101`
- Modify: `README.md:29`
- Modify: `CLAUDE.md`, `AGENTS.md`, `rules/AGENTS.md`, `README.md`, `.opencode/plugins/vibekit.js`, `.opencode/INSTALL.md`, `.vibekit-manifest` (generated)

- [ ] Step 1: In `skills/decide/SKILL.md`, make these replacements:
  - line 3: `description: "Loaded by repl or quick:` becomes `description: "Loaded by repl, quick or multi-tasks:`
  - line 4: `trigger: Loaded by repl or quick at the start of its run, never fires on its own` becomes `trigger: Loaded by repl, quick or multi-tasks at the start of its run, never fires on its own`
  - line 11: `In a \`repl\` or \`quick\` run, nobody is there to ask.` becomes `In a \`repl\`, \`quick\` or \`multi-tasks\` run, nobody is there to ask.`
  - line 13: `This skill applies only inside a \`repl\` or \`quick\` run.` becomes `This skill applies only inside a \`repl\`, \`quick\` or \`multi-tasks\` run.`
  - line 36: `run as written in every \`repl\` run, however small the change looks. This door applies to \`repl\` only.` becomes `run as written in every \`repl\` and \`multi-tasks\` run, however small the change looks. This door applies to \`repl\` and \`multi-tasks\` only.`
  - line 67: `is one row in \`repl\`'s decision log:` becomes `is one row in the decision log of \`repl\` or \`multi-tasks\`:`
- [ ] Step 2: In `skills/brainstorm/SKILL.md`:
  - line 3: `or when vibe or repl hands off an intent.` becomes `or when vibe, repl or multi-tasks hands off an intent.`
  - line 4: `trigger: Escalated by quick, or invoked by vibe or repl` becomes `trigger: Escalated by quick, or invoked by vibe, repl or multi-tasks`
- [ ] Step 3: In `runtimes/opencode.mjs` line 101, `` \`/${config.name}:repl\` and \`/${config.name}:retro\` `` becomes `` \`/${config.name}:repl\`, \`/${config.name}:multi-tasks\` and \`/${config.name}:retro\` ``.
- [ ] Step 4: In `README.md` line 29, append one sentence to the end of the paragraph: ` For a goal too big for one plan, \`/vibekit:multi-tasks\` splits it into tasks, plans them side by side, and lands them in order after one go-ahead.`
- [ ] Step 5: Run `npm run generate`
- [ ] Step 6: Run `npm run check && npm test`
- [ ] Step 7: Commit with message `feat(multi-tasks): name multi-tasks as a caller of decide and brainstorm`
