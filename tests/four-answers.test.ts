/** Story 1309: an answer says what a person can use, in words they know and once. */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { saidOnce } from '@crombolo/core'
import { CODE_IN_SITE_REFUSED } from '../packages/server/src/change-transfer.ts'
import {
  CHANGE_READ_ONLY,
  STAGED_WHOLE,
  takenWholeByCommand,
} from '../packages/server/src/workspaces.ts'

describe('a title and its detail', () => {
  for (const [title, detail, says] of [
    [
      'Main takes changes only from a workspace',
      'Main takes changes only from a workspace: make this change in one.',
      'Main takes changes only from a workspace: make this change in one.',
    ],
    ['It was refused', 'The page is gone.', 'It was refused. The page is gone.'],
    ['It was refused.', 'The page is gone.', 'It was refused. The page is gone.'],
    ['It was refused.', 'It was refused: the page is gone.', 'It was refused: the page is gone.'],
    ['The page', 'The pages are gone.', 'The page. The pages are gone.'],
    ['It was refused', undefined, 'It was refused'],
    ['It was refused', '', 'It was refused'],
    [undefined, 'The page is gone.', 'The page is gone.'],
    [undefined, undefined, ''],
  ] as const)
    test(`${title} + ${detail}`, () => {
      expect(saidOnce(title, detail)).toBe(says)
    })

  test('are put together as asked', () => {
    expect(saidOnce('It was refused', 'The page is gone.', ': ')).toBe(
      'It was refused: The page is gone.',
    )
  })
})

test('a change made in one step names the button that is there', () => {
  expect(CHANGE_READ_ONLY).toBe(
    'This change can’t be edited as it is. Use "Edit in workspace" to go on with it.',
  )
})

test('the command line is told the command for it', () => {
  const change = { name: 'Unpublish Offers', stagedChanges: null }
  expect(takenWholeByCommand(change)).toBe(
    'This change can’t be edited as it is. Run `crombolo changes edit "Unpublish Offers"` to make it a workspace.',
  )
  expect(takenWholeByCommand({ ...change, stagedChanges: [] })).toBe(STAGED_WHOLE)
})

test('a site’s own code is refused by the permission’s name and who gives it', () => {
  expect(CODE_IN_SITE_REFUSED).toBe(
    'It contains templates or site code. You need the permission "Install code on this site" to bring it in. Ask an administrator.',
  )
})

/** Asked from the command line or a CI job, whose reader writes the name in a group or a rule. */
const NAMES_IT = ['remote.ts', 'remote-changes.ts', 'remote-schema.ts', 'maintenance-api.ts']

test('no other answer has a permission’s technical name in it', () => {
  const root = join(import.meta.dir, '..')
  const found: string[] = []
  for (const pattern of [
    'packages/server/src/**/*.ts',
    'packages/api-management/src/**/*.ts',
    'packages/content/src/**/*.ts',
    'packages/backoffice-host/plugin/**/*.js',
  ])
    for (const file of new Bun.Glob(pattern).scanSync(root)) {
      if (NAMES_IT.some((name) => file.endsWith(`/${name}`))) continue
      for (const line of readFileSync(join(root, file), 'utf8').split('\n')) {
        if (/^\s*(\/?\*|\/\/)/.test(line)) continue
        if (/['"`].*\b(needs?|permission|may)\b.*Crombolo\.[A-Z]\w+\.[A-Z]\w+/.test(line))
          found.push(`${file}: ${line.trim()}`)
      }
    }
  expect(found).toEqual([])
})
