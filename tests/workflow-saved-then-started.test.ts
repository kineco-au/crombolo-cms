/** Story 1224: a site in production starts again after its workflows are changed in Settings. */
import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { SchemaWorkflow } from '@crombolo/core'
import { currentSchemaState, updateSchemaStateHash } from '@crombolo/data'
import { hashSchemaSet, type SchemaSet } from '@crombolo/schema'
import { onlyWorkflowsChanged } from '../packages/server/src/approvals-api.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

/** In the checkout, as a view is imported from under its `node_modules`. */
const VIEWS = join(import.meta.dir, '..', '.crombolo', `workflow-start-${process.pid}`)
const made: string[] = [VIEWS]
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`
const ARTICLE = 'components/content-types/article.type.ts'
const SIGN_OFF = 'components/workflows/signOff.ts'
const article = (name: string) =>
  `import { pageType } from '@crombolo/crombolo/schema'\n\nexport const article = pageType({ name: '${name}' })\n`

const WRITTEN = `import { workflow } from '@crombolo/crombolo/schema'
import { article } from '../content-types/article.type.ts'

export const signOff = workflow({
  name: 'Sign off',
  appliesTo: { contentTypes: [article] },
  onChange: 'restart',
  stages: [{ alias: 'edit', name: 'Edit', approvers: ['editor'] }],
})
`

const signOff = (name = 'Sign off') => ({
  alias: 'signOff',
  name,
  appliesTo: { branches: [], contentTypes: ['article'] },
  onChange: 'restart',
  stages: [
    { alias: 'edit', name: 'Edit', approvers: ['editor'], next: [], position: { x: 0, y: 0 } },
  ],
})

/** A site in production whose definitions can be changed on it, and how it starts again. */
async function site() {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-workflow-start-'))
  made.push(root)
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  const remove = (path: string) => rmSync(join(root, path))
  write('schema/schema.ts', SCHEMA_TS)
  write(ARTICLE, article('Article'))
  const config = {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    componentsCacheDir: VIEWS,
    sqliteFile: join(root, 'site.db'),
    schemaWritable: true,
    development: false,
  }
  let now = await signedInServer({ config })
  const ok = async (response: Promise<Response>) => {
    const answer = await response
    expect(answer.status, await answer.clone().text()).toBe(200)
  }
  const save = (name?: string) =>
    ok(now.put(`${APPROVALS}/workflows/signOff`, { workflow: signOff(name) }))
  /** Closed and started again: what stopped it, or the names of its workflows. */
  const again = async (more: { schemaRevision?: string } = {}): Promise<string | string[]> => {
    await now.db.close()
    const started = await signedInServer({
      config: { ...config, ...more },
      keepDatabase: true,
    }).catch((error: Error) => error)
    if (started instanceof Error) return started.message
    now = started
    const listed = await now.json<{ items: Array<{ name: string }> }>(`${APPROVALS}/workflows`)
    return listed.items.map((item) => item.name)
  }
  const hash = async () => {
    const { db } = now.server
    const state = await currentSchemaState(db)
    return { value: state.hash, put: (value: string) => updateSchemaStateHash(db, state.id, value) }
  }
  return { write, read, remove, save, again, hash, ok, here: (): Harness => now }
}

const STUCK = 'the definitions changed without a new version'

type Site = Awaited<ReturnType<typeof site>>

const CASES: Array<{ says: string; first?: true; does(s: Site): Promise<void>; left: string[] }> = [
  { says: 'made', does: (s) => s.save(), left: ['Sign off'] },
  { says: 'changed', first: true, does: (s) => s.save('Second look'), left: ['Second look'] },
  {
    says: 'saved as its source',
    first: true,
    does: (s) =>
      s.ok(
        s.here().put(`${APPROVALS}/workflows/signOff/source`, {
          content: s.read(SIGN_OFF).replace('Sign off', 'Read first'),
        }),
      ),
    left: ['Read first'],
  },
  {
    says: 'turned off',
    first: true,
    does: (s) => s.ok(s.here().post(`${APPROVALS}/switch/signOff`, { on: false })),
    left: ['Sign off'],
  },
  {
    says: 'turned off and on again',
    first: true,
    does: async (s) => {
      await s.ok(s.here().post(`${APPROVALS}/switch/signOff`, { on: false }))
      await s.ok(s.here().post(`${APPROVALS}/switch/signOff`, { on: true }))
    },
    left: ['Sign off'],
  },
  {
    says: 'deleted',
    first: true,
    does: (s) => s.ok(s.here().del(`${APPROVALS}/workflows/signOff`)),
    left: [],
  },
  {
    says: 'removed with all of them turned off',
    first: true,
    does: (s) => s.ok(s.here().post(`${APPROVALS}/switch`, { on: false, configuration: 'remove' })),
    left: [],
  },
]

for (const { says, first, does, left } of CASES)
  test(`a site in production starts again after a workflow is ${says}`, async () => {
    const s = await site()
    try {
      if (first) {
        // There as the site started, so that what follows is the only change.
        s.write(SIGN_OFF, WRITTEN)
        s.write('schema/schema.ts', SCHEMA_TS.replace("'1.0.0'", "'1.0.1'"))
        expect(await s.again()).toEqual(['Sign off'])
      }
      await does(s)
      expect(await s.again()).toEqual(left)
    } finally {
      await s.here().db.close()
    }
  })

test('files from before a workflow was saved are refused, saying to bring its file in', async () => {
  const s = await site()
  try {
    await s.save()
    const saved = s.read(SIGN_OFF)
    s.remove(SIGN_OFF)
    const said = await s.again()
    expect(said).toContain(STUCK)
    expect(said).toContain("such as a workflow in Settings, bring its file into the site's code")
    s.write(SIGN_OFF, saved)
    expect(await s.again()).toEqual(['Sign off'])
    s.remove(SIGN_OFF)
    s.write('schema/schema.ts', SCHEMA_TS.replace("'1.0.0'", "'1.0.1'"))
    expect(await s.again()).toEqual([])
  } finally {
    await s.here().db.close()
  }
})

test('only a change of the workflows is taken as one', () => {
  const [old, changed] = [signOff(), signOff('Second look')] as unknown as SchemaWorkflow[]
  const set = (version: string, ...workflows: (SchemaWorkflow | undefined)[]): SchemaSet => ({
    version,
    contentTypes: [],
    dataTypes: [],
    languages: [],
    workflows: workflows.filter((w) => w !== undefined),
  })
  const was = hashSchemaSet(set('1.0.0', old))
  const none = hashSchemaSet(set('1.0.0'))
  const before = [old as SchemaWorkflow]
  expect(onlyWorkflowsChanged(set('1.0.0', changed), before, was)).toBe(true)
  expect(onlyWorkflowsChanged(set('1.0.0'), before, was)).toBe(true)
  expect(onlyWorkflowsChanged(set('1.0.0', changed), [], none)).toBe(true)
  expect(onlyWorkflowsChanged(set('1.0.1', changed), before, was)).toBe(false)
  expect(onlyWorkflowsChanged(set('1.0.0', changed), [], was)).toBe(false)
  expect(onlyWorkflowsChanged(set('1.0.0', changed), before, null)).toBe(false)
})

test('a type changed by hand is still refused without a new version, a workflow saved after it', async () => {
  const s = await site()
  try {
    s.write(ARTICLE, article('Story'))
    await s.save()
    expect(await s.again()).toContain(STUCK)
  } finally {
    await s.here().db.close()
  }
})

for (const [says, release] of [
  [
    'its version raised in schema.ts',
    (s: Site) => {
      s.write('schema/schema.ts', SCHEMA_TS.replace("'1.0.0'", "'1.0.1'"))
      return {}
    },
  ],
  ['a newer revision', () => ({ schemaRevision: '1' })],
] as const)
  test(`a site an earlier release left stuck starts with ${says}`, async () => {
    const s = await site()
    try {
      const { value } = await s.hash()
      await s.save()
      await (await s.hash()).put(value as string)
      expect(await s.again()).toContain(STUCK)
      expect(await s.again(release(s))).toEqual(['Sign off'])
      await s.save('Second look')
      expect(await s.again(release(s))).toEqual(['Second look'])
    } finally {
      await s.here().db.close()
    }
  })
