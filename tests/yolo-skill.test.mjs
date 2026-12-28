// tests/yolo-skill.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { COMMANDS, parseTasks } from '../bin/yolo.mjs'

const skill = readFileSync('skills/yolo/SKILL.md', 'utf8')

// The loop parses the file the skill writes. The example in the skill is the
// format's only definition, so it must parse with every field the loop reads.
test('the tasks file example parses with every field the loop reads', () => {
  const example = skill.split('## The tasks file')[1].match(/```\n([\s\S]*?)```/)[1]
  const { header, tasks } = parseTasks(example)
  for (const key of ['goal', 'base', 'mode', 'deadline', 'max tasks', 'status', 'last step', 'full check', 'note']) assert.ok(key in header, `${key} missing`)
  assert.ok(tasks.length >= 1)
  for (const task of tasks) {
    assert.ok('after' in task)
    assert.ok('state' in task)
  }
})

test('names every runtime the loop accepts', () => {
  for (const id of Object.keys(COMMANDS)) assert.match(skill, new RegExp('`' + id + '`'))
})

// Brave mode pushes unreviewed code to the base branch, so the user must be
// asked before the go, and normal must be what a silent reply gets.
test('asks for the mode before the go, with normal as the default', () => {
  const ask = skill.indexOf('1. Normal (default)')
  assert.ok(ask > 0 && skill.indexOf('2. Brave:') > ask)
  assert.ok(skill.indexOf('On go, set `status: ready`') > skill.indexOf('2. Brave:'))
  assert.match(skill, /A mode the reply leaves out is normal/)
})
