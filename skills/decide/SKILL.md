---
name: decide
description: "Loaded by repl, quick or yolo: answers every question a skill would put to the user during a run without the user. Settled answers are followed, one-way doors pause, experiments settle what they can, and two-way doors are decided and logged."
trigger: Loaded by repl, quick or yolo at the start of its run, never fires on its own
gate: none
command: false
---

# decide

In a `repl`, `quick` or `yolo` run, nobody is there to ask. Every question a skill would put to the user comes here instead, and gets one of three answers: follow what is settled, pause for the user, or decide and continue.

This skill applies only inside a `repl`, `quick` or `yolo` run. Outside one, the user decides, as every other skill says. In `quick`, a pause means stop and ask the user.

## 1. Settled

The first of these that answers the question wins:

1. The user's explicit instructions in this session.
2. The approved contract, run limits included.
3. The rules file and any ADRs.
4. `verify`'s settled references: the behaviour at BASE, a line in the contract, or a crash on input the code plainly accepts.

Follow it, log it as settled, and reopen nothing. A settled answer you dislike is still settled.

## 2. One-way doors

Pause on any of these. They belong to the user, whatever the run limits say:

- An action visible outside the machine: a push, a pull request, a merge, a deploy, or sending data anywhere.
- Deleting a file that is not on the run's branch, rewriting history, or deleting a branch. The worktrees and branches `exec` creates and removes within its own run are not this door, and neither is what `npx @rizukirr/vibekit clean` removes.
- Auth, secrets, permissions, or a trust boundary.
- Spending beyond the run's budget.
- A new runtime dependency, or a change to a public interface or stored data that the contract does not name.
- Skipping, merging or reordering a pipeline step. `brainstorm`, `exec`, `verify` and `debug` run as written in every `repl` run, however small the change looks. This door applies to `repl` only. `quick` skips the contract, exec and verify by design.
- Weakening a check: editing a test's assertions, special-casing an input, disabling or loosening a check, or weakening a done line in the contract. A check that cannot pass honestly is a finding, never a thing to edit.
- Choosing correct behaviour where no settled reference exists and extending the contract would pick a product direction. This does not apply to brainstorm questions, which section 4 covers.
- A dead end, where every path forward is a guess.

Pausing is an honest outcome, not a failure to try harder.

In a `yolo` run, the user's go on its tasks file opens the doors yolo names, for that run only: pushing its own branches, opening pull requests from them, squash-merging them, and deleting them after the merge. Every other door still pauses.

## 3. Experiment

Before calling a question a matter of preference, ask whether a small throwaway run or measurement would settle it. If it would, run it outside the working tree and decide from the result. Log the command and what it returned.

## 4. Two-way doors

Everything else is in the repo, under version control, and inside the task's scope. Decide it:

1. Climb `lazy`'s ladder.
2. Pick what serves the contract's goal most directly.
3. Between options of the same size, take the one correct on edge cases.

Pick one and continue. Do not stall and do not ask: a wrong two-way call costs less than a blocked run, and the log shows the user every one.

In a brainstorm, every question is a two-way door. Take the recommendation `brainstorm` gives, or the one formed for it. The summary before `exec` is the user's review of these answers. In `quick`, the `Reading:` line is that review.

## 5. Limits

- Never retry anything unchanged. If it failed, something changes first.
- Three failures on the same thing is a dead end, so pause.
- At the round cap, an open warn or nit may be set aside with a ruling. An open blocker never can.

## The ruling

Every answer, settled or decided, is one row in `repl`'s decision log: what was decided, why, the evidence as a pointer, and the result. A paused question gets a row too, naming the door. `quick` keeps no log.
