/**
 * Stories 1224 and 1228: a site in production starts again after its workflows are changed in
 * Settings, and on older files a save there changes one workflow alone.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { SchemaWorkflow } from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
  OLDER_FILES,
  updateSchemaStateHash,
} from '@crombolo/data'
import { hashSchemaSet, olderFiles, type SchemaSet, workflowsAhead } from '@crombolo/schema'
import { onlyWorkflowsChanged } from '../packages/server/src/approvals-api.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

/** In the checkout, as a view is imported from under its `node_modules`. */
const VIEWS = join(import.meta.dir, '..', '.crombolo', `workflow-start-${process.pid}`)
const made: string[] = [VIEWS]
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const ARTICLE = 'components/content-types/article.type.ts'
const SIGN_OFF = 'components/workflows/signOff.ts'
const LEGAL = 'components/workflows/legal.ts'
const article = (name: string) =>
  `import { pageType } from '@crombolo/crombolo/schema'\n\nexport const article = pageType({ name: '${name}', allowAtRoot: true })\n`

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
  const has = (path: string) => existsSync(join(root, path))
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
    workspaces: true,
    logsDir: join(root, 'logs'),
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
  /** The workflow there as the site started, so that what follows is the only change. */
  const withSignOff = async () => {
    write(SIGN_OFF, WRITTEN)
    write('schema/schema.ts', SCHEMA_TS.replace("'1.0.0'", "'1.0.1'"))
    expect(await again()).toEqual(['Sign off'])
  }
  const logged = () =>
    readdirSync(join(root, 'logs'))
      .map((file) => readFileSync(join(root, 'logs', file), 'utf8'))
      .join('')
  /** A workspace with a new article in it, sent for approval. */
  const waiting = async () => {
    await signInAsGroup(now, 'editor')
    const made = await now.post(WORKSPACES, { name: 'Spring' })
    expect(made.status).toBe(201)
    const { key } = (await made.json()) as { key: string }
    const type = await new ContentTypeRepository(now.server.db).byAlias('article')
    const page = await now.call(`${V1}/document`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({
        documentType: { id: type?.key },
        template: null,
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Spring news' }],
      }),
    })
    expect(page.status, await page.clone().text()).toBe(201)
    const { findings } = await now.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    const sent = await now.post(`${WORKSPACES}/${key}/send`, { accept: findings.map((f) => f.id) })
    expect(sent.status, await sent.clone().text()).toBe(201)
    return key
  }
  const requestOf = async (key: string) => {
    const { request } = await now.json<{ request: { key: string; state: string } }>(
      `${WORKSPACES}/${key}/request`,
    )
    return { key: request.key, state: request.state }
  }
  /** Closed, and `count` servers started on the one database beside each other: the workflows each has. */
  const together = async (count: number) => {
    await now.db.close()
    const started: Harness[] = []
    for (let n = 0; n < count; n++)
      started.push(
        await signedInServer({ config: { ...config, nodeId: `server-${n}` }, keepDatabase: true }),
      )
    const listed = await Promise.all(
      started.map((one) => one.json<{ items: Array<{ name: string }> }>(`${APPROVALS}/workflows`)),
    )
    now = started[0] as Harness
    for (const one of started.slice(1)) await one.db.close()
    return listed.map(({ items }) => items.map((item) => item.name))
  }
  return {
    write,
    read,
    has,
    remove,
    save,
    again,
    hash,
    ok,
    withSignOff,
    logged,
    waiting,
    requestOf,
    together,
    here: (): Harness => now,
  }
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
      if (first) await s.withSignOff()
      await does(s)
      expect(await s.again()).toEqual(left)
    } finally {
      await s.here().db.close()
    }
  })

/** The site's files as they are now, and how to put them back over what is there: an older deploy. */
const copyOf = (s: Site) => {
  const files = [SIGN_OFF, LEGAL, 'schema/schema.ts', ARTICLE].map(
    (path) => [path, s.has(path) ? s.read(path) : undefined] as const,
  )
  return () => {
    for (const [path, text] of files)
      if (text !== undefined) s.write(path, text)
      else if (s.has(path)) s.remove(path)
  }
}

const OLDER: Array<{ says: string; first?: true; does(s: Site): Promise<void>; left: string[] }> = [
  { says: 'made', does: (s) => s.save(), left: ['Sign off'] },
  { says: 'changed', first: true, does: (s) => s.save('Second look'), left: ['Second look'] },
  {
    says: 'changed twice',
    first: true,
    does: async (s) => {
      await s.save('Second look')
      await s.save('Third look')
    },
    left: ['Third look'],
  },
  {
    says: 'deleted',
    first: true,
    does: (s) => s.ok(s.here().del(`${APPROVALS}/workflows/signOff`)),
    left: [],
  },
]

for (const { says, first, does, left } of OLDER)
  test(`a site deployed with its files from before a workflow was ${says} starts, and goes by Settings`, async () => {
    const s = await site()
    try {
      if (first) await s.withSignOff()
      const older = copyOf(s)
      await does(s)
      const newer = copyOf(s)
      older()
      expect(await s.again()).toEqual(left)
      expect(s.logged()).toContain(SIGN_OFF)
      expect(await s.again()).toEqual(left)
      // Its files brought in, it starts from them, and the older ones are no longer the last synced.
      newer()
      expect(await s.again()).toEqual(left)
      older()
      expect(await s.again()).toContain(STUCK)
    } finally {
      await s.here().db.close()
    }
  })

test('a workspace waiting under a workflow made in Settings still waits after an older deploy', async () => {
  const s = await site()
  try {
    const older = copyOf(s)
    await s.save()
    const key = await s.waiting()
    const before = await s.requestOf(key)
    expect(before.state).toBe('waiting')
    older()
    expect(await s.again()).toEqual(['Sign off'])
    expect(await s.requestOf(key)).toEqual(before)
  } finally {
    await s.here().db.close()
  }
})

test('another definition changed by hand on the older files is refused', async () => {
  const s = await site()
  try {
    const older = copyOf(s)
    await s.save()
    older()
    s.write(ARTICLE, article('Story'))
    expect(await s.again()).toContain(STUCK)
    older()
    expect(await s.again()).toEqual(['Sign off'])
  } finally {
    await s.here().db.close()
  }
})

test('a new version without the workflow removes it, which the start before warned of', async () => {
  const s = await site()
  try {
    const older = copyOf(s)
    await s.save()
    older()
    expect(await s.again()).toEqual(['Sign off'])
    expect(s.logged()).toContain('new version')
    s.write('schema/schema.ts', SCHEMA_TS.replace("'1.0.0'", "'1.0.1'"))
    expect(await s.again()).toEqual([])
  } finally {
    await s.here().db.close()
  }
})

test('several servers start beside each other on the older files', async () => {
  const s = await site()
  try {
    const older = copyOf(s)
    await s.save()
    older()
    expect(await s.together(3)).toEqual([['Sign off'], ['Sign off'], ['Sign off']])
  } finally {
    await s.here().db.close()
  }
})

test('a site an earlier release started on older files takes the next save', async () => {
  const s = await site()
  try {
    const older = copyOf(s)
    const { value } = await s.hash()
    await s.save()
    // As 0.117.0 left it: the hash of the files before the save, and nothing kept of them.
    await (await s.hash()).put(value as string)
    await s.here().server.db.q.deleteFrom('key_value').where('key', '=', OLDER_FILES).execute()
    older()
    expect(await s.again()).toEqual(['Sign off'])
    await s.save('Second look')
    expect(await s.again()).toEqual(['Second look'])
  } finally {
    await s.here().db.close()
  }
})

test('what is told of each workflow that Settings has otherwise', () => {
  const flow = (alias: string, more: object = {}) =>
    ({ ...signOff(alias), alias, stages: [], ...more }) as unknown as SchemaWorkflow
  const told = workflowsAhead(
    [flow('same'), flow('changed'), flow('off'), flow('gone')],
    [
      flow('same'),
      flow('changed', { unpublish: true }),
      flow('off', { enabled: false }),
      flow('new'),
    ],
    (alias) => `${alias}.ts`,
  )
  expect(told.map(({ name, file, how }) => [name, file, how])).toEqual([
    ['changed', 'changed.ts', 'changed'],
    ['off', 'off.ts', 'changed'],
    ['new', 'new.ts', 'made'],
    ['gone', 'gone.ts', 'deleted'],
  ])
})

test('which files a start takes for those from before a workflow was changed', () => {
  const kept = { state: 4, from: 'old', now: 'new' }
  const at = { state: 4, stored: 'new', ahead: 'other', kept }
  expect(olderFiles({ ...at, hash: 'old' })).toBe('kept')
  expect(olderFiles({ ...at, hash: 'else' })).toBe('other')
  expect(olderFiles({ ...at, hash: 'old', state: 5 })).toBe('other')
  expect(olderFiles({ ...at, hash: 'old', stored: 'later' })).toBe('other')
  expect(olderFiles({ ...at, hash: 'old', kept: undefined })).toBe('other')
  expect(olderFiles({ ...at, hash: 'new', ahead: 'new' })).toBe('same')
  expect(olderFiles({ ...at, hash: 'new' })).toBe('unrecorded')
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

describe('a workflow changed in Settings on a site running older files (story 1228)', () => {
  const legal = {
    ...signOff('Legal'),
    alias: 'legal',
    appliesTo: { branches: [], contentTypes: [], kinds: ['media'] },
  }
  const saveLegal = (s: Site) =>
    s.ok(s.here().put(`${APPROVALS}/workflows/legal`, { workflow: legal }))
  const sorted = (found: string | string[]) =>
    typeof found === 'string' ? found : [...found].sort()
  const names = async (s: Site) =>
    (await s.here().json<{ items: Array<{ name: string }> }>(`${APPROVALS}/workflows`)).items
      .map((item) => item.name)
      .sort()
  /** Changed in Settings, then started on the files from before that. */
  const onOlder = async (s: Site, first: boolean, does: () => Promise<void>) => {
    if (first) await s.withSignOff()
    const older = copyOf(s)
    await does()
    older()
    await s.again()
    return older
  }

  for (const { says, first, does, left } of OLDER)
    test(`another is saved, and one ${says} there stays so`, async () => {
      const s = await site()
      try {
        const older = await onOlder(s, first === true, () => does(s))
        await saveLegal(s)
        const all = [...left, 'Legal'].sort()
        expect(await names(s)).toEqual(all)
        expect(s.has(SIGN_OFF)).toBe(left.length > 0)
        const own = copyOf(s)
        // The older files deployed again; a start on the site's own then forgets them.
        older()
        expect(sorted(await s.again())).toEqual(all)
        own()
        expect(sorted(await s.again())).toEqual(all)
      } finally {
        await s.here().db.close()
      }
    })

  test('what waits under one the files lack still waits', async () => {
    const s = await site()
    try {
      const older = copyOf(s)
      await s.save()
      const key = await s.waiting()
      const before = await s.requestOf(key)
      older()
      await s.again()
      await saveLegal(s)
      expect(await s.requestOf(key)).toEqual(before)
    } finally {
      await s.here().db.close()
    }
  })

  const ACTS: Array<{ says: string; does(s: Site): Promise<void>; left: string[] }> = [
    {
      says: 'turned off',
      does: (s) => s.ok(s.here().post(`${APPROVALS}/switch/signOff`, { on: false })),
      left: ['Sign off'],
    },
    {
      says: 'deleted',
      does: (s) => s.ok(s.here().del(`${APPROVALS}/workflows/signOff`)),
      left: [],
    },
    {
      says: 'saved as its source',
      async does(s) {
        const path = `${APPROVALS}/workflows/signOff/source`
        const { source } = await s.here().json<{ source: { content: string } }>(path)
        const content = source.content.replace('Sign off', 'Read first')
        await s.ok(s.here().put(path, { content }))
      },
      left: ['Read first'],
    },
  ]
  for (const { says, does, left } of ACTS)
    test(`one the files lack is ${says}`, async () => {
      const s = await site()
      try {
        await onOlder(s, false, () => s.save())
        await does(s)
        expect(await names(s)).toEqual(left)
        expect(await s.again()).toEqual(left)
      } finally {
        await s.here().db.close()
      }
    })

  test('its source is what Settings has, and not the older file', async () => {
    const s = await site()
    try {
      await onOlder(s, true, () => s.save('Second look'))
      const { source } = await s
        .here()
        .json<{ source: { path: string; content: string } }>(
          `${APPROVALS}/workflows/signOff/source`,
        )
      expect(source.path).toBe(SIGN_OFF)
      expect(source.content).toContain('Second look')
      expect(s.read(SIGN_OFF)).toBe(WRITTEN)
    } finally {
      await s.here().db.close()
    }
  })

  test('a file changed by hand is not written over', async () => {
    const s = await site()
    try {
      await onOlder(s, true, () => s.save('Second look'))
      const byHand = WRITTEN.replace("'Sign off'", "'By hand'")
      s.write(SIGN_OFF, byHand)
      await saveLegal(s)
      expect(s.read(SIGN_OFF)).toBe(byHand)
    } finally {
      await s.here().db.close()
    }
  })
})
