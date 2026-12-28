---
name: verify
description: "Use before claiming a change is done, fixed or passing: checks the whole change against its contract, runs the checks no single unit could, hunts for the bugs the change produced, and returns ready or not ready. Evidence or it did not happen."
trigger: Implementation complete, before any claim that work is done
gate: hard
---

# verify

Does this change satisfy its contract? Answer with evidence, or do not answer.

`exec` ran every unit's check, so each part works on its own terms. This is the whole-change gate: whether the parts together are what the contract asked for, and what they broke on the way.

## HARD-GATE

Do NOT claim work is done, fixed, complete or passing, and do not push, merge or open a pull request, until this returns `ready` and the user has signed off.

## Three rules

**Evidence or it did not happen.** A check with no output to show is not a check. Every verdict below names what you ran or read.

**Unmeasured is not satisfied.** A done check that never ran is `not satisfied`. Reading the code is not a substitute for running it, and no amount of re-reading turns unmeasured into satisfied.

**Report what you could not observe.** A verdict that hides its gaps reads as evidence while proving nothing. The instrument is wrong at least as often as the change is. Say what you could not check, every time, inside the verdict.

## 1. Preconditions

- A contract with `status: approved` and a `## Done when` section.
- A units file whose units are all `done`, and whose `hash:` equals what `git hash-object` prints for the contract. A difference means the contract changed without approval.
- A clean working tree.

Any of them missing: stop and name it. Do not partially verify an unfinished run.

| Input | Source |
|---|---|
| contract | `exec`'s handoff, else the newest `.vibe-worktrees/*.contract.md` in the main checkout |
| units | the `.units.md` file beside the contract |
| base branch | the branch this one was cut from, which is not always the repo's default |
| `BASE` | `git merge-base` of this branch and the base branch |
| diff | `git diff BASE..HEAD` |

If the handoff did not carry the paths, derive them and say which you derived. A verdict against the wrong contract is worse than no verdict.

## 2. Repo-level sweep

Record `git rev-parse HEAD` first and report it. Everything below measures that commit, and the integration step refuses to ship against any other.

The checks no single unit could make:

Run each one through `npx @rizukirr/vibekit check '<command>'`, which does not repeat a check that already passed on this same code. Independent ones run side by side when the machine has room. Never stop at the first failure: finish the sweep, the walk and the hunt, and report everything they found, so it is all fixed in one go.

- The covering tests: the test files for the code in the diff and for whatever calls it. Use the test tool's own way to pick them where it has one, such as `vitest related` or one `cargo test --test` per file. When you cannot tell which tests cover a change, take those of its whole package or folder. Name what you ran.
- The project's build or check command, if it has one.
- `git status --porcelain` is empty.
- Every file in the diff is inside some unit's `owns`.

The full test suite is not in this list. It runs once, as the very last check:

- Run it only when everything else, the fix loop included, left no blocker and nothing more will change. When the caller also fixes warns and nits, as `repl` does, those come first. With a blocker open the verdict is `not ready` already, so leave the suite and write `full tests: waiting for the blockers` in the verdict.
- `ready` needs it to pass. A failure there is a `blocker`. After its fix, run the covering tests and the tests that failed, then the full suite once more.
- In a yolo build whose tasks file has a `full check` line it does not run at all, because the session that started the run does it once after the last task lands. Write `full tests: left to the end of the yolo run` under `Unseen`. That gap alone never gates.

The check on `owns` is the cross-unit check with no other home. A changed file that no unit owns is either scope creep or one unit quietly editing another's work.

A command that errors rather than fails, a missing script, a binary that is not installed, is unobserved, not passed. Say so.

## 3. The done walk

Every line under `## Done when`, one at a time, by running its check on the swept commit. An agent's report never counts, and neither does a result from before the rest landed. A pass the `check` command recorded on this same code does. So does the sweep's covering test run, for a line whose check only runs tests that were in it: name the test and what the output said.

- **`satisfied`**: you observed the check hold.
- **`not satisfied`**: you observed it fail, or it never ran.
- **`partial`**: the line has parts, some observed, the rest named.

`partial` is for a line that genuinely splits, never a hedge on one you skipped. That one is `not satisfied`.

A line with no check is `not satisfied`, reason: no check. Do not invent one. A check written at verify time grades the change against a contract nobody approved.

A test that proves a line must prove it honestly. Read each one: a test that only checks a mock, or that was loosened during the run, leaves its line `not satisfied`.

Walk `## Limits` the same way. `## Not doing` gets the walk inverted: anything it ruled out and the diff built is a blocker.

## 4. The lazy read

Walk `lazy`'s ladder against the diff. The rungs, as questions:

- Does anything added already exist in this codebase, or twice in this diff? Agents working apart write the same helper.
- Was a dependency added where a few lines would do?
- Is there an interface with one implementation, or a factory for one product?
- Is there scaffolding for a need that has not arrived?
- Does every deliberate shortcut carry a `vibekit:` comment naming its ceiling?

Report each violation as `file:line` and the rung it breaks. This is a judgement, and it is not self-grading: `exec` dispatched the implementer, so the code you are reading is not code you wrote.

## 5. The bug hunt

The contract says what the change must do. It does not say what the change must not break, and the done walk cannot see behaviour no line mentions. Hunt for it.

Scope is the diff, plus the callers of every function, export or command the diff changed. A bug that reproduces identically at `BASE` was not produced by this change: name it in `Open` as pre-existing, and it never gates.

1. **List suspects.** Each is one falsifiable claim with `file:line`: this input, this result, and what the result should be.
2. **Name the reference.** Three count as settled: the behaviour at `BASE`, a line in the contract, or a crash on input the code plainly accepts. Anything else has no settled reference, and you say so. A difference from `BASE` that the contract asks for is not a suspect.
3. **Reproduce.** One command per suspect, with its output kept. A regression runs the same input at `BASE` and at `HEAD`.

A reproduction writes nothing into the working tree. Run it inline, or from a temporary directory outside the repository. The `BASE` side runs in a temporary `git worktree`, removed afterwards. One you cannot remove goes in `Unseen` with its path.

- **`demonstrated`**: the command ran and shows the wrong behaviour. Wrong on some runs only still counts: report how many out of how many.
- **`suspected`**: the command could not be run. Quote the error or name the reason. A command that errors proves nothing, exactly as in the sweep.
- **dropped**: the command ran and shows correct behaviour. Count these in the verdict.

Reading is how you find a suspect, never how you confirm one. A bug you only read about is `suspected`, however sure you are.

## Severity

Every finding carries one. Severity is about consequence, and it is not the same question as a line's verdict, which is about evidence.

- **`blocker`**: a failed sweep check, a done line observed to fail, an unmeasured one, a broken limit, something under `## Not doing` that the diff built, a demonstrated bug. **Only a blocker produces `not ready`.**
- **`warn`**: a ladder violation whose fix would change behaviour, a `partial` line, or a suspected bug.
- **`nit`**: a ladder violation whose fix cannot change behaviour.

**An unobserved part is a `blocker` even inside a `partial` line.** A line with several parts, one of them never run, is not laundered into a `warn` by the parts that passed. Unmeasured gates regardless of its company.

A `warn` or a `nit` never gates. Treating one as a blocker halts a pipeline over a name, and a gate that fires on everything is ignored exactly like one that fires on nothing.

**Fixability is a second, independent question. A finding is auto-fixable in two cases: fixing it cannot change behaviour, or it is a demonstrated bug whose reference is settled.** A `nit` whose fix would alter behaviour still reaches the user, and a `blocker` that is a pure rename does not. A demonstrated bug with no settled reference is never auto-fixed: choosing its correct behaviour is a decision, and decisions belong to the user.

## 6. The bounded fix loop

If any finding is auto-fixable, dispatch **one** fresh subagent carrying all of them in a single brief. Never one dispatch per finding: two implementers on one diff conflict.

For a bug, the brief carries the reproduction command, its output verbatim, the reference, and the expected result. The fix agent adds the reproduction as a test when a test file is already in the diff. With none in the diff it adds no test, and you say so in `Unseen`: a new test file belongs to no unit, so it would trip the scope check.

Confine the fix agent to files already in the diff. A fix reaching outside it is a `blocker`, not a fix: the fix belongs to no unit's `owns`, so without the confinement it trips the sweep's scope check on the next round. A bug whose fix needs a file outside the diff is not dispatched at all: it stays a `blocker` and reaches the user.

Then rerun only what failed, and every reproduction command. Once those pass, run the whole sweep once, still without the full suite, and the ladder over the fix, with the reproduction commands added to the sweep. If one still fails, skip the whole sweep: the verdict is already `not ready`. **The re-run is the gate on the fix.** A fix that breaks a test comes back as a failed check, and a reproduction still showing the wrong behaviour comes back as a demonstrated bug. Both are `blocker`s: no special handling, and no way for a repair to slip past unchecked.

Stop at the first of these: a round produced no new findings, or one round completed. Anything still open is carried to the ending as information, never retried. A ladder finding has no exit status to converge on, so the bound is what makes stopping a property rather than a hope.

After the round, hunt once more over the fix commit only. Anything that hunt demonstrates is a `blocker` carried to the user and never auto-fixed: a fix that breaks something else does not earn a second unattended round.

If the fix agent returns anything but success, the loop ends and its findings stay open. Do not answer its question yourself.

## Verdict

Report in the conversation. Write nothing, commit nothing.

```
Swept:   the HEAD every check below ran against
Sweep:   one line per check, with what it returned
Done:    one line per done check, verdict, then the evidence
Bugs:    one line per suspect: demonstrated or suspected, the claim with file:line, the reference,
         then the command and what it returned, or why it could not run. Then the count dropped.
         With no suspects, say so and name what you read and ran
Fixed:   what the loop fixed, each bug with its reproduction before and after, or none
Open:    remaining warns and nits, each with its severity, and any pre-existing bug
Unseen:  what you could not observe, and why
Verdict: ready | not ready
```

`not ready` requires a blocker. There is no `ready with caveats`: a caveat is a blocker looking for a waiver.

## The ending

Both exits end with the user. Present, then wait.

**On `ready`**: the `git diff --stat` summary, the open warns and nits, and every suspected bug with the reason it could not be reproduced. Then: approve, fix, or abort. Approval is always available. Only the user blocks: a suspected bug is judgement with nothing run behind it, and letting an unevidenced guess veto the person whose code it is inverts who decides.

**On `not ready`**: every blocker with its evidence, then the routing choice. A failing test or build belongs to `debug`. A done line no unit covers belongs to `exec` as a new unit. One the contract cannot satisfy as written belongs to `brainstorm`, to amend it. A ladder violation belongs to `exec` as a new unit. The user picks, and may override with the gap named and on the record. A demonstrated bug gets three choices of its own: fixing it belongs to `debug`, amending the contract belongs to `brainstorm`, where the behaviour becomes a done line or something ruled out, and keeping it as is is the override.

On either exit, if this run contained a `not ready` verdict, a failed unit check or a `debug` report, add one line: how many failures there were and every `Class:` line verbatim. If any of those `Class:` lines is other than `none`, invoke `retro` after presenting the verdict. A clean run adds nothing.

## 7. Integration

Reachable only after approval, and only the one option the user picks. Never two in one run: a second one is a second decision, made again.

- **Merge locally**: `git switch <base-branch>`, then `git merge --no-ff <branch>`. No push, and the branch stays. On conflict, stop and leave it conflicted: you did not write this code, and resolving it here is the repair this skill refuses everywhere else.
- **Push and open a PR**: `git push -u origin <branch>`, then `gh pr create`. Title from the contract's title, never the branch name. The body carries the contract's goal, done lines, not-doing list and why, then what the sweep ran and the open warns and nits. The contract is not in git, so the pull request is where the reasons are kept. Leave out anything private. Print the URL.
- **Keep as is**: nothing runs. Say so in one line.

Before any of them, two checks: the tree is clean, and `git rev-parse HEAD` equals the `Swept:` line of the verdict. A commit landing while the user decided makes the verdict stale, so say so and run again from the top rather than shipping what nothing checked. Compare the written value, never a remembered one.

Never force-push. Never delete a branch, local or remote. Never merge with a dirty tree. Never pass `--no-verify`.

## Repair nothing yourself

The loop dispatches. You do not edit. Fixing what you find makes you the author of the change you are gating, and then there is no gate.

Integrating is not repairing. A merge the user asked for adds no line you wrote and happens after the verdict rather than in order to reach one.

## Handoff

None. Integration ends the pipeline. Nothing else runs until every blocker is closed and `verify` runs again from the top.
