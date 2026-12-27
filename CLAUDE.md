# vibekit

Guardrailed vibe-coding pipeline. Skills auto-trigger at their trigger points.

## Auto-trigger map

<!-- vibekit:generated:trigger-table -->
| Trigger condition | Skill | Gate |
|---|---|---|
| Escalated by quick, or invoked by vibe, repl or yolo | `brainstorm` | hard |
| A check failed: verify returned not ready on a failed check, a unit check failed in exec, or a failure was reported | `debug` | hard |
| Loaded by repl, quick or yolo at the start of its run, never fires on its own | `decide` | none |
| Contract approved, implementation not yet started | `exec` | hard |
| Loaded by yolo in build and step mode, never fires on its own | `hardware-care` | none |
| First moment of any coding work, invoke once, then it stays on | `lazy` | none |
| Before the first text of the session is written, whether prose or a file, invoke once, then it stays on | `plain` | none |
| About to start creative or implementation work, before code is written | `quick` | hard |
| Invoked explicitly as a slash command, never fires on its own | `repl` | none |
| A run ended, and a debug report in it carried a Class: other than none | `retro` | none |
| First response of the session, invoke once, then it stays on | `terse` | none |
| Implementation complete, before any claim that work is done | `verify` | hard |
| Invoked explicitly as a slash command, never fires on its own | `vibe` | none |
| Invoked explicitly as a slash command, never fires on its own | `yolo` | none |
<!-- /vibekit:generated -->

## Contributing

Adding a skill is creating one directory under `skills/`. Run `npm run generate`
afterwards; never hand-edit a generated file.

## Rules

- For cmd.exe batch behaviour, measure the construct in Windows CI before building a fix on it. This Linux box cannot run batch.
- Skills invoked in this repo load from the installed plugin cache (`~/.claude/plugins/cache/.../vibekit/<version>`), not from `skills/` here. After changing a skill, the session keeps running the old text until the plugin is updated.
- `docs/` is gitignored and holds specs and plans from before the contract flow. Never commit it. Contracts and units files live in `.vibe-worktrees/`, also ignored.
- A change under `hooks/` is not done until the `hook (windows-latest)` CI job passes. Push and read it before `verify` returns ready.
- CI runs only on pull requests and on pushes to `main` and `v2` (`.github/workflows/ci.yml`), so a branch needs a draft PR before the `hook (windows-latest)` job runs.
- `agy -p` auto-denies shell commands, so a headless agy write check fails before `write_file` is reached. Run agy's write check in an interactive session.
