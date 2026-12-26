/** Story 906: every change is taken by Main or by a workspace, whatever the site asks of Main. */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { WORKSPACE_OPERATIONS, WORKSPACE_REFUSALS } from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)
const PLUGIN = `${BACKOFFICE}/crombolo/api`
const WORKSPACES = `${PLUGIN}/workspaces`

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const REVIEW = `import { workflow } from '@crombolo/crombolo/schema'

export const review = workflow({
  name: 'Review',
  appliesTo: { kinds: ['media', 'library', 'types', 'settings'] },
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`

/** What stands in Main's way: the setting, or a workflow covering every kind. */
type Rule = 'setting' | 'workflow'
const RULES: Rule[] = ['setting', 'workflow']

async function site(rule: Rule) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'every-change-'))
  made.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'css/site.css': 'body { color: black; }\n',
    ...(rule === 'workflow' ? { 'components/workflows/review.ts': REVIEW } : {}),
  })
  const admin = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      mainWorkspaceOnly: rule === 'setting',
    },
  })
  open.push(admin)
  const call = (method: string, path: string, body?: unknown, workspace?: string) =>
    admin.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const opened = async (name: string) =>
    ((await (await call('POST', WORKSPACES, { name })).json()) as { key: string }).key
  return { admin, root, call, opened }
}

const FAMILIES =
  /DocumentType|MediaType|MemberType|DataType|PartialView|Stylesheet|Script|Template|Dictionary|Language|Blueprint|Element|Media|^(Post|Put|Patch|Delete)(RecycleBin)?Document/
const READS = /AvailableCompositions|QueryExecute|Filter$|Validate/

const NOT_IN_A_WORKSPACE = 'Not in a workspace'

for (const rule of RULES)
  describe(`every change has a place (${dialectUnderTest}, story 906), with the ${rule}`, () => {
    test('no operation is refused by Main and by a workspace alike', async () => {
      const s = await site(rule)
      const space = await s.opened('Anything')
      const writes = listOperations(loadSpec()).filter(
        ({ operationId: id, method }) =>
          method.toUpperCase() !== 'GET' && FAMILIES.test(id) && !READS.test(id),
      )
      const known = new Set(writes.map((o) => o.operationId))
      expect(
        [...WORKSPACE_REFUSALS.keys()].filter((id) => !known.has(id) && !id.startsWith('Get')),
      ).toEqual([])
      const nowhere: string[] = []
      for (const { operationId: id, method, path } of writes) {
        if (WORKSPACE_OPERATIONS.has(id)) continue
        const at = path
          .replace('/umbraco/management/api/v1', V1)
          .replace(/\{id\}/g, crypto.randomUUID())
          .replace(/\{[^}]+\}/g, encodeURIComponent('/none'))
        const refusedBy = async (workspace?: string) => {
          const answer = await s.call(method.toUpperCase(), at, { name: 'x' }, workspace)
          if (answer.status !== 409) return false
          const said = (await answer.json()) as { title: string; operationStatus?: string }
          return said.operationStatus === 'Covered' || said.title === NOT_IN_A_WORKSPACE
        }
        if ((await refusedBy()) && (await refusedBy(space))) nowhere.push(id)
      }
      expect(nowhere).toEqual([])
    })
  })
