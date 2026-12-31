/** Story 1236: a workflow given without one of its parts is refused in words. */
import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { workflowPartProblems } from '@crombolo/schema'
import { BACKOFFICE, signedInServer } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const stage = { alias: 'review', approvers: ['administrators'], next: [] }
const whole = {
  alias: 'deskCheck',
  name: 'Desk check',
  appliesTo: { branches: [], contentTypes: [] },
  stages: [stage],
}
const covering = (appliesTo: unknown) => ({ ...whole, appliesTo })
const staged = (part: object) => ({ ...whole, stages: [{ ...stage, ...part }] })

const LACKING: Array<[string, unknown, string]> = [
  ['no name', { ...whole, name: undefined }, 'The workflow has no name.'],
  [
    'no appliesTo',
    covering(undefined),
    'The workflow has no appliesTo, which says what it covers.',
  ],
  [
    'no branches',
    covering({ contentTypes: [] }),
    'The workflow’s appliesTo has no branches, which may be an empty list.',
  ],
  [
    'no contentTypes',
    covering({ branches: [] }),
    'The workflow’s appliesTo has no contentTypes, which may be an empty list.',
  ],
  [
    'branches as text',
    covering({ branches: 'news', contentTypes: [] }),
    'The workflow’s appliesTo gives branches as something other than a list of names.',
  ],
  [
    'kinds as a number',
    covering({ branches: [], contentTypes: [], kinds: 1 }),
    'The workflow’s appliesTo gives kinds as something other than a list of names.',
  ],
  ['no stages', { ...whole, stages: undefined }, 'The workflow has no stages, which is a list.'],
  ['a stage that is nothing', { ...whole, stages: [null] }, 'Stage 1 is not a stage.'],
  ['a stage with no alias', staged({ alias: undefined }), 'Stage 1 has no alias.'],
  [
    'a stage with no next',
    staged({ next: undefined }),
    'The stage “review” has no next, which may be an empty list.',
  ],
  [
    'a stage with no approvers',
    staged({ approvers: undefined }),
    'The stage “review” has no approvers, the user groups it asks.',
  ],
  [
    'a stage placed nowhere',
    staged({ position: {} }),
    'The stage “review” has a position without an x and a y.',
  ],
]

mkdirSync(join(process.cwd(), 'output'), { recursive: true })
const dir = mkdtempSync(join(process.cwd(), 'output', 'workflow-given-'))
let close: (() => unknown) | undefined
afterAll(async () => {
  await close?.()
  rmSync(dir, { recursive: true, force: true })
})

test('a workflow with the parts it needs has no problem, and one that is nothing is missing', () => {
  expect(workflowPartProblems(whole, 'a.ts')).toEqual([])
  expect(workflowPartProblems(null, 'a.ts').map((p) => p.message)).toEqual([
    'the workflow is missing',
  ])
})

test('saving or trying one that lacks a part is refused, naming it, and writes nothing', async () => {
  const schemaDir = join(dir, 'schema')
  const componentsDir = join(dir, 'components')
  mkdirSync(schemaDir)
  writeFileSync(join(schemaDir, 'schema.ts'), SCHEMA_TS)
  mkdirSync(componentsDir)
  const h = await signedInServer({
    config: { siteDir: dir, schemaDir, componentsDir, schemaWritable: true },
  })
  close = () => h.db.close()
  const api = `${BACKOFFICE}/crombolo/api/approvals/workflows/deskCheck`
  const file = join(componentsDir, 'workflows', 'deskCheck.ts')
  const answers: unknown[] = []
  for (const [named, workflow] of LACKING)
    for (const address of [api, `${api}/preview`]) {
      const answer = await h.put(address, { workflow })
      const body = await answer.text()
      answers.push([named, answer.status, answer.status === 400 ? JSON.parse(body).message : body])
    }
  expect(answers).toEqual(
    LACKING.flatMap(([named, , says]) => [
      [named, 400, says],
      [named, 400, says],
    ]),
  )
  expect((await h.put(api, null)).status).toBe(400)
  expect(existsSync(file)).toBe(false)

  const saved = await h.put(api, { workflow: whole })
  expect(saved.status, await saved.clone().text()).toBe(200)
  expect(existsSync(file)).toBe(true)
})
