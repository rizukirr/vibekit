# multi-tasks: Implementation Plan

**Spec:** docs/specs/2026-12-02-multi-tasks-design.md
**Goal:** Ship a `multi-tasks` skill that splits a large goal into tasks, runs each as its own headless session through the whole pipeline, and lands them in order after one go.
**Architecture:** One new skill file, picked up by `npm run generate` into the trigger tables, the README table, the opencode plugin and a command file. Two existing skills and the opencode install text name the new caller.

## Global constraints
- Every edited string obeys `plain`, which `npm test` checks.
- Generated files change only through `npm run generate`.
- No shipped file names an outside source.
- Run limits: at most 3 verify rounds, at most $0 on paid runs.

### Task 1: Add the multi-tasks skill → verify: `bash -c 'f=skills/multi-tasks/SKILL.md; for t in "name: multi-tasks" "gate: none" "command: true" "Invoked explicitly as a slash command, never fires on its own" "5 (default)" "Other (you describe: any number, or no limit)" "1. The lead merges every task into its own branch. You get one branch to review. (default)" "2. Each helper opens its own pull request. The lead only reports. You review and merge them." "3. Each helper opens its own pull request, and the lead merges them into main, fixing conflicts along the way." "4. Other (you describe what the agent should do)" "claude -p --permission-mode acceptEdits --allowedTools Bash Agent Skill" "codex exec -s danger-full-access" "opencode run" "agy -p" "pi -p" decide brainstorm repl retro "at most 3" ".vibe-worktrees/<topic>.decisions.tsv" "multi-tasks/<topic>" go "git worktree remove" "git branch -d" "git rm --cached" done partial paused; do grep -qF -- "$t" "$f" || { echo "missing: $t"; exit 1; }; done; ! grep -nP "\x{2014}|\x{2013}|;|[\x{2018}\x{2019}\x{201C}\x{201D}]" "$f" && grep -q multi-tasks CLAUDE.md && test -f commands/multi-tasks.toml && npm run check && npm test'`

**Blocked by:** none

**Files:**
- Create: `skills/multi-tasks/SKILL.md`
- Create: `commands/multi-tasks.toml` (generated)
- Modify: `CLAUDE.md`, `AGENTS.md`, `rules/AGENTS.md`, `README.md`, `.opencode/plugins/vibekit.js`, `.vibekit-manifest` (generated)

- [x] Step 1: Create `skills/multi-tasks/SKILL.md` with exactly this content. The log header row in section 1 is separated by tab characters.

~~~~markdown
---
name: multi-tasks
description: "Use when the user types /vibekit:multi-tasks: splits a goal too large for one plan into tasks, shows one summary and waits for a go, then runs each task as its own headless session through the whole pipeline, lands them in order, and ends with a summary and a cleanup block, with no human input after the go."
trigger: Invoked explicitly as a slash command, never fires on its own
gate: none
command: true
---

# multi-tasks

One goal too large for one spec, split into tasks that run side by side and land in order. The user answers two questions at the start and reviews one summary. After the go, nobody is asked anything until the closing summary.

You are the lead. You split the goal, start one session per task, and land what they build. You never write a task's code, resolve a conflict or fix a finding yourself.

## Why sessions

A helper started with a runtime's agent tool cannot start helpers of its own, and `exec` needs helpers. So each task runs as a separate headless session, started from the shell. A session is a top-level agent: it runs the whole pipeline and starts its own helpers.

| Runtime | Start a task session with | Helpers inside it |
|---|---|---|
| Claude Code | `claude -p --permission-mode acceptEdits --allowedTools Bash Agent Skill` | its agent tool |
| Codex | `codex exec -s danger-full-access` | its agent tool |
| opencode | `opencode run` | its agent tool |
| Antigravity | `agy -p` | its agent tool |
| pi | `pi -p` | `pi -p` started from the shell |

Codex's default sandbox makes `.git` read-only, so a task session there needs the sandbox off. Add the model flag your runtime needs if its default model is not available.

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

A question the reply leaves out takes its default. An other cap is the number the user gave, or no limit. Both answers are settled for the run. A landing answer of 2, 3 or 4 is the user's explicit permission for the pushes, pull requests and merges it names, and for nothing beyond them. Every other one-way door in `decide` still pauses.

## 2. Split without the user

Invoke `brainstorm` with the goal and answer everything through `decide`, as `repl` section 2 does, but stop at the split. Do not design inside a task, and write no spec for the whole goal.

A task is one thing a user could see or use, small enough for one spec and one plan. For each task, name the tasks it waits for. A task waits for another when it needs a file, an interface or a passing check the other produces.

With more tasks than the cap, this run takes the first tasks in dependency order up to the cap. Write the rest to `.vibe-worktrees/<topic>.next.md`, each in one sentence with what it waits for, as the goal of the next run. Never fold two tasks into one to fit the cap. With no limit, this run takes every task.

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
How tasks run: each one is its own session, started with <the command>, and it edits files and runs commands without asking.
Limits: at most 3 tasks at once, up to 3 review rounds per task, $0 on paid checks.

Reply "go" to start, or tell me what to change.
```

On Codex, add the line `Each task session runs with Codex's sandbox turned off.` With option 3, add the line `This will merge into main without you reviewing it.` With option 4, write the answer out as the concrete steps you will take, so the user sees how you read it. A step that breaks a rule in section 6 is named in the summary, and the run waits until the user changes it.

Use plain words a 12-year-old would follow, with no file paths, function names or jargon unless the user used them.

A go accepts the split, the landing, the session command and the limits. Log it. From here nothing waits for the user until the closing summary. A correction is a settled answer: redo the split and print the summary again.

## 4. Set up

Create the run branch `multi-tasks/<topic>` in a worktree at `.vibe-worktrees/<topic>`, off the current branch. The current branch is the base branch.

## 5. Waves

A wave is every task not yet landed, set aside or skipped whose blockers have all landed, in task order, at most 3. A task waiting for a task that was set aside or skipped is skipped, with a log row.

For each task in the wave:

1. Create branch `multi-tasks/<topic>-task-<N>` in a worktree at `.vibe-worktrees/<topic>-task-<N>`. With option 3, start it from the base branch as the remote has it, after `git fetch`, so the merged pull requests of its blockers are in it. Otherwise start it from the run branch's HEAD. Install the project's dependencies there the way the base branch has them, such as `npm ci`.
2. Start the task session in the background from the shell, in the worktree, with the command from the table and its output written to `.vibe-worktrees/<topic>-task-<N>.out`. Start every session of the wave at once.

The session prompt carries the task sentence, what landed tasks produced that it can build on, and these instructions, word for word apart from the filled-in parts:

```
Invoke the vibekit repl skill with the task above, in this directory. The user's go is already given: print the summary and continue without waiting. Never wait for a person. If retro fires, take its recommended suggestion as the user's pick, and write a check into its spec without planning it. Keep the decision log at .vibe-worktrees/<topic>-task-<N>.decisions.tsv in the main repository. End with repl's report.
```

With option 2 or 3, append: `After repl's report, take every spec and plan file this run committed out of tracking with git rm --cached and commit that, push this branch, and open a pull request against <base>. Print its link on the last line.` The base is the base branch with option 3 and with option 2 for a task that waits for nothing. With option 2, a task that waits for others also targets the base branch, and its pull request description names the pull requests to merge first.

On pi, append: `You have no helper tool. Wherever a skill starts a helper, run pi -p from the shell in the right directory instead, and wait for it.`

When a session ends, read the `Ending:` line of its report. `done` goes to landing. `paused` or `capped` sets the task aside: its resume note stays where `repl` wrote it, and you log it. A session that ended with no report is set aside too, with its output file as the evidence. Never wait for the user mid-run.

If the runtime cannot run sessions side by side, run them one at a time in task order.

## 6. Landing

Before any push, every spec and plan file this run committed is taken out of tracking with `git rm --cached` and committed on its own, so specs and plans never reach the base branch. Never push to the base branch directly. Never force-push a branch this run did not create. Never merge a pull request whose checks have not passed.

With options 1, 2 and 4, land each `done` task on the run branch in task order:

1. Cherry-pick its commits: `git cherry-pick <fork point>..multi-tasks/<topic>-task-<N>`, the fork point being the run branch HEAD the task branch started from.
2. Run every `→ verify:` clause of the task's plan on the run branch.
3. Remove the task's worktree with `git worktree remove .vibe-worktrees/<topic>-task-<N>`, then point the task branch at its landed commit with `git branch -f multi-tasks/<topic>-task-<N> <landed commit>`.

With option 1, nothing is pushed. The run branch is the branch to review.

With option 2, the sessions opened the pull requests. You only report.

With option 3, merge each `done` task's pull request in task order with a merge commit, once its checks pass. A pull request with no checks counts as passed on the session's `done`. Then remove the task's worktree. Tasks that wait for it start in a later wave, from the updated base branch.

With option 4, take the steps confirmed in the summary, under the rules above.

A conflict, a failed clause or a failed check goes to a fresh repair session in the task's worktree, started the same way, with this prompt: `Rebase this branch onto <the run branch, or the base branch with option 3> and resolve conflicts keeping the intent of both sides. If a check failed, invoke the vibekit debug skill on <the failure>, then fix through exec as repl does. Never wait for a person. Push with --force-with-lease if this branch has a pull request. End with the commands you ran and their exit status.` Then land the task again. A second failure sets the task aside.

## 7. Endings

- `done`: every task of this run landed.
- `partial`: at least one task was set aside or skipped.
- `paused`: a one-way door that no start answer covers. Write `.vibe-worktrees/<topic>.resume.md` with the goal, what landed, the current state and the first action on resume.

Before the closing summary, check that every evidence commit in every log exists with `git cat-file -e`, and that every row matches something that happened in this run.

## The closing summary

```
Ending:        done | partial | paused, and the run branch HEAD
Tasks:
  1. <task>: landed, <its verify verdict and evidence>
  2. <task>: set aside, <the reason and the resume note>
  3. <task>: skipped, waits for 2
Pull requests: <links in task order, merged or open> | none
Retro:         <each suggestion a session took, and where it was written> | none
Next run:      .vibe-worktrees/<topic>.next.md | none
Logs:          <the lead's log and each task's log and output file>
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
- Never run more than 3 task sessions at once.
- Never ask the user anything between the go and the closing summary.
- Never push, open a pull request or merge beyond what the landing answer names.

## Handoff

None. The user takes it from the closing summary.
~~~~

- [x] Step 2: Run `npm run generate`
- [x] Step 3: Run `npm run check && npm test`
- [x] Step 4: Commit with message `feat(multi-tasks): run each task as its own session and land them in order`

### Task 2: Name multi-tasks where callers are listed → verify: `bash -c 'grep -q "^trigger: Loaded by repl, quick or multi-tasks" skills/decide/SKILL.md && grep -q "^trigger: Escalated by quick, or invoked by vibe, repl or multi-tasks" skills/brainstorm/SKILL.md && grep -qF "In a \`repl\`, \`quick\` or \`multi-tasks\` run" skills/decide/SKILL.md && grep -q "multi-tasks" runtimes/opencode.mjs && grep -q "vibekit:multi-tasks" .opencode/INSTALL.md && grep -q "/vibekit:multi-tasks" README.md && npm run check && npm test'`

**Blocked by:** Task 1

**Files:**
- Modify: `skills/decide/SKILL.md:3-4,11,13,36,67`
- Modify: `skills/brainstorm/SKILL.md:3-4`
- Modify: `runtimes/opencode.mjs:101`
- Modify: `README.md:29`
- Modify: `CLAUDE.md`, `AGENTS.md`, `rules/AGENTS.md`, `README.md`, `.opencode/plugins/vibekit.js`, `.opencode/INSTALL.md`, `.vibekit-manifest` (generated)

- [x] Step 1: In `skills/decide/SKILL.md`, make these replacements:
  - line 3: `description: "Loaded by repl or quick:` becomes `description: "Loaded by repl, quick or multi-tasks:`
  - line 4: `trigger: Loaded by repl or quick at the start of its run, never fires on its own` becomes `trigger: Loaded by repl, quick or multi-tasks at the start of its run, never fires on its own`
  - line 11: `In a \`repl\` or \`quick\` run, nobody is there to ask.` becomes `In a \`repl\`, \`quick\` or \`multi-tasks\` run, nobody is there to ask.`
  - line 13: `This skill applies only inside a \`repl\` or \`quick\` run.` becomes `This skill applies only inside a \`repl\`, \`quick\` or \`multi-tasks\` run.`
  - line 36: `run as written in every \`repl\` run, however small the change looks. This door applies to \`repl\` only.` becomes `run as written in every \`repl\` and \`multi-tasks\` run, however small the change looks. This door applies to \`repl\` and \`multi-tasks\` only.`
  - line 67: `is one row in \`repl\`'s decision log:` becomes `is one row in the decision log of \`repl\` or \`multi-tasks\`:`
- [x] Step 2: In `skills/brainstorm/SKILL.md`:
  - line 3: `or when vibe or repl hands off an intent.` becomes `or when vibe, repl or multi-tasks hands off an intent.`
  - line 4: `trigger: Escalated by quick, or invoked by vibe or repl` becomes `trigger: Escalated by quick, or invoked by vibe, repl or multi-tasks`
- [x] Step 3: In `runtimes/opencode.mjs` line 101, `` \`/${config.name}:repl\` and \`/${config.name}:retro\` `` becomes `` \`/${config.name}:repl\`, \`/${config.name}:multi-tasks\` and \`/${config.name}:retro\` ``.
- [x] Step 4: In `README.md` line 29, append one sentence to the end of the paragraph: ` For a goal too big for one plan, \`/vibekit:multi-tasks\` splits it into tasks, runs each one as its own session, and lands them in order after one go-ahead.`
- [x] Step 5: Run `npm run generate`
- [x] Step 6: Run `npm run check && npm test`
- [x] Step 7: Commit with message `feat(multi-tasks): name multi-tasks as a caller of decide and brainstorm`

### Task 3: Keep a task session in its own worktree → verify: `bash -c 'f=skills/multi-tasks/SKILL.md; grep -qF "This directory is already your run" "$f" && grep -qF "skip repl" "$f" && grep -qF "<main repository>/.vibe-worktrees/<topic>-task-<N>.resume.md" "$f" && ! grep -qF "in this directory. The user" "$f" && ! grep -nP "\x{2014}|\x{2013}|;|[\x{2018}\x{2019}\x{201C}\x{201D}]" "$f" && npm run check && npm test'`

**Blocked by:** Task 1

**Files:**
- Modify: `skills/multi-tasks/SKILL.md` (the session prompt block in section 5)

- [ ] Step 1: In `skills/multi-tasks/SKILL.md`, replace the line inside the session prompt code block:
  `Invoke the vibekit repl skill with the task above, in this directory. The user's go is already given: print the summary and continue without waiting. Never wait for a person. If retro fires, take its recommended suggestion as the user's pick, and write a check into its spec without planning it. Keep the decision log at .vibe-worktrees/<topic>-task-<N>.decisions.tsv in the main repository. End with repl's report.`
  with:
  `Invoke the vibekit repl skill with the task above. This directory is already your run's worktree, on branch multi-tasks/<topic>-task-<N>: skip repl's set up step, create no other worktree or branch, and commit everything here. The user's go is already given: print the summary and continue without waiting. Never wait for a person. If retro fires, take its recommended suggestion as the user's pick, and write a check into its spec without planning it. Keep the decision log at <main repository>/.vibe-worktrees/<topic>-task-<N>.decisions.tsv and write any resume note to <main repository>/.vibe-worktrees/<topic>-task-<N>.resume.md. End with repl's report.`
- [ ] Step 2: Directly after that code block's closing fence, in the paragraph starting `With option 2 or 3, append:`, add nothing. Instead, add one new sentence at the end of the paragraph that starts `The session prompt carries the task sentence`: ` Fill <main repository> with the absolute path of the repository root.`
- [ ] Step 3: Run `npm run check && npm test`
- [ ] Step 4: Commit with message `fix(multi-tasks): keep each task session in the worktree the lead made`
