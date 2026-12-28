# vibekit

A vibe-coding pipeline for AI coding agents. It turns a one-line request into a one-page contract you approve, code, and a verdict backed by checks you can read. Nothing to install beyond Node and the agent you already use.

vibekit guards the moment an agent says "done": every such claim has to come with the check that proves it.

## Install

```
npx @rizukirr/vibekit
```

It finds Claude Code, Codex, opencode, Antigravity and Pi on your PATH and installs vibekit into each one, except the ones you choose to skip. Add `--yes` to skip the question, or `--skip codex,pi` to leave some out. Needs Node 24 or newer. On Windows, the start-up hooks need Git for Windows.

To install into one runtime by hand:

```
claude plugin marketplace add rizukirr/vibekit && claude plugin install vibekit@vibekit-marketplace
codex plugin marketplace add rizukirr/vibekit && codex plugin add vibekit@vibekit
opencode plugin add "vibekit@git+https://github.com/rizukirr/vibekit.git"
agy plugin install https://github.com/rizukirr/vibekit
pi install git:github.com/rizukirr/vibekit
```

opencode needs v2. To check that its skills loaded, use the check in [.opencode/INSTALL.md](.opencode/INSTALL.md), because `opencode plugin list` can say `No plugins found` even when vibekit is loaded.

## How it works

Most requests go through `quick`. It checks how big the request is, thinks the design through, builds it, and ends by showing the check it ran. If the request is too big for one go, such as a new dependency, a change to login or stored data, or more than 3 features, `quick` asks whether to use the full pipeline or `repl`, which writes the contract on its own and builds after one go-ahead.

The full pipeline starts with `/vibekit:vibe`:

```
/vibekit:vibe "add a dark mode toggle"
        │
        ▼
  brainstorm ──► exec ──► verify ──► merge or PR
  (contract)   (agents)  (evidence)
        ▲          │         │
        └── debug ◄┴─────────┘
              (a check failed)
```

You approve one thing, the contract: a page that says what you will get, how to check it, what is left out, and how the parts connect. It stays on your machine and out of git. `exec` then gives one feature to one fresh agent. When the contract holds parts that do not depend on each other, it builds what they share first and runs the rest at the same time, as many agents as your machine has room for. `verify` checks the whole change against the contract and answers `ready` or `not ready`, and any failed check goes to `debug`, which finds the cause before anything is fixed.

To build a whole goal while you are away, use `/vibekit:yolo`. To see how far it is, open a terminal in the same repository:

```
npx @rizukirr/vibekit status
```

It lists what is being worked on, what is still to do and what is done, and updates by itself until the run ends. Ctrl+C closes it and the run goes on.

Two rules hold everywhere. A check with no output to show did not happen. A value nobody has observed may not be written down.

## Skills

<!-- vibekit:generated:skill-list -->
| Skill | What it does | Gate |
|---|---|---|
| `brainstorm` | Use when quick's gate trips and the user picks the normal flow, or when vibe, repl or yolo hands off an intent. Hard gate, no code before an approved design. | hard |
| `debug` | Use when a check fails: a red test, a broken build, a failed unit check, or a bug you can point at. Finds a root cause and gets it refuted before anything is fixed. Diagnosis is the product. This skill never edits. | hard |
| `decide` | Loaded by repl, quick or yolo: answers every question a skill would put to the user during a run without the user. Settled answers are followed, one-way doors pause, experiments settle what they can, and two-way doors are decided and logged. | none |
| `exec` | Use when a contract is approved and implementation has not started: gives one feature to one fresh subagent, splits only independent parts into units that own separate files, builds what they share first, runs them in parallel, checks every unit itself, and routes failures back instead of repairing them. | hard |
| `hardware-care` | Loaded by yolo in build and step mode: checks the processor and memory before heavy work and runs at once when there is space. When the computer is too full, the yolo sessions on it talk in one chat room, whatever agent they run in, and settle who goes first and who uses less. | none |
| `lazy` | Use at the start of any coding work: writing, adding, refactoring, fixing, designing. The laziness ladder, stdlib and native features before new code, one line before fifty. Stays on after. | none |
| `plain` | Use before writing any text, in chat or into a file. Thirteen rules that hold in every string you emit, including code comments, commit messages, PR bodies and docs. No em dash, no semicolon, no hard wrapping inside a paragraph, no curly quotes, no decorative emoji, no title case in headings, no bold label lists, no heading echo, no fragment runs, no padded triads, no rejected straw options, no unraised objections, no writing about the previous version. Stays on after. | none |
| `quick` | Use before any implementation work: features, fixes, behavior changes. Checks the size first, then thinks the design through silently, builds in one go and proves it works by running it. Asks the user to move big work to the normal flow or repl. | hard |
| `repl` | Use when the user types /vibekit:repl: brainstorms without the user, shows a plain summary of the contract and waits for a go, then carries exec, verify and debug to the end with no human input, deciding by decide's rules and stopping only for what the user alone can decide. | none |
| `retro` | Use when a run ended and a debug report in it carried a Class: other than none, or when the user types /vibekit:retro: looks back over this session's failures and friction, proposes checks and rules that would catch them next time, and writes only what the user picks. | none |
| `terse` | Use at the start of every session. Compress narration, never artifacts. Questions, evidence, contracts and warnings stay verbatim. Stays on after. | none |
| `verify` | Use before claiming a change is done, fixed or passing: checks the whole change against its contract, runs the checks no single unit could, hunts for the bugs the change produced, and returns ready or not ready. Evidence or it did not happen. | hard |
| `vibe` | Run a short intent through the pipeline. Invoked as /vibekit:vibe. Hands off to brainstorm and does nothing else. | none |
| `yolo` | Use when the user types /vibekit:yolo: turns a goal into a task list the user reviews once, then builds it while the user is away, with no human input, one fresh session per task and independent tasks at the same time, each through repl's pipeline into its own pull request, merged once its checks pass, or straight onto the base branch in brave mode. | none |
<!-- /vibekit:generated -->

A `hard` gate refuses to go on until its condition is met. `none` shapes behaviour without blocking. `quick`, `lazy`, `plain` and `terse` are loaded at the start of every session.

## Tested against

| Runtime | What was checked |
|---|---|
| Claude Code | installed by the installer against 2.1.334, start-up hook tested in CI on Linux and Windows |
| Codex | installed by the installer and listed as enabled, against 0.172.0 |
| opencode | installed and plugin loaded against 2.4.3, all skills listed against 2.0.26 |
| Antigravity | installed by the installer against 1.5.21, a session confirmed the rules loaded against 1.1.20 |
| Pi | installed and listed against 1.6.0, no session has confirmed the skills load |

## Development

```
npm run generate    # regenerate every derived file
npm run check       # fail if a generated file is out of date
npm test            # unit tests
```

Adding a skill is adding one folder under `skills/` with a `SKILL.md`, then running `npm run generate`. Never edit a generated file by hand.

Evals run skills in real `claude` sessions, so they cost money. Always start with `--dry-run`, which prints the plan and the cost without running anything. The eval runner has no `--help`, and any unknown flag starts a full run.

```
npm run eval -- --dry-run                          # print the plan and cost, run nothing
npm run eval                                       # candidate only
npm run eval -- --baseline v2 --candidate HEAD     # A/B two git refs
npm run eval -- --judge                            # also grade whether the skill was followed
```

The [submission guide](submission/README.md) covers the OpenAI upload.

## Credits

I built vibekit from scratch. These projects are my inspiration:

- Matt Pocock's skills: https://github.com/mattpocock/skills
- Lauren Tan's pstack: https://github.com/cursor/plugins/tree/main/pstack
- obra's superpowers: https://github.com/obra/superpowers
- caveman: https://github.com/JuliusBrussee/caveman
- ponytail: https://github.com/DietrichGebert/ponytail

## License

MIT. Copyright (c) 2026 Rizki Rakasiwi. See [LICENSE](LICENSE).
