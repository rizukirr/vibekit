# vibekit

Efficient, Evidence-based, Opinionated vibe-coding pipeline. It turns a one-line intent into a design you approved, a plan you approved, code written by an agent that never saw the plan being written, and a verdict backed by output you can read. Dependency free: bare Node and whichever agent CLI you already use.

The problem it solves is not bad code. It is the claim of being done. vibekit puts a gate in front of every such claim and makes the evidence part of the answer.

## How it works

Most requests never need the full pipeline. `quick` is the default: it checks the size of the request first, thinks the design through on its own, builds in one go, and ends with the check it ran and what it showed. When a request is too big for one go, such as more than 3 separate features, a new dependency, or a change to auth or stored data, `quick` stops and asks whether you want the full pipeline below or `repl`, which plans on its own and builds after one go-ahead.

Six skills are gates. In the full pipeline, every stage hands to the next, and no stage can skip the one before it.

Every session starts with `quick`, `lazy`, `plain` and `terse` already loaded. A start-up hook injects their full text in Claude Code, Codex and Antigravity, and the plugin does it in OpenCode and pi. On Windows the hooks need Git for Windows.

```
/vibekit:vibe "add a dark mode toggle"
        │
        ▼
  brainstorm ──► plan ──► exec ──► verify ──► merge or PR
   (design)    (tasks)  (agents)  (evidence)
        ▲                   │         │
        └───── debug ◄──────┴─────────┘
              (a check failed)
```

- **`brainstorm`** asks questions one at a time, pushes back on your framing once, offers alternatives, and writes a spec with observable success criteria. No code before you approve it. If your project has an `.out-of-scope/` folder, one file per idea you turned down and why, it reads that first and does not propose those ideas again.
- **`plan`** turns the approved spec into numbered tasks. Every task carries a `→ verify:` clause that is checkable before anything runs, and a plan may not state a value nobody has observed.
- **`exec`** dispatches one fresh agent per task. The author of a plan reads past its own contradictions. A fresh context reads it literally and stops. Every plan defect this project has found was found by a dispatched agent. Tasks the plan marks as independent run at the same time, up to 3, each in its own git worktree.
- **`verify`** runs the checks no single task could: the whole suite, the scope of the diff, every goal against its evidence. It returns `ready` or `not ready`, and unmeasured counts as not satisfied.
- **`debug`** takes over on a failed check. It finds one falsifiable cause, sends a read-only agent to refute it, and stops after two refutations rather than guessing a third time. It never edits.
- **`lazy`**, **`terse`** and **`plain`** stay on once invoked. One governs how much you build, one how much you say, and one how text is typed.

Two rules run through all of it. **Evidence or it did not happen**, because a check with no output to show is not a check. **You may not write a value you have not observed**, because a guess in a plan is a defect a later agent pays for.

## Features

<!-- vibekit:generated:skill-list -->
| Skill | What it does | Gate |
|---|---|---|
| `brainstorm` | Use when quick's gate trips and the user picks the normal flow, or when vibe or repl hands off an intent. Hard gate, no code before an approved design. | hard |
| `debug` | Use when a check fails: a red test, a broken build, a failed clause, or a bug you can point at. Finds a root cause and gets it refuted before anything is fixed. Diagnosis is the product. This skill never edits. | hard |
| `decide` | Loaded by repl or quick: answers every question a skill would put to the user during a run without the user. Settled answers are followed, one-way doors pause, experiments settle what they can, and two-way doors are decided and logged. | none |
| `exec` | Use when a plan is approved and implementation has not started: dispatches one fresh subagent per task, runs each task's verify clause, and routes failures back instead of repairing them. One task, one commit. | hard |
| `lazy` | Use at the start of any coding work: writing, adding, refactoring, fixing, designing. The laziness ladder, stdlib and native features before new code, one line before fifty. Stays on after. | none |
| `plain` | Use before writing any text, in chat or into a file. Thirteen rules that hold in every string you emit, including code comments, commit messages, PR bodies and docs. No em dash, no semicolon, no hard wrapping inside a paragraph, no curly quotes, no decorative emoji, no title case in headings, no bold label lists, no heading echo, no fragment runs, no padded triads, no rejected straw options, no unraised objections, no writing about the previous version. Stays on after. | none |
| `plan` | Use when a spec is approved and implementation has not started: turns it into a task-by-task plan with exact paths and checkable verification. No code here. | hard |
| `quick` | Use before any implementation work: features, fixes, behavior changes. Checks the size first, then thinks the design through silently, builds in one go and proves it works by running it. Asks the user to move big work to the normal flow or repl. | hard |
| `repl` | Use when the user types /vibekit:repl: brainstorms and plans without the user, shows a plain summary and waits for a go, then carries exec, verify and debug to the end with no human input, deciding by decide's rules and stopping only for what the user alone can decide. | none |
| `retro` | Use when a run ended and a debug report in it carried a Class: other than none, or when the user types /vibekit:retro: looks back over this session's failures and friction, proposes checks and rules that would catch them next time, and writes only what the user picks. | none |
| `terse` | Use at the start of every session. Compress narration, never artifacts. Questions, evidence, specs, plans and warnings stay verbatim. Stays on after. | none |
| `verify` | Use before claiming a change is done, fixed or passing: checks the whole change against its spec, runs the checks no single task could, hunts for the bugs the change produced, and returns ready or not ready. Evidence or it did not happen. | hard |
| `vibe` | Run a short intent through the pipeline. Invoked as /vibekit:vibe. Hands off to brainstorm and does nothing else. | none |
<!-- /vibekit:generated -->

A `hard` gate refuses to proceed until its condition is met. `none` means the skill shapes behaviour without blocking anything.

Skills are discovered by globbing `skills/*/SKILL.md`. There is no registry anywhere in the repo, which is what makes registration drift impossible rather than merely detectable. Every derived file, including the runtime manifests, the command files, the trigger tables and this table, is generated by `npm run generate` and verified by `npm run check`.

## Install

```
npx @rizukirr/vibekit
```

This finds every supported runtime on your PATH, lists them, and installs vibekit into all of them except the ones you skip. It runs each runtime's own install command, the same ones listed below. Use `--yes` to skip the question, or `--skip codex,pi` to leave runtimes out without being asked.

To install by hand instead, use the commands below. Each runtime installs separately. Installing for one does not affect any other.

**Claude Code**

```
/plugin marketplace add rizukirr/vibekit
/plugin install vibekit@vibekit-marketplace
```

**Codex**

```
codex plugin marketplace add rizukirr/vibekit
codex plugin add vibekit@vibekit
```

Verify with `codex plugin list`.

**opencode**

Requires opencode v2.

```
opencode plugin add "vibekit@git+https://github.com/rizukirr/vibekit.git"
```

This adds it to the `plugins` array in your global `opencode.json`.

Verify with the skill check in `.opencode/INSTALL.md`. `opencode plugin list` can print `No plugins found` while the plugin is loaded.

**Antigravity (`agy`)**

```
agy plugin install https://github.com/rizukirr/vibekit
```

Verify with `agy plugin list`. Re-run the install command to update.

The root `hooks.json` runs `hooks/run-hook.cmd` at session start, once per start skill. The auto-trigger map also reaches the model through `rules/AGENTS.md`, which Antigravity loads as always-on rules.

**Pi**

```
pi install git:github.com/rizukirr/vibekit
```

### What has actually been checked

| Runtime | Emitter | Verified |
|---|---|---|
| Claude Code | `runtimes/claude-code.mjs` | SessionStart hook smoke-tested in CI on Linux and Windows |
| Codex | `runtimes/codex.mjs` | installed and listed as enabled by `codex plugin list`, against codex-cli 0.147.0 |
| opencode | `runtimes/opencode.mjs` | plugin loaded from `.opencode/plugins/` by `opencode plugin list` and all skills listed by `opencode api skill.list`, against opencode 2.0.26 |
| Antigravity | `runtimes/antigravity.mjs` | installed with `agy plugin install`, a print-mode session confirmed the auto-trigger map was in context and reproduced a table row, and the CLI log showed no skill parse failures, against agy 1.1.20 |
| Pi | `runtimes/pi.mjs` | installed with `pi install` and listed by `pi list`, against pi 1.6.0. No session has confirmed the skills load. |

`npx @rizukirr/vibekit --yes` was run against all five real CLIs with a throwaway home folder, and each install exited 0: Claude Code 2.1.334, codex-cli 0.172.0, opencode 2.4.3, agy 1.5.21 and pi 1.6.0. Each runtime's install command also exited 0 when run a second time.

Four runtimes were checked beyond install, in CI or against the real CLI, and Pi was only installed. That distinction is kept per row because unit tests assert what we decided to emit, which says nothing about whether a host accepts it. That gap hid four integration defects until they were probed.

## Evals

Skills are behaviour-shaping prompts, so the only way to know one works is to watch it fire in a real session.

```
npm run eval                                       # candidate only, deterministic
npm run eval -- --baseline v2 --candidate HEAD     # A/B two refs
npm run eval -- --dry-run                          # print the plan and cost, spawn nothing
npm run eval -- --judge                            # also grade whether the skill was followed
```

Variants are git refs materialised as throwaway worktrees, so there is never a second `skills/` tree to drift. Sessions run in a disposable temp directory.

Run A/B rather than candidate-only whenever a rate is the point. A candidate rate of 1.00 once looked like a new rule working. Its baseline arm was also 1.00, because the model already did it.

This costs real money and needs an authenticated `claude` CLI, so it is a manual gate, not part of the free CI (`check`, `test`, `check:hook`).

## Development

Prepare the separate skills-only OpenAI upload with the [submission packaging guide](submission/README.md).

```
npm run generate    # regenerate every derived file
npm run check       # fail if any generated file is out of date
npm test            # unit tests
```

Adding a skill is creating one directory under `skills/` with a `SKILL.md`, then running `npm run generate`. Never hand-edit a generated file.

## Credits

I built vibekit from scratch. These projects are my inspiration:

- Matt Pocock's skills: https://github.com/mattpocock/skills
- Lauren Tan's pstack: https://github.com/cursor/plugins/tree/main/pstack
- obra's superpowers: https://github.com/obra/superpowers
- caveman: https://github.com/JuliusBrussee/caveman
- ponytail: https://github.com/DietrichGebert/ponytail

## License

MIT. Copyright (c) 2026 Rizki Rakasiwi. See [LICENSE](LICENSE).
