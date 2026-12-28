---
name: exec
description: "Use when a contract is approved and implementation has not started: gives one feature to one fresh subagent, splits only independent parts into units that own separate files, builds what they share first, runs them in parallel, checks every unit itself, and routes failures back instead of repairing them."
trigger: Contract approved, implementation not yet started
gate: hard
---

# exec

Build an approved contract, one fresh subagent per unit. You cut the work, dispatch it and check it. You write no code and repair nothing here.

## HARD-GATE

Do NOT implement any unit in this session. Every unit goes to a fresh subagent.

The session that settled the design reads past its own gaps. A fresh context reads the contract literally and stops where it does not hold.

Before dispatching anything, refuse unless all of these hold:

- The contract file exists and carries `status: approved`. If not, stop and invoke `brainstorm`.
- Every line under its `## Done when` carries a check. A contract missing even one is rejected whole, naming the line.
- The working tree is clean.
- The run is on a dedicated branch or worktree, never the base branch. `exec` does not create it. If there is none, stop and say so.

## Fast and slow checks

A **fast check** ends in seconds: a type check, or the one test file for the code in hand. A **slow check** is everything else: a build, a full test suite, browser tests. When you do not know, it is slow.

No unit, no agent and no fix runs the full test suite. `verify` runs it once, when everything is done. Until then, run only the tests that cover the code that changed.

Slow checks come at the end of a unit, never in the middle of it. Run every check that decides something through `npx @rizukirr/vibekit check '<command>'`, after committing. It records the exit status with the exact code it ran on, and when the same check already passed on the same code it says so instead of running again. That answer counts as a pass, because the command saw it and not an agent. Use `check --fresh` for a check that depends on something outside git, such as a server or the date. Where the command is missing, run the check plainly.

## 1. Cut the units

Read the contract, then the code it touches, before cutting anything.

**One feature has one owner.** Code that must change together, such as one feature, one migration or one refactor, is one unit with one agent, however large it is. Being able to name an interface inside it is not a reason to split it. Agents that share a design in progress spend more on agreeing than they save.

Split only into parts that would each still make sense if the others were never built: separate features, separate runtimes, the same change across separate modules. One unit is the normal answer.

Settle four things before the list, in the units file. One that does not apply says `n/a` and why:

- **First:** what must land before anything else can start.
- **Independent:** which parts have their own files and need nothing from each other.
- **Shared:** what more than one part would write. Give each part its own file first. Put them in order only when there really must be one.
- **Smallest split:** the fewest agents that do this well, and why not one.

Write the list beside the contract, as `<topic>.units.md` for `<topic>.contract.md`:

```
# <topic>: units

contract: <absolute path>
hash: <what git hash-object prints for the contract>
base: <git rev-parse HEAD before the first unit>

first: the guard rule, because every runtime calls it
independent: the codex hook and the pi plugin, separate files and separate runtimes
shared: n/a, each runtime has its own test file
smallest split: 2 after the guard rule, one for each runtime

- [0] guard rule | owns: lib/gate.mjs, tests/gate.test.mjs, tests/codex.test.mjs, tests/pi.test.mjs | needs: none | state: todo | check: `node --test tests/gate.test.mjs` exits 0
- [1] codex hook | owns: hooks/edit-gate | needs: 0 | state: todo | check: `node --test tests/codex.test.mjs` exits 0
- [2] pi plugin | owns: runtimes/pi.mjs | needs: 0 | state: todo | check: `node --test tests/pi.test.mjs` exits 0
```

- `owns` is every file the unit may create or change, as paths or a folder. Generated files count. Two units that own the same file need a `needs` path between them, but first ask whether each could own its own file instead.
- `needs` is `none` or lower unit numbers. Write `none` only when nothing an earlier unit produces is needed.
- `state` is `todo`, `building` or `done <commit>`.
- `check` comes last and states what must be true, such as an exit status, a file that exists or an HTTP status. Never a quoted message or a count you predict. Each unit's check must be able to pass with only its `needs` done. Make it the narrowest command that proves this unit, such as its own test files. Never the full test suite: that is `verify`'s, like the full build.

Every done check in the contract is covered by at least one unit. Print the list with one line before it, then carry on without waiting:

> Parallel: <the units that run together>, because <why they are independent>

or

> Parallel: none, because <why one owner is better>

If the units file already exists, this is a resumed run. Keep every `done` unit, set a `building` unit with nothing landed back to `todo`, and continue from there.

## 2. Shared parts first

With more than one unit, unit 0 lands alone before any other starts. It holds what the `first` line names: code the others call, the types and signatures from the contract's `## Shape` with bodies that throw where a later unit fills them in, and the tests for the later units' done checks.

The tests for later units must run and fail because the behaviour is missing, not because an import or a name is wrong. Run them yourself and read the failure. This is the one place a slow check comes early: build the shared part and run its own tests before anything else starts, because a mistake here breaks every unit after it.

The agents that write the behaviour do not own these tests, so none of them can bend a test to fit its code. With a single unit, or units that share nothing, skip unit 0. Each unit then writes its own tests, and `verify` reads them for honesty.

## 3. Waves

A wave is every `todo` unit whose needs are all `done`, in order, as many as the machine has room for. A unit that owns a file another unit in the wave owns waits for a later wave.

There is no fixed maximum. Before each wave with more than one unit ready, measure what is free right now: idle CPU cores (the core count minus the current load), available memory, and disk space where the worktrees go. Then work out how many units fit:

- CPU: 2 idle cores for each unit.
- Memory: what one unit's install and check use at their peak, or 2 GB for each unit when you have not seen it. Leave a quarter of the available memory for the user.
- Disk: one checkout plus its installed dependencies for each unit. Leave a tenth of the disk free. If the project itself sits in memory (`tmpfs`), count their size as memory.

The smallest of the three is the size of the wave, and never less than 1. When the machine cannot be measured, use 3. Units that do not fit wait for the next wave. If the runtime refuses to start more agents, the rest wait too. Print one line before dispatching:

> Wave: <how many> of <how many ready> units, limited by <CPU | memory | disk | the runtime | nothing, all fit | not measured, default 3>

Before each wave, run `git hash-object` on the contract. If it differs from `hash:`, someone changed the contract without approval: stop and show the difference.

**A wave of one** runs on the run branch. Record BASE as `git rev-parse HEAD`, dispatch, then check it as below.

**A wave of more than one** gives each unit its own worktree:

1. Record BASE as the run branch's HEAD. For each unit, run `git worktree add -b exec/<BASE>-unit-<N> <dir> BASE`, with `<BASE>` its first 7 characters and `<dir>` the path `.vibe-worktrees/exec-<BASE>-unit-<N>` in the main checkout, written out in full. Keep it inside the project: a runtime that may edit the project without asking often refuses to write anywhere else, and an unattended run has nobody to ask. Install the project's dependencies there the way the run branch has them, such as `npm ci`.
2. Dispatch every agent in the background at once, each told its worktree path and to work and commit only there.
3. When every agent has returned, check each unit inside its worktree.
4. In order, for each unit that passed: `git cherry-pick BASE..exec/<BASE>-unit-<N>` onto the run branch, run its check again there, and set it `done`.
5. Remove each landed unit's worktree with `git worktree remove <dir>` and its branch with `git branch -D exec/<BASE>-unit-<N>`. These are the only worktrees and branches `exec` deletes, and only ones it created in this run.

If the runtime cannot dispatch subagents at once, run the wave's units one at a time on the run branch.

## 4. The dispatch

Each prompt stands alone and carries:

- The goal, in one line, and the contract's absolute path, to read in full first and never edit.
- The unit's line, copied from the units file, and where to work.
- What earlier units produced that the contract does not say.
- Invoke `lazy` and `plain` before writing any code. A dispatched agent inherits none of this session's modifiers.
- Read the code around the unit and follow its patterns. The inside of the unit is the agent's to design. The interfaces in `## Shape` are not.
- For a unit large enough to have independent parts of its own: how many agents it may start itself, which is the room the wave left over. It commits what those parts share first, gives each its own files, and answers for all of it. Leave this line out when there is no room or the runtime does not let a subagent start others.
- Change only files in `owns`. When another file has to change, stop and return `blocked` naming it.
- Never run the full test suite. Run only the tests that cover this unit.
- Write the whole unit before any slow check. While writing, run only fast checks, and only when their answer changes what you write next.
- Then commit, and run the unit's check with `npx @rizukirr/vibekit check '<command>'`. When it fails, let it finish and list every failure. Fix them all together, rerun only what failed, commit, and run the check once more. Never rerun a slow check after each single fix.
- Return in the shape below.

Give it the tools the unit needs, plus whatever loads a skill.

Name the model on every dispatch. An omitted one inherits this session's, which is a cost decision made by accident. The agent designs its unit, so use the standard tier. Use the cheap tier only for mechanical work such as renames, and a stronger one for a unit that failed for lack of judgement.

The agent returns one of three:

- **`done`**: the commits as `sha: subject`, the check with its exit status, and any concerns. Concerns are recorded, not acted on.
- **`blocked`**: it cannot be built as cut. What was tried, why it stopped, and any file outside `owns` it needs.
- **`needs-input`**: the contract is silent or reads two ways. The line quoted, and two or more options. It rolls back to BASE first, so a halt never leaves partial work.

## 5. Check every unit yourself

The agent's word is not evidence. For each `done`:

1. Run the unit's check, with the same `check` command and the same text the units file has. Its exit status decides.
2. `git diff --name-only BASE..<its head>` must stay inside `owns`. Never measure against `HEAD~1`: a unit making three commits would have two escape.

After each wave lands, before the next one:

1. Run the check of every `done` unit again on the run branch. This is what catches one unit undoing another.
2. Read the contract's goal, limits and not-doing list again, and compare them with `git diff --stat` since `base:`. Work that serves none of them has drifted: halt and name it.
3. Recut the units not yet started if this wave showed the cut was wrong. You may split, merge, reorder or add units and change what they own. You may never touch the contract.

## Repair nothing

On anything that fails, land the units of the wave that passed, leave a failed unit's worktree in place, start no further wave, and route:

- **`needs-input`**: show the question word for word and wait. The answer goes into the contract through `brainstorm`, then the unit is dispatched fresh.
- **`blocked` on a file outside `owns`**: when no unfinished unit owns it and the contract allows the change, add it to `owns`, say so, and dispatch fresh. This is a recut, not a halt.
- **`blocked` for any other reason**: show it and stop the run.
- **A check fails**, in the worktree or after landing: `debug`. A failed check has no diagnosis yet.
- **A change outside `owns`**: halt and name the paths.

Fixes that `debug` or `verify` route here become new units at the end of the list, with their guard tests in `owns` and in `check`. Fixes known at the same time go in together, as one unit when they touch the same files and as one wave when they do not.

## Never

- Never put two units that own the same file in one wave.
- Never fix a finding yourself. A fix you make skips the check.
- Never dispatch an unchanged brief again after a failure. Something has to change first.
- Never edit, weaken or reinterpret the contract, or a unit's check, to get past a failure.

## Handoff

When every unit is `done`, the next skill is `verify`, with the paths of the contract and the units file. Say plainly what ran and what remains unproven.
