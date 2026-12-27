// tests/skeleton.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'

const config = JSON.parse(readFileSync('vibekit.config.json', 'utf8'))

test('config names a bootstrap skill that exists', () => {
  assert.ok(existsSync(`skills/${config.bootstrap}/SKILL.md`))
})

test('config names only runtimes that will have emitters', () => {
  assert.deepEqual(config.runtimes, ['claude-code', 'codex', 'opencode', 'antigravity', 'pi'])
})

test('every stub skill has a SKILL.md', () => {
  for (const name of ['quick', 'vibe']) {
    assert.ok(existsSync(`skills/${name}/SKILL.md`), `${name} missing`)
  }
})

test('mixed markdown files carry balanced marker regions', () => {
  for (const [file, id] of [['CLAUDE.md', 'trigger-table'], ['AGENTS.md', 'trigger-table'], ['rules/AGENTS.md', 'trigger-table'], ['README.md', 'skill-list']]) {
    const text = readFileSync(file, 'utf8')
    assert.ok(text.includes(`<!-- vibekit:generated:${id} -->`), `${file} missing open marker`)
    assert.ok(text.includes('<!-- /vibekit:generated -->'), `${file} missing close marker`)
  }
})

// Claude Code replaces $0, $1 and $ARGUMENTS in a skill with words of the request.
test('no skill or command holds text that a request would replace', () => {
  const files = ['skills', 'commands'].flatMap(dir => readdirSync(dir, { recursive: true }).map(file => `${dir}/${file}`)).filter(file => file.endsWith('.md'))
  assert.ok(files.length > 10)
  assert.deepEqual(files.filter(file => /\$(\d|ARGUMENTS)/.test(readFileSync(file, 'utf8'))), [])
})
