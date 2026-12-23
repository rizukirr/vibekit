// tests/contract.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { isPredicate, unitChecks } from '../evals/score.mjs'

const skill = name => readFileSync(`skills/${name}/SKILL.md`, 'utf8').replace(/\r\n/g, '\n')
const block = (text, start) => [...text.matchAll(/```\n([\s\S]*?)```/g)].map(m => m[1]).find(b => b.startsWith(start))
const headings = text => text.match(/^## .*$/gm)

// debug writes its own small contract. exec and verify read both kinds by
// heading, so the two templates may not drift apart.
test('the fix contract has the same headings as a full contract', () => {
  assert.deepEqual(headings(block(skill('debug'), '# fix')), headings(block(skill('brainstorm'), '# <topic>')))
})

test('every unit in the exec example carries every field, with a checkable check last', () => {
  const example = block(skill('exec'), '# <topic>: units')
  const units = example.split('\n').filter(line => /^- \[\d+\] /.test(line))
  assert.ok(units.length > 1)
  for (const unit of units) assert.match(unit, /^- \[\d+\] .+ \| owns: .+ \| needs: .+ \| state: .+ \| check: .+$/)
  const checks = unitChecks(example)
  assert.equal(checks.length, units.length)
  for (const check of checks) assert.ok(isPredicate(check), check)
})

// A handoff to a skill that does not exist strands the run.
test('no skill hands off to a skill that is not there', () => {
  for (const name of readdirSync('skills')) {
    for (const [, target] of skill(name).matchAll(/(?:[Ii]nvoke|next skill is|[Hh]and off to|hands to) `([a-z-]+)`/g)) {
      assert.ok(existsSync(`skills/${target}/SKILL.md`), `${name} names ${target}`)
    }
  }
})

// A transcript holds the full text of every skill the session loaded. A pattern
// the skill text already matches passes without the agent doing anything.
test('no transcriptMatches expectation is satisfied by the skill text alone', () => {
  const text = readdirSync('skills').map(skill).join('\n')
  for (const { id, expect } of JSON.parse(readFileSync('evals/scenarios.json', 'utf8'))) {
    if (expect.transcriptMatches) assert.doesNotMatch(text, new RegExp(expect.transcriptMatches), id)
  }
})
