/**
 * Story 693: a workflow's page lists the workspaces in it, for administrators: each waiting at
 * a stage of it, sent back by it, or approved and scheduled. A workspace under two workflows is
 * listed on each with its stage in that one; the Workflows card counts them; an administrator
 * opens one read only; the remote protocol's workflow route carries them, and the command line
 * says them.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH, REMOTE_DISCOVERY_PATH } from '@crombolo/server'
import {
  filterPills,
  inFilter,
  mayOpen,
  stageWords,
  stateColor,
  stateWords,
} from '../packages/backoffice-host/plugin/workflow-workspaces-model.js'
import { inProgressLine } from '../packages/cli/src/support/workflows.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`

const type = (
  alias: string,
  name: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const workflow = (alias: string, name: string, typeAlias: string) =>
  `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  scheduling: true,
  stages: [{ alias: 'review', name: '${name} review', approvers: ['legal'], sendBack: 'editor' }],
})
`

interface Row {
  workflow: { alias: string; name: string }
  key: string
  name: string
  sentBy: string
  state: 'waiting' | 'sent-back' | 'scheduled'
  stages: Array<{ alias: string; name: string; approvals: number; needed: number }>
  sentAt: string
  publishAt: string | null
}

const rows: Row[] = [
  {
    workflow: { alias: 'legal', name: 'Legal' },
    key: 'a',
    name: 'Spring campaign',
    sentBy: 'Priya Nair',
    state: 'waiting',
    stages: [{ alias: 'legal', name: 'Legal', approvals: 0, needed: 2 }],
    sentAt: '2026-12-18T10:00:00.000Z',
    publishAt: null,
  },
  {
    workflow: { alias: 'legal', name: 'Legal' },
    key: 'b',
    name: 'Opening hours',
    sentBy: 'Sam Lee',
    state: 'sent-back',
    stages: [{ alias: 'editors', name: 'Editors', approvals: 0, needed: 1 }],
    sentAt: '2026-12-16T10:00:00.000Z',
    publishAt: null,
  },
  {
    workflow: { alias: 'legal', name: 'Legal' },
    key: 'c',
    name: 'New year menu',
    sentBy: 'Priya Nair',
    state: 'scheduled',
    stages: [],
    sentAt: '2026-12-12T10:00:00.000Z',
    publishAt: '2027-01-01T09:00:00.000Z',
  },
]

describe('what the In progress tab says (story 693)', () => {
  test('each row: its stage with how many of how many, its state, and whether it opens', () => {
    expect(rows.map(stageWords)).toEqual(['Legal · 0 of 2', 'Editors', 'Approved'])
    expect(stateWords(rows[0], 'en-GB')).toBe('Waiting')
    expect(stateWords(rows[1], 'en-GB')).toBe('Sent back')
    expect(stateWords(rows[2], 'en-GB')).toMatch(/^Scheduled · 1 Jan, \d\d:\d\d$/)
    expect(rows.map(stateColor)).toEqual(['default', 'danger', 'positive'])
    expect(rows.map(mayOpen)).toEqual([true, true, false])
  })
  test('the filters, each with its count', () => {
    expect(filterPills(rows, 'all').map((f) => [f.label, f.on])).toEqual([
      ['All (3)', true],
      ['Waiting (1)', false],
      ['Sent back (1)', false],
      ['Approved (0)', false],
      ['Scheduled (1)', false],
    ])
    expect(inFilter(rows, 'sent-back').map((r: Row) => r.name)).toEqual(['Opening hours'])
    expect(inFilter(rows, 'all')).toHaveLength(3)
  })
  test('the command line says each on a line', () => {
    expect(inProgressLine(rows[0] as Row)).toContain('Legal · 0 of 2')
    expect(inProgressLine(rows[1] as Row)).toMatch(/Opening hours\s+Sam Lee\s+Editors\s+Sent back/)
    expect(inProgressLine(rows[2] as Row)).toContain('Scheduled · 2027-01-01 09:00')
  })
})

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workflow-workspaces-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/notice.type.ts': type('notice', 'Notice'),
    'components/content-types/notice.tsx': 'export default () => <main />\n',
    'components/content-types/policy.type.ts': type('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/workflows/legal.ts': workflow('legal', 'Legal', 'notice'),
    'components/workflows/editorial.ts': workflow('editorial', 'Editorial', 'policy'),
  })
  const admin = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  for (const [alias, sections] of [
    ['legal', [...writer.sections, 'approvals']],
    ['setup', [...writer.sections, 'settings']],
  ] as Array<[string, string[]]>)
    expect(
      await groups.save({ ...writer, key: crypto.randomUUID(), alias, name: alias, sections }),
    ).toBe('saved')
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    legal: await signInAsGroup(admin, 'legal'),
    setup: await signInAsGroup(admin, 'setup'),
  }
  open.push(people.editor, people.legal, people.setup)
  const types = new ContentTypeRepository(db)
  const call = (
    who: Harness,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const newPage = async (typeAlias: string, name: string) => ({
    documentType: { id: (await types.byAlias(typeAlias))?.key },
    template: null,
    parent: null,
    values: [{ alias: 'body', culture: null, segment: null, value: `${name} text` }],
    variants: [{ culture: null, segment: null, name }],
  })
  const workspace = async (name: string, pages: Array<[string, string]>) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    const inIt = { 'crombolo-workspace': key }
    const keys: string[] = []
    for (const [typeAlias, page] of pages) {
      const done = await ok(
        await call(people.editor, 'POST', `${V1}/document`, await newPage(typeAlias, page), inIt),
        201,
      )
      const pageKey = done.headers.get('umb-generated-resource') as string
      await ok(
        await call(
          people.editor,
          'PUT',
          `${V1}/document/${pageKey}/publish`,
          { publishSchedules: [{ culture: null }] },
          inIt,
        ),
      )
      keys.push(pageKey)
    }
    return { key, pages: keys }
  }
  const send = async (key: string, body: Record<string, unknown> = {}) => {
    const findings = (
      await people.editor.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/merge`)
    ).findings.map((f) => f.id)
    return ok(
      await call(people.editor, 'POST', `${WORKSPACES}/${key}/send`, { accept: findings, ...body }),
      201,
    )
  }
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const decide = (by: Harness, ref: string, verb: string, body: unknown = {}) =>
    remote(by, 'POST', `approvals/workspaces/${encodeURIComponent(ref)}/${verb}`, body)
  const inProgress = async (who: Harness, alias: string) =>
    (await who.json<{ items: Row[] }>(`${APPROVALS}/workflows/${alias}/workspaces`)).items
  return { admin, people, call, ok, workspace, send, decide, remote, inProgress }
}

describe(`a workflow's workspaces (${dialectUnderTest}, story 693)`, () => {
  test('waiting on each with its stage there, sent back by one, scheduled; counted, opened, and over the remote', async () => {
    const s = await site()
    const both = await s.workspace('Spring campaign', [
      ['notice', 'Spring notice'],
      ['policy', 'Spring policy'],
    ])
    const gifts = await s.workspace('Gift cards', [['notice', 'Gifts']])
    const later = await s.workspace('New year menu', [['policy', 'Menu']])
    await s.send(both.key)
    await s.send(gifts.key)
    const at = new Date(Date.now() + 24 * 3600_000)
    await s.send(later.key, { at: at.toISOString() })
    await s.ok(
      await s.decide(s.people.legal, 'Gift cards', 'send-back', {
        workflow: 'legal',
        note: 'Not yet',
      }),
    )
    await s.ok(await s.decide(s.people.legal, 'New year menu', 'approve'))

    const legal = await s.inProgress(s.admin, 'legal')
    expect(legal.map((r) => [r.name, r.state, r.stages.map((st) => st.name)])).toEqual([
      ['Spring campaign', 'waiting', ['Legal review']],
      ['Gift cards', 'sent-back', ['Legal review']],
    ])
    expect(legal[0]?.stages[0]).toMatchObject({ approvals: 0, needed: 1 })
    expect(legal[0]?.sentBy).toBeTruthy()
    expect(legal[0]?.sentBy).not.toBe(legal[0]?.key)
    const editorial = await s.inProgress(s.admin, 'editorial')
    expect(editorial.map((r) => [r.name, r.state, r.stages.map((st) => st.name)])).toEqual([
      ['Spring campaign', 'waiting', ['Editorial review']],
      ['New year menu', 'scheduled', []],
    ])
    expect(editorial[1]?.publishAt).toBe(at.toISOString())

    // The card counts them for an administrator; nobody else sees the column or the tab.
    const list = await s.admin.json<{ items: Array<{ alias: string; inProgress?: number }> }>(
      `${APPROVALS}/workflows`,
    )
    expect(list.items.map((w) => [w.alias, w.inProgress]).sort()).toEqual([
      ['editorial', 2],
      ['legal', 2],
    ])
    const theirs = await s.people.setup.json<{ items: Array<{ inProgress?: number }> }>(
      `${APPROVALS}/workflows`,
    )
    expect(theirs.items.length).toBe(2)
    expect(theirs.items.every((w) => w.inProgress === undefined)).toBe(true)
    expect(
      (await s.call(s.people.setup, 'GET', `${APPROVALS}/workflows/legal/workspaces`)).status,
    ).toBe(403)

    // Opened read only, as an approver looks round: listed to switch to, read, never written.
    const listed = await s.admin.json<{
      items: Array<{ key: string; reviewing?: boolean }>
    }>(WORKSPACES)
    const reviewing = new Set(listed.items.filter((w) => w.reviewing).map((w) => w.key))
    expect(reviewing.has(both.key)).toBe(true)
    expect(reviewing.has(gifts.key)).toBe(true)
    const inIt = { 'crombolo-workspace': both.key }
    const page = both.pages[0] as string
    await s.ok(await s.call(s.admin, 'GET', `${V1}/document/${page}`, undefined, inIt))
    const write = await s.call(s.admin, 'DELETE', `${V1}/document/${page}`, undefined, inIt)
    expect(write.status).toBeGreaterThanOrEqual(400)

    // The remote protocol's workflow route carries them for an administrator's credential.
    const discovery = (await (
      await s.admin.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('workflow-workspaces')
    const byName = (await (await s.remote(s.admin, 'GET', 'workflows/Editorial')).json()) as {
      workflow: { alias: string }
      inProgress: Row[]
    }
    expect(byName.workflow.alias).toBe('editorial')
    expect(byName.inProgress.map((r) => r.name)).toEqual(['Spring campaign', 'New year menu'])
    const notAdmin = (await (await s.remote(s.people.setup, 'GET', 'workflows/legal')).json()) as {
      inProgress?: Row[]
    }
    expect(notAdmin.inProgress).toBeUndefined()
    expect((await s.remote(s.people.editor, 'GET', 'workflows/legal')).status).toBe(403)
    expect((await s.remote(s.admin, 'GET', 'workflows/nothing')).status).toBe(404)
  }, 60_000)
})
