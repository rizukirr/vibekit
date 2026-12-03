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
  for (const key of ['goal', 'base', 'deadline', 'max tasks', 'status', 'last step', 'note']) assert.ok(key in header, `${key} missing`)
  assert.ok(tasks.length >= 1)
  for (const task of tasks) {
    assert.ok('after' in task)
    assert.ok('state' in task)
  }
})

test('names every runtime the loop accepts', () => {
  for (const id of Object.keys(COMMANDS)) assert.match(skill, new RegExp('`' + id + '`'))
})
