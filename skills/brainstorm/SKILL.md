---
name: brainstorm
description: "Use when quick's gate trips and the user picks the normal flow, or when vibe, repl or yolo hands off an intent. Hard gate, no code before an approved design."
trigger: Escalated by quick, or invoked by vibe, repl or yolo
gate: hard
---

# brainstorm

Turn an idea into a contract through dialogue, then hand off to `exec`. No code is written here.

The contract is one page that says what was agreed and how everyone will know it is done. It never says how to write the code. Everything after this skill works from it: `exec` cuts the work from it, every agent reads it, and `verify` checks the result against it.

## HARD-GATE

Do NOT write code, scaffold a project, or invoke any implementation skill until you have presented a contract and the user has approved it in writing.

This applies to every project regardless of perceived simplicity. A todo list, a one-function utility, a config change: all go through this gate. The contract can be five lines, but it must exist and be approved.

**Anti-pattern:** "this is too simple to need a design." Simple projects are where unexamined assumptions cause the most wasted work.

## Understand before you shorten

Before proposing anything, trace the whole thing first: every file the change touches, the actual flow. `lazy` governs how short the solution gets. It never shortens the reading.

## Procedure

1. **Invoke `lazy`, `terse` and `plain` before anything else.** `lazy` governs what you build, `terse` how you talk, `plain` how text is typed. All three stay on for the rest of the session. Their description lines are not their content. You have not read a skill until you have invoked it.
2. Explore context: **look before you ask**. List the directory, read what matters, check recent commits. "New project, nothing to explore" is a conclusion you may only reach *after* a tool call, never instead of one. Asking your first question before you have looked is skipping this step. If the project has an `.out-of-scope/` folder, read it: each file there is an idea the user already turned down, with the reason. Do not propose one again unless the user raises it.
3. Clarifying questions, one at a time.
4. Scope check.
5. Pushback turn.
6. Two or three approaches with a recommendation.
7. Settle the shape.
8. Write the contract and self-review it.
9. User review gate.
10. Hand off to `exec`. Terminal.

## Clarifying questions

One at a time. Never batch. Multiple choice when the option space is small, open-ended when it is wide. Focus on purpose, constraints, success criteria.

**One question mark per turn.** Batching is what this rule actually fails at, so check the literal text before sending: if your turn contains a second `?`, or an "and" joining two asks, cut everything after the first question and hold it for the next turn. Two questions in one turn is a violation even when they are related, especially then, because the answer to the first often deletes the second.

Two rules that override the urge to proceed:

- **If multiple interpretations exist, present them. Do not pick silently.**
- **If something is unclear, stop. Name what is confusing. Ask.**

## Scope check

Before spending questions on detail: if the request spans multiple independent subsystems, say so immediately. Do not refine a project that must first be decomposed.

Decompose into sub-projects with an explicit build order, then brainstorm the first one. Each sub-project gets its own contract and its own build.

## Pushback turn

Exactly one, before approaches. Required. Challenge the framing if a simpler path exists. Silently accepting the user's framing is a failure mode.

Output verbatim, in this shape:

> **Pushback:** Before I sketch approaches, one challenge. `<one-sentence simpler framing or hidden assumption>`. I recommend `<smaller | larger>`, because `<one-sentence reason>`. Is the smaller version what you want, or do you need the larger framing? (If the larger framing is correct, say so and I'll proceed.)

If no simpler framing exists, say so explicitly:

> **Pushback:** No simpler framing: the requirement is already minimal. Proceeding to approaches.

Record the user's response under the contract's `## Why`.

## Approaches

Two or three, always, even when one seems obvious. The user decides obviousness.

Full prose, with trade-offs and your recommendation. Lead with the recommendation and say why.

**At least one approach must sit at the laziest rung of `lazy`'s ladder that still meets the requirement**, so the user can choose it.

## The shape

The shape is what lets several agents build at once without talking to each other. Name the units, where each lives, and the exact interface between them: function signatures, types, routes, file formats, command flags. Two agents reading it must arrive at the same call.

Settle it before writing it down. Sketch two shapes and take the one where each piece of state has one owner and callers need to know least. In an existing codebase, follow the patterns already there.

Stop at the interfaces. How a unit works inside is for the agent that builds it. No function bodies, no step lists, no code to copy.

A question about the shape that a small throwaway run would settle gets the run, outside the working tree, before it gets an opinion.

## The contract

Write it to `.vibe-worktrees/<topic>.contract.md` in the main checkout, or to the path a calling skill names. First add `.vibe-worktrees/` to the file `git rev-parse --git-path info/exclude` prints, if it is not there. The contract is never committed, and `.gitignore` is never edited.

Then run `npx @rizukirr/vibekit clean` in the main checkout, except in a yolo build. It removes worktrees of earlier runs whose work is merged, and keeps every branch. Tell the user in one line what it removed. If it fails, carry on.

```
# <topic>

status: draft

## Goal
<what someone can do afterwards that they cannot do now, in one or two sentences>

## Done when
1. <a result someone can observe> | check: `<command>` exits 0
2. <another> | check: <what to do, and what must be true>

## Not doing
- <what was ruled out>

## Limits
- <versions, dependencies, naming rules, budgets, values that must not change>

## Shape
<files or modules, one line each, and the exact interfaces between them>

## Why
<the approach picked and the reason, the ones turned down, and the answer to the pushback>
```

**Every line under `## Done when` carries a check.** "Make it work" is not a result. A result nobody can check goes back to the user as a question, because `verify` will refuse it later.

**Never write a value you have not observed.** Every path, version and name was read, run, or chosen here. A check states what must be true, such as an exit status, a file that exists or an HTTP status. It never quotes output you expect to see. It is the narrowest command that shows the result, such as one test file. Never write the full build or the full test suite as a check: they need no line, because they run once when everything is done.

One page is the limit. A contract that does not fit covers more than one project, so go back to the scope check. Write `none` under a heading with nothing to say, never `TODO`.

## Self-review

Fresh eyes on what you just wrote:

1. **Gaps.** Any TBD, TODO, or requirement the user stated that no line covers?
2. **Contradictions.** Can every done check hold at once, within the limits?
3. **Two readings.** Could any line be read two ways? Pick one and write it out.
4. **Shape.** Could two agents build either side of each interface from this page alone? Every input an interface needs has a stated source, such as an argument, a setting or a constant with its value.
5. **Joined up.** Could every done check pass while the parts are never connected? Then a line that tests the whole path is missing.

Fix inline. No re-review.

## User review gate

Print the contract in full in the conversation, then send exactly this, verbatim:

> This is the contract. It is saved at `<path>` and stays out of git. Tell me what to change, or approve it and I'll start building.

Wait for the response. On requested changes, make them, re-run self-review and print it again.

**On approval:** change `status: draft` to `status: approved`. Downstream skills gate on it, so this step is not optional.

## Amending an approved contract

A run can come back here because the contract is wrong or silent. Change only what the question touches, show the user the lines before and after, and wait for approval. Then save it, and set `hash:` in the run's units file, if there is one, to what `git hash-object <contract>` prints.

## Handoff

The only next skill is `exec`, with the contract's absolute path. Never invoke a frontend, component, or other implementation skill from here.
