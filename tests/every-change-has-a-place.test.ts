/** Story 906: every change is taken by Main or by a workspace, whatever the site asks of Main. */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { WORKSPACE_OPERATIONS, WORKSPACE_REFUSALS } from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { SYSTEM_CONTENT_TYPE_KEYS, typeTemplateKey } from '@crombolo/core'
import {
  AuditLog,
  ChangeRepository,
  type ContentTypeKind,
  ContentTypeRepository,
  WORKSPACE_MERGED_KIND,
} from '@crombolo/data'
import { writeZip } from '../packages/server/src/zip.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { undo as undoOf } from './support/undone.ts'

setDefaultTimeout(60_000)
const PLUGIN = `${BACKOFFICE}/crombolo/api`
const WORKSPACES = `${PLUGIN}/workspaces`

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0) {
    const site = open.pop() as Harness
    try {
      await eachFinishedIsAnnounced(site)
    } finally {
      await site.db.close().catch(() => {})
    }
  }
})

/**
 * Story 1025: whatever a test here did in Main, each change it finished was announced once, and so
 * was each restore, by the event of the publish it is (stories 1151, 1119). Each can be opened.
 */
async function eachFinishedIsAnnounced(site: Harness) {
  const { db } = site.server
  const events = await db.q
    .selectFrom('content_event')
    .select(['kind', 'facts'])
    .where('kind', 'in', ['change-published', WORKSPACE_MERGED_KIND])
    .execute()
  const told = events.flatMap(({ kind, facts }) => {
    const { change } = (
      JSON.parse(String(facts)) as { webhook: { change: { key: string; name: string | null } } }
    ).webhook
    const counts = kind === 'change-published' || /^Restore /.test(change.name ?? '')
    return counts ? [change.key] : []
  })
  const { items } = await new ChangeRepository(db).list(0, 500)
  const finished = items.filter(
    ({ kind, name, closedAt }) =>
      (kind === 'edit' && closedAt !== null) || (kind === 'merge' && /^Restore /.test(name ?? '')),
  )
  expect(items.filter((c) => c.kind === 'outside')).toEqual([])
  expect(told.sort()).toEqual(finished.map((c) => c.key).sort())
  for (const { id } of finished) {
    const opened = await site.call(`${BACKOFFICE}/crombolo/api/changes/${id}`)
    expect(opened.status).toBe(200)
  }
}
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

/** The same, and story 1020: with a change reported served, whatever else the site asks. */
const PLACES: Array<{ name: string; rule?: Rule; served: boolean }> = [
  { name: 'the setting', rule: 'setting', served: false },
  { name: 'the workflow', rule: 'workflow', served: false },
  { name: 'a change reported served', served: true },
  { name: 'the setting and a change reported served', rule: 'setting', served: true },
  { name: 'the workflow and a change reported served', rule: 'workflow', served: true },
]

const ARTICLE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`
const ROUTE = `import { ok, route } from '@crombolo/common'

export const stock = route('/api/stock', { GET: () => ok({ left: 1 }) })
`
const ACTION = `import { ok } from '@crombolo/common'

export async function add(_form: FormData) {
  return ok({ says: 'Added.' })
}
`

interface Refused {
  title: string
  detail?: string
  message?: string
  operationStatus?: string
  covered?: { mainOnly?: boolean; mayOverride?: boolean }
}

async function site(rule?: Rule, options: { withReason?: boolean; served?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'every-change-'))
  made.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'css/site.css': 'body { color: black; }\n',
    'components/content-types/article.type.ts': ARTICLE,
    'components/content-types/article.tsx': 'export default () => <main />\n',
    'components/routes/shop/stock.ts': ROUTE,
    'components/actions/shop/cart.ts': ACTION,
    ...(rule === 'workflow' ? { 'components/workflows/review.ts': REVIEW } : {}),
  })
  const admin = await signedInServer({
    asksMain: true,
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
      publishWithoutApproval: options.withReason !== false,
    },
  })
  open.push(admin)
  const call = (
    method: string,
    path: string,
    body?: unknown,
    workspace?: string,
    more: Record<string, string> = {},
    who: Harness = admin,
  ) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        ...more,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (answer: Response, status = 200) => {
    expect(answer.status, await answer.clone().text()).toBe(status)
    return answer
  }
  /** What a write made, by its key. */
  const madeBy = async (answer: Response) =>
    (await ok(answer, 201)).headers.get('umb-generated-resource') as string
  const refused = async (answer: Response, status = 409) =>
    (await (await ok(answer, status)).json()) as Refused
  const opened = async (name: string) =>
    ((await (await call('POST', WORKSPACES, { name })).json()) as { key: string }).key
  /** Publishes a workspace, past the workflow where one covers it, and answers the change made. */
  const publish = async (workspace: string) => {
    const at = `${WORKSPACES}/${workspace}`
    const done = (await (
      await ok(
        rule === 'workflow'
          ? await call('POST', `${at}/without-approval`, { reason: 'setup' })
          : await call('POST', `${at}/publish`, {}),
      )
    ).json()) as { changeId?: string; request?: { changeKey?: string } }
    return (done.changeId ?? done.request?.changeKey) as string
  }
  /** Undone, and what that makes published. */
  const undo = async (change: string) => {
    const { change: made } = await undoOf(admin, change)
    if (made) await publishedAsMade(admin, made.key, 'setup')
  }
  const discard = async (workspace: string) =>
    ok(await call('DELETE', `${WORKSPACES}/${workspace}`), 204)
  const typeNamed = (alias: string, kind: ContentTypeKind = 'document') =>
    new ContentTypeRepository(admin.server.db, { kind }).byAlias(alias)
  const audited = async (key: string) =>
    (
      await new AuditLog(admin.server.db).query({ entityKey: key }, { skip: 0, take: 100 })
    ).items.map((entry) => entry.action)
  const uploaded = async (text: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([text], 'type.udt'))
    await ok(await admin.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
    return id
  }
  if (options.served) {
    const setup = await opened('Before')
    await madeBy(await call('POST', `${V1}/element`, menu('Before'), setup))
    const reported = await admin.server.fetch(
      new Request(`${ORIGIN}${PLUGIN}/changes/served`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${await admin.bearer()}`,
        },
        body: JSON.stringify({ key: await publish(setup) }),
      }),
    )
    await ok(reported)
  }
  return {
    admin,
    root,
    call,
    ok,
    madeBy,
    refused,
    opened,
    publish,
    undo,
    discard,
    typeNamed,
    audited,
    uploaded,
  }
}
type Site = Awaited<ReturnType<typeof site>>

const REASON = { 'crombolo-without-approval': 'true', 'crombolo-without-approval-reason': 'setup' }

const menu = (name: string, parent: string | null = null) => ({
  documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu },
  parent: parent ? { id: parent } : null,
  values: [],
  variants: [{ culture: null, segment: null, name }],
})
const typeModel = (alias: string, name: string) => ({
  alias,
  name,
  icon: 'icon-document',
  description: null,
  allowedAsRoot: true,
  variesByCulture: false,
  variesBySegment: false,
  isElement: false,
  allowedInLibrary: false,
  collection: null,
  cleanup: {
    preventCleanup: false,
    keepAllVersionsNewerThanDays: null,
    keepLatestVersionPerDayForDays: null,
  },
  containers: [],
  properties: [],
  compositions: [],
  allowedDocumentTypes: [],
  allowedMediaTypes: [],
  allowedTemplates: [],
  defaultTemplate: null,
  parent: null,
})

const FAMILIES =
  /DocumentType|MediaType|MemberType|DataType|PartialView|Stylesheet|Script|Template|Dictionary|Language|Blueprint|Element|Media|^(Post|Put|Patch|Delete)(RecycleBin)?Document/
const READS = /AvailableCompositions|QueryExecute|Filter$|Validate/

const IMPORT = `${PLUGIN}/schema-transfer/import`
const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (US)', default: true })

export const daDK = language({ iso: 'da-DK', name: 'Danish', fallback: enUS })
`
const GROUP = `import { userGroup } from '@crombolo/crombolo/schema'

export const authors = userGroup({ name: 'Authors', icon: 'icon-users', sections: ['site'], permissions: ['Umb.Document.Read'], languages: 'all' })
`
const MEMBER_TYPE = `import { memberType } from '@crombolo/crombolo/schema'

export const patient = memberType({ name: 'Patient' })
`

const NOT_IN_A_WORKSPACE = 'Not in a workspace'
const BUILD_IN_A_WORKSPACE = 'Build this in a workspace'

/** Whether a workspace refuses all a member type is asked; Main takes each (story 540). */
const MEMBER_TYPES = /MemberType/

for (const { name, rule, served } of PLACES)
  describe(`every change has a place (${dialectUnderTest}, stories 906, 1020), with ${name}`, () => {
    test('no operation is refused by Main and by a workspace alike', async () => {
      const s = await site(rule, { served })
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
        const member = MEMBER_TYPES.test(id)
        if (WORKSPACE_OPERATIONS.has(id) && !member) continue
        const at = path
          .replace('/umbraco/management/api/v1', V1)
          .replace(/\{id\}/g, crypto.randomUUID())
          .replace(/\{[^}]+\}/g, encodeURIComponent('/none'))
        const refusedBy = async (workspace?: string, more = {}) => {
          // One let through may fail on what it was sent.
          const answer = await s
            .call(method.toUpperCase(), at, { name: 'x' }, workspace, more)
            .catch(() => undefined)
          if (answer?.status !== 409) return false
          const said = (await answer.json()) as Refused
          return (
            said.operationStatus === 'Covered' ||
            said.title === NOT_IN_A_WORKSPACE ||
            said.title === BUILD_IN_A_WORKSPACE
          )
        }
        // The one exception, said in docs/workspaces.md: under a workflow a member type is
        // changed in Main by an administrator who gives a reason.
        const more = member && rule === 'workflow' ? REASON : {}
        if ((await refusedBy(undefined, more)) && (member || (await refusedBy(space))))
          nowhere.push(id)
      }
      expect(nowhere).toEqual([])
    })

    test('Main takes the folders of types and code, and a type moved in its tree', async () => {
      const s = await site(rule, { served })
      for (const kind of ['document-type', 'media-type', 'member-type', 'data-type']) {
        const at = `${V1}/${kind}/folder`
        const one = await s.madeBy(await s.call('POST', at, { name: 'One', parent: null }))
        const two = await s.madeBy(await s.call('POST', at, { name: 'Two', parent: null }))
        await s.ok(await s.call('PUT', `${at}/${one}`, { name: 'First' }))
        await s.ok(await s.call('PUT', `${at}/${one}/move`, { target: { id: two } }))
        expect((await s.call('DELETE', `${at}/${two}`)).status, kind).toBe(400)
        await s.ok(await s.call('DELETE', `${at}/${one}`))
        expect((await s.audited(one)).length, kind).toBeGreaterThanOrEqual(3)
      }
      const article = (await s.typeNamed('article'))?.key as string
      const news = await s.madeBy(
        await s.call('POST', `${V1}/document-type/folder`, { name: 'News', parent: null }),
      )
      await s.ok(
        await s.call('PUT', `${V1}/document-type/${article}/move`, { target: { id: news } }),
      )
      expect(existsSync(join(s.root, 'components/content-types/News/article.type.ts'))).toBe(true)
      expect((await s.call('DELETE', `${V1}/document-type/folder/${news}`)).status).toBe(400)
      for (const kind of ['partial-view', 'script', 'stylesheet']) {
        const at = `${V1}/${kind}/folder`
        const path = await s.madeBy(await s.call('POST', at, { name: 'parts', parent: null }))
        await s.ok(await s.call('DELETE', `${at}/${path}`))
      }
    })

    test('Main moves a type of any kind, and a data type, in its tree', async () => {
      const s = await site(rule, { served })
      const setup = await s.opened('Setup')
      const photo = await s.madeBy(
        await s.call('POST', `${V1}/media-type`, typeModel('photo', 'Photo'), setup),
      )
      await s.publish(setup)
      const more = rule === 'workflow' ? REASON : {}
      const patient = await s.madeBy(
        await s.call('POST', `${V1}/member-type`, typeModel('patient', 'Patient'), undefined, more),
      )
      const moved = {
        'document-type': (await s.typeNamed('article'))?.key as string,
        'media-type': photo,
        'member-type': patient,
        'data-type': '0cc0eba1-9960-42c9-bf9b-60e150b429ae',
      }
      for (const [kind, key] of Object.entries(moved)) {
        const at = `${V1}/${kind}`
        const box = await s.madeBy(
          await s.call('POST', `${at}/folder`, { name: 'Box', parent: null }),
        )
        await s.ok(await s.call('PUT', `${at}/${key}/move`, { target: { id: box } }))
        const inside = (await (
          await s.call('GET', `${V1}/tree/${kind}/children?parentId=${box}&skip=0&take=10`)
        ).json()) as { items: Array<{ id: string }> }
        expect(
          inside.items.map((i) => i.id),
          kind,
        ).toEqual([key])
        await s.ok(await s.call('PUT', `${at}/${key}/move`, { target: null }))
      }
    })

    test('a member type is changed in Main, by each act', async () => {
      const s = await site(rule, { served })
      const more = rule === 'workflow' ? REASON : {}
      const at = `${V1}/member-type`
      const main = (method: string, path: string, body?: unknown, headers = more) =>
        s.call(method, path, body, undefined, headers)
      const model = typeModel('patient', 'Patient')
      if (rule === 'workflow') {
        const said = await s.refused(await main('POST', at, model, {}))
        expect(said.covered).toMatchObject({ mainOnly: true, mayOverride: true })
        expect(said.detail).toBe(
          'Review covers "Patient". Give a reason to publish without approval.',
        )
      }
      const key = await s.madeBy(await main('POST', at, model))
      await s.ok(await main('PUT', `${at}/${key}`, { ...model, name: 'Person' }))
      const copy = await s.madeBy(await main('POST', `${at}/${key}/copy`, { target: null }))
      const xml = await (await s.call('GET', `${at}/${key}/export`)).text()
      const file = async (text: string) => ({ file: { id: await s.uploaded(text) } })
      await s.ok(await main('PUT', `${at}/${key}/import`, await file(xml)))
      await s.ok(await main('DELETE', `${at}/${copy}`))
      await s.ok(await main('DELETE', `${at}/${key}`))
      await s.madeBy(await main('POST', `${at}/import`, await file(xml)))
      if (rule === 'workflow') {
        const passed = (
          await new AuditLog(s.admin.server.db).query({}, { skip: 0, take: 100 })
        ).items.filter((entry) => entry.action === 'Without approval')
        expect(passed.length).toBe(7)
      }
      const space = await s.opened('Members')
      const other = typeModel('nurse', 'Nurse')
      const there = await s.refused(await s.call('POST', at, other, space))
      expect(there.detail).toContain('changed in Main')
    })
  })

for (const rule of RULES)
  describe(`every change has a place (${dialectUnderTest}, story 906), with the ${rule}`, () => {
    test('Main takes the Library’s folders, recorded, and one that takes an item with it by a change', async () => {
      const s = await site(rule)
      const folder = (name: string, parent: string | null = null) =>
        s.call('POST', `${V1}/element/folder`, { name, parent: parent ? { id: parent } : null })
      const box = await s.madeBy(await folder('Menus'))
      const inside = await s.madeBy(await folder('Footers', box))
      const old = await s.madeBy(await folder('Old'))
      await s.ok(await s.call('PUT', `${V1}/element/folder/${box}`, { name: 'Navigation' }))
      await s.ok(
        await s.call('PUT', `${V1}/element/folder/${inside}/move`, { target: { id: old } }),
      )
      const space = await s.opened('Menus')
      await s.madeBy(await s.call('POST', `${V1}/element`, menu('Main', inside), space))
      const bin = (key: string) => s.call('PUT', `${V1}/element/folder/${key}/move-to-recycle-bin`)
      await s.publish(space)
      // Story 1273: one with an item in it goes by a change of its own, which waits for a workflow.
      const gone = (await (await s.ok(await bin(old))).json()) as {
        waits?: boolean
        change?: { name: string }
      }
      expect([gone.change?.name, gone.waits === true]).toEqual(['Delete Old', rule === 'workflow'])
      await s.ok(await bin(box))
      expect(await s.audited(box)).toContain('Trash')
      expect((await s.audited(box)).length).toBe(3)
    })

    test('Main takes the folders of the Code section, and none whose name its files answer by', async () => {
      const s = await site(rule)
      for (const at of [
        'actions/folders',
        'routes/folders',
        'middleware/folders',
        'forms/tree-folders',
      ]) {
        const go = (method: string, body: object) => s.call(method, `${PLUGIN}/${at}`, body)
        await s.ok(await go('POST', { path: 'one' }))
        await s.ok(await go('PUT', { from: 'one', to: 'two' }))
        await s.ok(await go('DELETE', { path: 'two' }))
      }
      const types = (method: string, action: string, body: object) =>
        s.call(method, `${PLUGIN}/types/${action}`, body)
      await s.ok(await types('POST', 'tree-folders', { kind: 'pages', path: 'one' }))
      await s.ok(await types('POST', 'tree-move', { alias: 'article', folder: 'one' }))
      await s.ok(await types('PUT', 'tree-folders', { kind: 'pages', from: 'one', to: 'two' }))
      expect(existsSync(join(s.root, 'components/content-types/two/article.tsx'))).toBe(true)
      const rename = (kind: string) =>
        s.call('PUT', `${PLUGIN}/${kind}/folders`, { from: 'shop', to: 'store' })
      await s.ok(await rename('routes'))
      expect(existsSync(join(s.root, 'components/routes/store/stock.ts'))).toBe(true)
      // An action answers at its folder's name, so that rename is no mere tidying.
      const held = await s.refused(await rename('actions'))
      expect(held.message).toBe('This folder has actions in it. Change them in a workspace.')
      expect(existsSync(join(s.root, 'components/actions/shop/cart.ts'))).toBe(true)
    })

    test('Main takes a dictionary file, words changed and the recycle bin, each finished once', async () => {
      const s = await site(rule)
      const word = (name: string) => ({
        name,
        translations: [{ isoCode: 'en-US', translation: name }],
      })
      await s.madeBy(await s.call('POST', `${V1}/dictionary`, word('Menu')))
      const id = await s.uploaded(
        '<DictionaryItem Key="00000001-0000-4000-8000-000000001025" Name="Foot"><Value LanguageId="1" LanguageCultureAlias="en-US"><![CDATA[Foot]]></Value></DictionaryItem>',
      )
      await s.madeBy(
        await s.call('POST', `${V1}/dictionary/import`, { temporaryFile: { id }, parent: null }),
      )
      const folder = async (name: string) =>
        s.madeBy(await s.call('POST', `${V1}/element/folder`, { name, parent: null }))
      const bin = (key: string) => s.call('PUT', `${V1}/element/folder/${key}/move-to-recycle-bin`)
      const [kept, gone] = [await folder('Kept'), await folder('Gone')]
      for (const key of [kept, gone]) await s.ok(await bin(key))
      await s.ok(
        await s.call('PUT', `${V1}/recycle-bin/element/folder/${kept}/restore`, { target: null }),
      )
      await s.ok(await s.call('DELETE', `${V1}/recycle-bin/element/folder/${gone}`))
      await s.ok(await s.call('DELETE', `${V1}/element/folder/${kept}`))
    })

    test('who may arrange things is as it was', async () => {
      const s = await site(rule)
      const writer = await signInAsGroup(s.admin, 'writer')
      const asWriter = (path: string) =>
        s.call('POST', path, { name: 'x', parent: null }, undefined, {}, writer)
      expect((await asWriter(`${V1}/document-type/folder`)).status).toBe(403)
      expect((await asWriter(`${V1}/partial-view/folder`)).status).toBe(403)
    })

    test('a Library item is copied in a workspace, published, undone and discarded', async () => {
      const s = await site(rule)
      const first = await s.opened('First')
      const item = await s.madeBy(await s.call('POST', `${V1}/element`, menu('Main'), first))
      await s.publish(first)
      const copyIn = async (workspace: string) =>
        s.madeBy(await s.call('POST', `${V1}/element/${item}/copy`, { target: null }, workspace))
      const there = async (key: string, workspace?: string) =>
        (await s.call('GET', `${V1}/element/${key}`, undefined, workspace)).status
      const space = await s.opened('Copied')
      const copy = await copyIn(space)
      expect([await there(copy, space), await there(copy)]).toEqual([200, 404])
      const change = await s.publish(space)
      expect(await there(copy)).toBe(200)
      const binned = async () =>
        JSON.stringify(
          await (await s.call('GET', `${V1}/recycle-bin/element/root?skip=0&take=100`)).json(),
        ).includes(copy)
      expect(await binned()).toBe(false)
      await s.undo(change)
      // What a publish made is put in the bin.
      expect(await binned()).toBe(true)
      const dropped = await s.opened('Dropped')
      const gone = await copyIn(dropped)
      await s.discard(dropped)
      expect(await there(gone)).toBe(404)
      expect(await there(item)).toBe(200)
    })

    test('a type is copied in a workspace, published, undone and discarded', async () => {
      const s = await site(rule)
      const setup = await s.opened('Setup')
      const textstring = '0cc0eba1-9960-42c9-bf9b-60e150b429ae'
      await s.madeBy(
        await s.call('POST', `${V1}/media-type`, { ...typeModel('photo', 'Photo') }, setup),
      )
      await s.publish(setup)
      const article = (await s.typeNamed('article'))?.key as string
      const photo = (await s.typeNamed('photo', 'media'))?.key as string
      const sources = {
        'document-type': article,
        'media-type': photo,
        'data-type': textstring,
      }
      const copies = async (workspace: string) => {
        const out: Record<string, string> = {}
        for (const [kind, key] of Object.entries(sources))
          out[kind] = await s.madeBy(
            await s.call('POST', `${V1}/${kind}/${key}/copy`, { target: null }, workspace),
          )
        return out
      }
      const there = async (keys: Record<string, string>, workspace?: string) =>
        Promise.all(
          Object.entries(keys).map(
            async ([kind, key]) =>
              (await s.call('GET', `${V1}/${kind}/${key}`, undefined, workspace)).status,
          ),
        )
      const space = await s.opened('Copied')
      const copied = await copies(space)
      expect(await there(copied, space)).toEqual([200, 200, 200])
      expect(await there(copied)).toEqual([404, 404, 404])
      const file = join(s.root, 'components/content-types/articleCopy.type.ts')
      expect(existsSync(file)).toBe(false)
      const change = await s.publish(space)
      expect(await there(copied)).toEqual([200, 200, 200])
      expect(readFileSync(file, 'utf8')).toContain('Article (copy)')
      const listed = async () => {
        const all = JSON.stringify(await (await s.call('GET', `${PLUGIN}/types`)).json())
        return Object.values(copied).map((key) => all.includes(key))
      }
      expect(await listed()).toEqual([true, true, true])
      await s.undo(change)
      // Main keeps a type it had, in no list.
      expect(await listed()).toEqual([false, false, false])
      expect(existsSync(file)).toBe(false)
      const dropped = await s.opened('Dropped')
      const gone = await copies(dropped)
      await s.discard(dropped)
      expect(await there(gone)).toEqual([404, 404, 404])
    })

    test('a type is imported in a workspace, new or over one there, published, undone and discarded', async () => {
      const s = await site(rule)
      const article = (await s.typeNamed('article'))?.key as string
      const xml = await (await s.call('GET', `${V1}/document-type/${article}/export`)).text()
      const file = async (text: string) => ({ file: { id: await s.uploaded(text) } })
      const importNew = async (alias: string, workspace: string) =>
        s.madeBy(
          await s.call(
            'POST',
            `${V1}/document-type/import`,
            await file(
              xml
                .replaceAll('>article<', `>${alias}<`)
                .replaceAll('Alias="article"', `Alias="${alias}"`)
                .replaceAll('Article', 'Brought'),
            ),
            workspace,
          ),
        )
      const name = async (key: string, workspace?: string) => {
        const answer = await s.call('GET', `${V1}/document-type/${key}`, undefined, workspace)
        return answer.status === 200
          ? ((await answer.json()) as { name: string }).name
          : answer.status
      }
      const space = await s.opened('Brought')
      const brought = await importNew('brought', space)
      await s.ok(
        await s.call(
          'PUT',
          `${V1}/document-type/${article}/import`,
          await file(xml.replaceAll('Article', 'Story')),
          space,
        ),
      )
      expect([await name(brought, space), await name(article, space)]).toEqual(['Brought', 'Story'])
      expect([await name(brought), await name(article)]).toEqual([404, 'Article'])
      const change = await s.publish(space)
      expect([await name(brought), await name(article)]).toEqual(['Brought', 'Story'])
      expect(
        readFileSync(join(s.root, 'components/content-types/article.type.ts'), 'utf8'),
      ).toContain('Story')
      const made = join(s.root, 'components/content-types/brought.type.ts')
      expect(existsSync(made)).toBe(true)
      await s.undo(change)
      expect(await name(article)).toBe('Article')
      expect(existsSync(made)).toBe(false)
      const dropped = await s.opened('Dropped')
      const gone = await importNew('other', dropped)
      await s.discard(dropped)
      expect(await name(gone)).toBe(404)
      const wrong = await s.opened('Wrong')
      const missing = await s.refused(
        await s.call(
          'POST',
          `${V1}/document-type/import`,
          await file(xml.replaceAll('0cc0eba1-9960-42c9-bf9b-60e150b429ae', crypto.randomUUID())),
          wrong,
        ),
        400,
      )
      expect(missing.detail).toContain('is not on this site')
    })

    test('a type made in a workspace is given its template there', async () => {
      const s = await site(rule)
      const space = await s.opened('Kinds')
      const key = await s.madeBy(
        await s.call('POST', `${V1}/document-type`, typeModel('poster', 'Poster'), space),
      )
      const template = await s.madeBy(
        await s.call(
          'POST',
          `${V1}/document-type/${key}/template`,
          { name: 'Poster', alias: 'poster', isDefault: true },
          space,
        ),
      )
      expect(template).toBe(typeTemplateKey(key))
      const file = join(s.root, 'components/content-types/poster.tsx')
      expect(existsSync(file)).toBe(false)
      const change = await s.publish(space)
      expect(existsSync(file)).toBe(true)
      await s.undo(change)
      expect(existsSync(file)).toBe(false)
    })

    test('a type is made another kind in a workspace, published, undone and discarded', async () => {
      const s = await site(rule)
      const article = (await s.typeNamed('article'))?.key as string
      const kind = `${PLUGIN}/types/${article}/kind`
      const isBlock = async (workspace?: string) =>
        (
          (await (
            await s.call('GET', `${V1}/document-type/${article}`, undefined, workspace)
          ).json()) as { isElement: boolean }
        ).isElement
      await s.refused(await s.call('POST', kind, { to: 'blocks' }))
      const space = await s.opened('Kinds')
      const page = await s.madeBy(
        await s.call(
          'POST',
          `${V1}/document`,
          {
            documentType: { id: article },
            parent: null,
            values: [],
            variants: [{ culture: null, segment: null, name: 'First' }],
          },
          space,
        ),
      )
      // As in Main, not while a page is made of it, and here that page is the workspace's.
      expect((await s.call('POST', kind, { to: 'blocks' }, space)).ok).toBe(false)
      await s.ok(await s.call('DELETE', `${V1}/document/${page}`, undefined, space))
      await s.ok(await s.call('POST', kind, { to: 'blocks' }, space))
      expect([await isBlock(space), await isBlock()]).toEqual([true, false])
      const file = join(s.root, 'components/content-types/article.type.ts')
      expect(readFileSync(file, 'utf8')).toBe(ARTICLE)
      const change = await s.publish(space)
      expect(await isBlock()).toBe(true)
      expect(readFileSync(file, 'utf8')).toContain('blockType(')
      await s.undo(change)
      expect(await isBlock()).toBe(false)
      const dropped = await s.opened('Dropped')
      await s.ok(await s.call('POST', kind, { to: 'blocks' }, dropped))
      await s.discard(dropped)
      expect(await isBlock()).toBe(false)
    })

    test('Main takes an import from Settings → Schema, a reason asked only for a member type', async () => {
      const s = await site(rule)
      const bring = async (files: Record<string, string>) => {
        const zip = writeZip(
          Object.entries(files).map(([path, text]) => ({
            path,
            bytes: new TextEncoder().encode(text),
          })),
        )
        return s.admin.call(`${IMPORT}?name=schema.zip`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: new Blob([zip as Uint8Array<ArrayBuffer>]),
        })
      }
      const apply = (headers = {}) =>
        s.call('POST', `${IMPORT}/apply`, undefined, undefined, headers)

      await s.ok(await bring({ 'schema/languages.ts': LANGUAGES, 'user-groups/authors.ts': GROUP }))
      await s.ok(await apply())
      expect(existsSync(join(s.root, 'schema/user-groups/authors.ts'))).toBe(true)

      await s.ok(await bring({ 'schema/member-types/patient.type.ts': MEMBER_TYPE }))
      if (rule === 'workflow') {
        const said = await s.refused(await apply())
        expect(said.covered).toMatchObject({ mainOnly: true, mayOverride: true })
        expect(said.detail).toBe(
          'Review covers "patient.type.ts". Give a reason to publish without approval.',
        )
        expect(await s.typeNamed('patient', 'member')).toBeUndefined()
      }
      await s.ok(await apply(rule === 'workflow' ? REASON : {}))
      expect(await s.typeNamed('patient', 'member')).toBeDefined()

      // Main takes it only because it brings nothing a workspace holds but languages.
      for (const path of [
        'content-types/a.type.ts',
        'data-types/a.type.ts',
        'media-types/a.type.ts',
        'forms/a.form.ts',
        'workflows/a.ts',
      ])
        for (const from of ['', 'schema/', 'components/']) {
          const said = (await (
            await s.ok(await bring({ [from + path]: MEMBER_TYPE }), 400)
          ).json()) as {
            problems: string[]
          }
          expect(said.problems).toEqual([`${from}${path}: not a schema file`])
        }
    })
  })

test(`with a change reported served, what a workspace holds is still changed in one (${dialectUnderTest}, story 1020)`, async () => {
  const s = await site(undefined, { served: true })
  const article = (await s.typeNamed('article'))?.key as string
  const image = (await s.typeNamed('Image', 'media'))?.key as string
  const textstring = '0cc0eba1-9960-42c9-bf9b-60e150b429ae'
  const none = encodeURIComponent('/none.tsx')
  const file = { file: { id: crypto.randomUUID() } }
  const code = { name: 'x.tsx', parent: null, content: '' }
  const refused: Array<[string, string, object?]> = [
    ['POST', 'document-type', typeModel('news', 'News')],
    ['POST', 'document-type', { ...typeModel('quote', 'Quote'), isElement: true }],
    ['PUT', `document-type/${article}`, typeModel('article', 'Story')],
    ['POST', `document-type/${article}/copy`, { target: null }],
    ['POST', `document-type/${article}/template`, { name: 'A', alias: 'a', isDefault: true }],
    ['POST', 'document-type/import', file],
    ['PUT', `document-type/${article}/import`, file],
    ['DELETE', `document-type/${article}`],
    ['POST', 'media-type', typeModel('photo', 'Photo')],
    ['PUT', `media-type/${image}`, typeModel('Image', 'Picture')],
    ['POST', `media-type/${image}/copy`, { target: null }],
    ['POST', 'media-type/import', file],
    ['PUT', `media-type/${image}/import`, file],
    ['DELETE', `media-type/${image}`],
    ['POST', 'data-type', {}],
    ['PUT', `data-type/${textstring}`, {}],
    ['POST', `data-type/${textstring}/copy`, { target: null }],
    ['DELETE', `data-type/${textstring}`],
    ['POST', 'template', { name: 'news', alias: 'news', content: '' }],
    ['PUT', `template/${typeTemplateKey(article)}`, { name: 'x', alias: 'x', content: '' }],
    ['DELETE', `template/${typeTemplateKey(article)}`],
    ...['partial-view', 'stylesheet', 'script'].flatMap(
      (kind): Array<[string, string, object?]> => [
        ['POST', kind, code],
        ['PUT', `${kind}/${none}`, { content: '' }],
        ['PUT', `${kind}/${none}/rename`, { name: 'y.tsx' }],
        ['DELETE', `${kind}/${none}`],
      ],
    ),
  ]
  for (const [method, path, body] of refused) {
    const said = await s.refused(await s.call(method, `${V1}/${path}`, body))
    expect(said.title, `${method} ${path}`).toBe(BUILD_IN_A_WORKSPACE)
    expect(said.detail).toBe(
      'Types, data types, templates, components, stylesheets and scripts are changed in a workspace here: open one to change them.',
    )
  }
})

describe(`a member type under a workflow (${dialectUnderTest}, story 906)`, () => {
  test('is refused where nobody publishes without approval, sending no one to a workspace', async () => {
    const s = await site('workflow', { withReason: false })
    const said = await s.refused(
      await s.call('POST', `${V1}/member-type`, typeModel('patient', 'Patient'), undefined, REASON),
    )
    expect(said.detail).toBe(
      'Review covers "Patient". Publishing without approval is turned off on this site.',
    )
    expect(said.covered?.mainOnly).toBe(true)
    expect(said.covered?.mayOverride).toBeUndefined()
  })

  test('other types are deleted only in a workspace, as they were', async () => {
    const s: Site = await site('workflow')
    const article = (await s.typeNamed('article'))?.key as string
    const said = await s.refused(
      await s.call('DELETE', `${V1}/document-type/${article}`, undefined, undefined, REASON),
    )
    expect(said.covered?.mainOnly).toBeUndefined()
    expect(said.detail).toContain('make this change in one')
  })
})
