/**
 * Story 595: what waits on a person, as the Inbox, the count on its tab and `crombolo inbox`
 * read it: workspaces at a stage they may decide and form entries they may review, newest
 * first, nothing of either to anyone else; and every change told to each node's back offices.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { BUILT_IN_FORM_TYPES, FormPermissions, type SchemaForm } from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  type FormEntry,
  FormEntryRepository,
  instructionEffects,
  latestCheckpoint,
  UserGroupRepository,
} from '@crombolo/data'
import { REMOTE_API_PATH, REMOTE_DISCOVERY_PATH } from '@crombolo/server'
import {
  atMostEvery,
  INBOX_SECTION,
  sectionCount,
} from '../packages/backoffice-host/plugin/inbox-count.js'
import { saysOf, writtenEntryForm } from '../packages/server/src/entry-forms.ts'
import { dialectUnderTest } from './support/db.ts'
import { withFormsBefore } from './support/forms-before.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

withFormsBefore()

const INBOX = `${BACKOFFICE}/crombolo/api/inbox`
const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const POLICY = `import { pageType } from '@crombolo/crombolo/schema'

export const policy = pageType({ name: 'Policy', allowAtRoot: true })
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const policySignOff = workflow({
  name: 'Policy sign-off',
  appliesTo: { branches: [], contentTypes: [policy] },
  publishersMaySkip: false,
  selfApproval: 'refused',
  comments: 'optional',
  unpublish: true,
  onChange: 'restart',
  stages: [{ alias: 'legal', name: 'Legal', approvers: ['legal'], next: [], sendBack: 'editor' }],
})
`

const formFile = (name: string, key: string, reviewed: boolean) =>
  `import { form } from '@crombolo/crombolo/schema'

export const ${name} = form({
  key: '${key}',
  name: '${name}',
  ${reviewed ? 'requiresApproval: true,' : ''}
  pages: [{ groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email' }] }] }],
})
`
const VISITS = '9c4a7d1e-0595-4b2a-9f31-6d8e2c5a7b40'
const NEWS = '9c4a7d1e-1595-4b2a-9f31-6d8e2c5a7b40'

interface Item {
  kind: 'workspace' | 'entry'
  key: string
  workspace?: { key: string; name: string }
  form?: { key: string; name: string }
  workflows?: Array<{ stages: string[] }>
  sentBy?: { key: string; name: string }
}
interface Page {
  total: number
  items: Item[]
}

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
  const root = mkdtempSync(join(process.cwd(), 'output', 'inbox-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/workflows/policySignOff.ts': WORKFLOW,
    'components/forms/visits.form.ts': formFile('visits', VISITS, true),
    'components/forms/news.form.ts': formFile('news', NEWS, false),
  })
  const admin = await signedInServer({
    // Story 669: its pages are made in Main, as a site an upgrade finds has them.
    server: { asBefore669: true },
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      remote: {
        enabled: true,
        environment: 'live',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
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
  const group = async (alias: string, sections: string[], verbs: string[]) => {
    const saved = await groups.save({
      ...writer,
      key: crypto.randomUUID(),
      alias,
      name: alias,
      sections: [
        ...writer.sections.filter(
          (each) => alias !== 'entries-only' || !/approv|workflow/i.test(each),
        ),
        ...sections,
      ],
      permissions: [...writer.permissions, ...verbs],
    })
    expect(saved).toBe('saved')
    const signed = await signInAsGroup(admin, alias, `${alias}@example.com`)
    open.push(signed)
    return signed
  }
  const people = {
    writer: await signInAsGroup(admin, 'writer', 'writer@example.com'),
    legal: await group('legal', ['workflow'], []),
    forms: await group('reviewers', [], [FormPermissions.EntriesRead]),
    entriesOnly: await group('entries-only', [], [FormPermissions.EntriesRead]),
  }
  open.push(people.writer)
  const typeKey = (await new ContentTypeRepository(db).byAlias('policy'))?.key as string
  const send = async (name: string) => {
    const created = await people.writer.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    // Story 692: sent in a workspace of its own, named as the page is.
    const made = await people.writer.post(WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const space = ((await made.json()) as { key: string }).key
    const published = await people.writer.call(`${V1}/document/${key}/publish`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': space },
      body: JSON.stringify({ publishSchedules: [{ culture: null }] }),
    })
    expect(published.status, await published.clone().text()).toBe(200)
    const sent = await people.writer.post(`${WORKSPACES}/${space}/send`, {
      accept: (
        await people.writer.json<{ findings: Array<{ id: string }> }>(
          `${WORKSPACES}/${space}/merge`,
        )
      ).findings.map((f) => f.id),
    })
    expect(sent.status, await sent.clone().text()).toBe(201)
    return ((await sent.json()) as { key: string }).key
  }
  const entries = new FormEntryRepository(db)
  const enter = (formKey: string) =>
    entries.create({
      formKey,
      formAlias: formKey === VISITS ? 'visits' : 'news',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'email', values: ['jo@example.com'] }],
    })
  return { admin, people, send, entries, enter, db }
}

const told = async (db: Db) =>
  (await db.q.selectFrom('cache_instruction').select('id').where('kind', '=', 'inbox').execute())
    .length

describe(`what waits on a person (${dialectUnderTest}, story 595)`, () => {
  test('each sees only what waits on them, newest first, and no answer an entry holds', async () => {
    const s = await site()
    const request = await s.send('Privacy')
    await Bun.sleep(5)
    const entry = await s.enter(VISITS)
    await s.enter(NEWS)

    const legal = await s.people.legal.json<Page>(INBOX)
    expect(legal).toMatchObject({
      total: 1,
      items: [
        {
          kind: 'workspace',
          key: request,
          workspace: { name: 'Privacy' },
          workflows: [{ stages: ['Legal'] }],
        },
      ],
    })
    expect(legal.items[0]?.sentBy?.name).not.toBe(legal.items[0]?.sentBy?.key)

    const forms = await s.people.forms.json<Page>(INBOX)
    expect(forms.items).toEqual([
      expect.objectContaining({
        kind: 'entry',
        key: entry.id,
        form: { key: VISITS, name: 'visits' },
      }),
    ])
    expect(JSON.stringify(forms)).not.toContain('jo@example.com')
    expect(await s.people.writer.json<Page>(INBOX)).toEqual({ total: 0, items: [] })

    const decided = await s.people.legal.post(`${APPROVALS}/workspace/${request}/approve`, {})
    expect(decided.status, await decided.clone().text()).toBe(200)
    expect((await s.people.legal.json<Page>(INBOX)).total).toBe(0)
    await s.entries.setState(entry.id, 'approved')
    expect((await s.people.forms.json<Page>(INBOX)).total).toBe(0)
  }, 30_000)

  test('counted alone, read a page at a time, and refused out of range or signed out', async () => {
    const s = await site()
    const made: string[] = []
    for (let i = 0; i < 3; i++) {
      made.unshift((await s.enter(VISITS)).id)
      await Bun.sleep(5)
    }
    expect(await s.admin.json<Page>(`${INBOX}?take=0`)).toEqual({ total: 3, items: [] })
    const second = await s.admin.json<Page>(`${INBOX}?skip=1&take=1`)
    expect([second.total, second.items.map((i) => i.key)]).toEqual([3, [made[1] as string]])
    const signedIn = (path: string) =>
      s.admin.server.fetch(
        new Request(`${ORIGIN}${path}`, { headers: { cookie: s.admin.cookie() } }),
      )
    for (const query of ['skip=-1', 'take=101', 'take=many'])
      expect((await signedIn(`${INBOX}?${query}`)).status, query).toBe(400)
    const out = await s.admin.server.fetch(new Request(`${ORIGIN}${INBOX}`))
    expect(out.status).toBe(401)
  }, 30_000)

  test('over the remote protocol, as the person signed in', async () => {
    const s = await site()
    await s.send('Privacy')
    const discovery = (await (
      await s.admin.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('inbox')
    const remote = (by: Harness, query = '') =>
      s.admin.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/inbox${query}`, {
          headers: { cookie: by.cookie() },
        }),
      )
    expect(((await (await remote(s.people.legal)).json()) as Page).total).toBe(1)
    expect(((await (await remote(s.people.writer)).json()) as Page).total).toBe(0)
    expect((await remote(s.people.legal, '?take=1000')).status).toBe(400)
    expect(discovery.capabilities).toContain('inbox-filters')
    const narrowed = (await (
      await remote(s.people.legal, '?show=everything&kind=approval')
    ).json()) as Listed
    expect([narrowed.total, narrowed.counts.approval]).toEqual([1, 1])
    expect((await remote(s.people.legal, '?show=mine')).status).toBe(400)
  }, 30_000)

  test('every change is told to each node, and empties no cache', async () => {
    const s = await site()
    const checkpoint = await latestCheckpoint(s.db)
    const steps = async (work: () => Promise<unknown>) => {
      const before = await told(s.db)
      await work()
      return (await told(s.db)) - before
    }
    const entry = await s.enter(VISITS)
    expect(await steps(() => s.enter(VISITS))).toBe(1)
    expect(await steps(() => s.entries.setState(entry.id, 'approved'))).toBe(1)
    expect(await steps(() => s.entries.setSpam(entry.id, true))).toBe(1)
    expect(await steps(() => s.entries.remove(entry.id))).toBe(1)
    expect(await latestCheckpoint(s.db)).toBe(checkpoint)
    expect(instructionEffects('inbox', {})).toEqual({ pages: false, media: 'keep' })

    let request = ''
    expect(
      await steps(async () => {
        request = await s.send('Privacy')
      }),
    ).toBeGreaterThan(0)
    expect(
      await steps(() => s.people.legal.post(`${APPROVALS}/workspace/${request}/send-back`, {})),
    ).toBeGreaterThan(0)
  }, 30_000)
})

interface Listed {
  total: number
  counts: Record<string, number>
  languages: string[]
  items: Array<{ kind: string; key: string; state: string; says?: string; reviewed?: boolean }>
}

describe(`the Inbox narrowed (${dialectUnderTest}, story 632)`, () => {
  test('each pill counts what it lists, for you, everything and done', async () => {
    const s = await site()
    const request = await s.send('Privacy')
    const first = await s.enter(VISITS)
    const second = await s.enter(VISITS)
    const news = await s.enter(NEWS)
    await s.entries.setState(second.id, 'rejected')
    await s.send('Terms')

    const list = (query: string, by = s.admin) => by.json<Listed>(`${INBOX}?${query}`)
    for (const show of ['you', 'everything', 'done']) {
      const all = await list(`show=${show}`)
      expect(all.total, show).toBe(Object.values(all.counts).reduce((a, b) => a + b, 0))
      for (const [kind, count] of Object.entries(all.counts)) {
        const one = await list(`show=${show}&kind=${kind}`)
        expect([one.total, one.items.length], `${show} ${kind}`).toEqual([count, count])
        // A workspace's request is listed among the approvals (story 666).
        expect(
          one.items.every(
            (item) => item.kind === kind || (kind === 'approval' && item.kind === 'workspace'),
          ),
        ).toBe(true)
      }
    }
    expect((await list('show=you&kind=entry')).items.map((i) => i.key)).toEqual([first.id])
    expect((await list('show=done&kind=entry')).items).toEqual([
      expect.objectContaining({ key: second.id, state: 'rejected', says: 'jo@example.com' }),
    ])
    const everything = await list('show=everything&kind=entry')
    expect(everything.items.find((i) => i.key === news.id)).toMatchObject({
      state: 'submitted',
      reviewed: false,
    })

    // Narrowed, the list is shorter and the pill still says what it holds.
    const narrowed = await list(`show=everything&kind=entry&form=${NEWS}`)
    expect([narrowed.total, narrowed.counts.entry]).toEqual([1, 3])
    expect((await list('show=everything&kind=entry&search=nobody')).total).toBe(0)
    expect((await list(`show=everything&form=${VISITS}`)).total).toBe(2)

    // Only the kinds each may read.
    expect(Object.keys((await list('show=everything', s.people.forms)).counts)).toContain('entry')
    expect((await list('show=everything', s.people.entriesOnly)).counts.approval).toBeUndefined()
    expect((await list('show=everything', s.people.legal)).counts.entry).toBeUndefined()
    expect((await list('show=everything&kind=entry', s.people.legal)).total).toBe(0)

    expect(
      (await s.people.legal.post(`${APPROVALS}/workspace/${request}/approve`, {})).status,
    ).toBe(200)
    expect((await list('show=done&kind=approval')).items).toEqual([
      expect.objectContaining({ key: request, state: 'merged' }),
    ])
    expect((await list('show=you&kind=approval', s.people.legal)).total).toBe(1)
  }, 60_000)

  test('pages run through every kind, newest first, with nothing twice or left out', async () => {
    const s = await site()
    for (let i = 0; i < 4; i++) {
      await s.enter(i % 2 ? VISITS : NEWS)
      await Bun.sleep(5)
      if (i < 3) await s.send(`Page ${i}`)
      await Bun.sleep(5)
    }
    const seen: string[] = []
    for (let skip = 0; skip < 7; skip += 2)
      seen.push(
        ...(await s.admin.json<Listed>(`${INBOX}?show=everything&skip=${skip}&take=2`)).items.map(
          (i) => i.key,
        ),
      )
    const whole = await s.admin.json<Listed>(`${INBOX}?show=everything&take=100`)
    expect(seen).toEqual(whole.items.map((i) => i.key))
    expect(new Set(seen).size).toBe(7)
  }, 60_000)

  test('a choice it does not have is refused', async () => {
    const s = await site()
    for (const query of ['show=mine', 'kind=page', 'kind=entry&state=lost', 'show=you&take=101'])
      expect(
        (
          await s.admin.server.fetch(
            new Request(`${ORIGIN}${INBOX}?${query}`, { headers: { cookie: s.admin.cookie() } }),
          )
        ).status,
        query,
      ).toBe(400)
  }, 30_000)

  test('a form’s sensitive answers are not in the list', async () => {
    const form = {
      pages: [
        {
          groups: [
            {
              fields: [
                { alias: 'name', type: 'shortAnswer', caption: 'Name' },
                { alias: 'health', type: 'shortAnswer', caption: 'Health', sensitive: true },
              ],
            },
          ],
        },
      ],
    } as unknown as SchemaForm
    const entry = {
      values: [
        { fieldAlias: 'name', values: ['Jo'] },
        { fieldAlias: 'health', values: ['secret'] },
      ],
    } as unknown as FormEntry
    const known = writtenEntryForm(
      { ...form, alias: 'clinic', name: 'Clinic' },
      BUILT_IN_FORM_TYPES,
    )
    expect(saysOf(entry, known)).toBe('Jo')
    const { fields: _gone, ...deleted } = known
    expect(saysOf(entry, deleted)).toBe('')
  })
})

describe('the count on the tab', () => {
  test('is the Inbox’s alone, each side its own', () => {
    const counts = { here: 4, live: 2 }
    expect(sectionCount(INBOX_SECTION, 'here', counts)).toBe(4)
    expect(sectionCount(INBOX_SECTION, 'live', counts)).toBe(2)
    expect(sectionCount(INBOX_SECTION, 'live', { here: 4 })).toBeUndefined()
    expect(sectionCount('Umb.Section.Content', 'here', counts)).toBeUndefined()
  })

  test('a burst of changes is read at once, then once more, the last never missed', async () => {
    let read = 0
    const tell = atMostEvery(() => {
      read += 1
    }, 20)
    for (let i = 0; i < 5; i++) tell()
    expect(read).toBe(1)
    await Bun.sleep(80)
    expect(read).toBe(2)
    tell()
    expect(read).toBe(3)
  })
})
