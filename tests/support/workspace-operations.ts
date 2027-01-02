/**
 * Story 892: a site for trying what a workspace offers, with what each try is judged by: the
 * whole of a kind as the workspace, Main and another workspace read it.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { MANAGEMENT_API_PATH, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  DbDate,
  type DialectName,
  DocumentRepository,
} from '@crombolo/data'
import type { CromboloConfig } from '@crombolo/server'
import { dialectUnderTest } from './db.ts'
import { BACKOFFICE, bootServer, resumed, signedInServer, V1 } from './harness.ts'
import { type LocalSite, serveSite } from './local-site.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'
import { formFiles } from './site-forms.ts'
import { expectUndamaged } from './undamaged.ts'

export const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const S = "from '@crombolo/crombolo/schema'"

const FILES: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { pageType, textstring } ${S}

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/content-types/contentPage.tsx':
    "import Heading from '../parts/heading.tsx'\nexport default ({ model }) => <main><Heading />{model.text('title')}</main>\n",
  'components/content-types/promo.type.ts': `import { blockType, textstring } ${S}

export const promo = blockType({
  name: 'Promo',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/parts/heading.tsx': 'export default () => <h1>Welcome</h1>\n',
  'css/site.css': 'body { color: black; }\n',
  'scripts/site.js': 'console.log(1)\n',
  'package.json': '{ "name": "site" }\n',
  ...formFiles('contactUs', {
    key: '9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b92',
    name: 'Contact us',
    fields: [['email', 'email', 'Email address']],
  }),
}

/** Where an item came from: made in the workspace, Main's, or Main's changed in the workspace. */
export type Origin = 'made' | 'untouched' | 'changed'
export const ORIGINS: readonly Origin[] = ['made', 'untouched', 'changed']
const SAID: Record<Origin, string> = {
  made: 'one made there',
  untouched: 'one of Main’s',
  changed: 'one of Main’s changed there',
}

/** How Main has a page or Library item the tries make in it (story 926). */
export type InMain = 'live' | 'never' | 'draft' | 'down'
export const WITH_A_DRAFT: readonly InMain[] = ['never', 'draft', 'down']
const IN_MAIN: Record<InMain, string> = {
  live: 'live',
  never: 'never published',
  draft: 'live with a newer draft',
  down: 'taken down with a draft',
}
/** The kinds that are published, so have a draft of their own. */
const PUBLISHED_KINDS = ['document', 'element'] as const

export type ContentKind = 'document' | 'media' | 'element' | 'document-blueprint'

export interface Seen {
  key: string
  name: string
  parent: string | null
  title: unknown
}

/** What a publish is told to go ahead with: only what the tries themselves take away. */
export const ACCEPT = [
  'page-deleted',
  'type-retired',
  'type-renamed',
  'property-retired',
  'data-type-retired',
  'file-removed',
  'file-renamed',
  'dictionary-item-removed',
  'language-values-dropped',
  'language-removed',
]

const DRAFT = 'publishes-shared-draft'

/** An item as Main has it: its draft, and what visitors are served, if anything. */
export interface Standing {
  name: string
  title: unknown
  edited: boolean
  served: { name: string; title: unknown } | null
}

/** The operation a request is, as the contract names it. */
const OPERATIONS = listOperations(loadSpec()).map((o) => ({
  id: o.operationId,
  method: o.method.toUpperCase(),
  literal: !o.path.includes('{'),
  path: new RegExp(
    `^${o.path
      .replace(MANAGEMENT_API_PATH, '')
      .replace(/[.]/g, '\\.')
      .replace(/\{[^}]+\}/g, '[^/]+')}$`,
  ),
}))
/** Our own routes, by the operation they are honoured in a workspace as. */
const OWN_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['types', 'CromboloTypeFiles'],
  ['forms', 'CromboloFormDesigner'],
  ['site-forms', 'CromboloFormDesigner'],
  ['seo', 'CromboloSettings'],
  ['media-access', 'CromboloSettings'],
]
const operationOf = (method: string, path: string): string | undefined => {
  const own = OWN_ROUTES.find(([route]) =>
    new RegExp(`^${BACKOFFICE}/crombolo/api/${route}(/|$)`).test(path.split('?')[0] as string),
  )
  if (own) return own[1]
  const bare = path.split('?')[0] as string
  const found = OPERATIONS.filter((o) => o.method === method && o.path.test(bare))
  return (found.find((o) => o.literal) ?? found[0])?.id
}

interface Named {
  alias: string
  culture?: string | null
  value: unknown
}
/** An item's first value by name: a database answers them in no order of its own. */
const titleOf = (values: readonly Named[]) => {
  const by = (v: Named) => `${v.alias}|${v.culture ?? ''}`
  return [...values].sort((a, b) => (by(a) < by(b) ? -1 : 1))[0]?.value ?? null
}

export interface OperationsOptions {
  config?: Partial<CromboloConfig>
  /** A site in a folder of its own, which the command line is run in. */
  folder?: LocalSite
  /** Story 938: a site as an earlier one was left, in place of a new one. */
  from?: SavedSite
  /** Story 1049: its database, where that isn't the run's. */
  dialect?: DialectName
  /** Files of its own beside the ones every site here has. */
  files?: Record<string, string>
  /** The story it is for, where its tests are about changes made straight to Main (1126). */
  writesMain?: string
}

/** A site as it stood: its folder, its database and its administrator's session. */
export interface SavedSite {
  dir: string
  cookie: string
  openDatabase(): Promise<Db>
}

export async function operationsSite(options: OperationsOptions = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const { folder } = options
  const root = folder?.dir ?? mkdtempSync(join(process.cwd(), 'output', 'workspace-operations-'))
  if (options.from) cpSync(options.from.dir, root, { recursive: true })
  else writeFiles(root, { ...FILES, ...options.files })
  const { dialect } = options
  const config = {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    componentsCacheDir: join(root, '.cache', 'components'),
    mediaDir: join(root, 'media'),
    schemaWritable: true,
    workspaces: true,
    ...(dialect ? { dialect } : {}),
    ...(dialect === 'sqlite' ? { sqliteFile: ':memory:' } : {}),
    ...options.config,
  }
  // Each change a try asks of Main is published, unless the try is about Main itself.
  const taken = options.writesMain ? { writesMain: options.writesMain } : { eachPublished: true }
  const h = folder
    ? await serveSite(
        folder,
        { schemaWritable: true, workspaces: true, ...options.config },
        {},
        taken,
      )
    : options.from
      ? resumed(
          await bootServer({
            config,
            keepDatabase: true,
            ...taken,
            server: { openDatabase: options.from.openDatabase },
          }),
          options.from.cookie,
        )
      : await signedInServer({
          config,
          keepDatabase: dialect === 'sqlite',
          ...taken,
        })
  // A long run comes back to a saved site once its session would have ended.
  if (options.from)
    await h.server.db.q
      .updateTable('user_login_session')
      .set({ last_validated_utc: DbDate.toDb(new Date()) })
      .where('logged_out_utc', 'is', null)
      .execute()
  /** The operations asked for in a workspace, by name. */
  const asked = new Set<string>()
  const send = (method: string, path: string, body?: unknown, workspace?: string) => {
    if (workspace) asked.add(operationOf(method, path) ?? path)
    return h
      .call(path.startsWith(BACKOFFICE) ? path : `${V1}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      .catch((error: unknown) => new Response(String(error), { status: 500 }))
  }
  /** A request that has to be taken; the answer's text is shown when it is not. */
  const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const response = await send(method, path, body, workspace)
    const said = response.ok ? '' : `: ${await response.clone().text()}`
    expect(`${method} ${path} ${response.status}${said}`).toMatch(/ 20[0-4]$/)
    return response
  }
  /** A request refused with a reason. */
  const refused = async (
    says: string,
    method: string,
    path: string,
    body?: unknown,
    workspace?: string,
  ) => {
    const response = await send(method, path, body, workspace)
    const answer = await response.text()
    expect(`${response.status} ${answer}`).toMatch(/^(400|409) /)
    expect(answer).toContain(says)
  }
  const read = async <T = Record<string, unknown>>(path: string, workspace?: string) =>
    (await (await ok('GET', path, undefined, workspace)).json()) as T
  const status = async (path: string, workspace?: string) =>
    (await send('GET', path, undefined, workspace)).status
  const keyOf = (response: Response) =>
    decodeURIComponent(response.headers.get('umb-generated-resource') as string)

  /** A file sent ahead of what reads it, by its key. */
  const uploaded = async (text: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([text], 'type.udt'))
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    return id
  }

  const types = new ContentTypeRepository(h.server.db)
  const pageType = (await types.byAlias('contentPage'))?.key as string
  const promoType = (await types.byAlias('promo'))?.key as string
  let count = 0
  const fresh = (what: string) => `${what} ${++count}`
  const opened = async (name = fresh('Work')) =>
    ((await (await ok('POST', WORKSPACES, { name })).json()) as { key: string }).key
  /** Publishes, going ahead with what the tries take away; what stood in the way is shown. */
  const publishing = async (workspace: string, accept: readonly string[] = []) => {
    await ok('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [...ACCEPT, ...accept] })
  }

  const TYPE: Record<ContentKind, Record<string, unknown>> = {
    document: { documentType: { id: pageType } },
    media: { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } },
    element: { documentType: { id: promoType } },
    'document-blueprint': { documentType: { id: pageType } },
  }
  /** What a save sends: a name, and the title where the kind has one. */
  const written = (kind: ContentKind, name: string) => ({
    values: kind === 'media' ? [] : [{ alias: 'title', culture: null, segment: null, value: name }],
    variants: [{ culture: null, segment: null, name }],
  })
  const body = (kind: ContentKind, name: string, parent: string | null = null) => ({
    ...TYPE[kind],
    parent: parent ? { id: parent } : null,
    ...written(kind, name),
  })
  const make = async (
    kind: ContentKind,
    name: string,
    parent: string | null = null,
    workspace?: string,
  ) => keyOf(await ok('POST', `/${kind}`, body(kind, name, parent), workspace))
  const change = async (kind: ContentKind, key: string, name: string, workspace?: string) => {
    const now = await read(`/${kind}/${key}`, workspace)
    await ok('PUT', `/${kind}/${key}`, { ...now, ...written(kind, name) }, workspace)
  }
  /** An item by where it came from; Main's is as `site.inMain` says. */
  const item = async (
    kind: ContentKind,
    origin: Origin,
    workspace: string,
    parent: string | null = null,
    name = fresh('Item'),
  ) => {
    if (origin === 'made') return make(kind, name, parent, workspace)
    let has: InMain = kind === 'document' || kind === 'element' ? site.inMain : 'live'
    // Nothing goes live beneath a page that is not.
    if (kind === 'document' && has === 'down' && parent) has = 'never'
    const drafted = has === 'draft' || has === 'down'
    const key = await make(kind, drafted ? `${name} before` : name, parent)
    if (options.writesMain && (kind === 'document' || kind === 'element') && has !== 'never')
      await ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
    if (has === 'down') await ok('PUT', `/${kind}/${key}/unpublish`, { cultures: null })
    if (drafted) await change(kind, key, name)
    if (origin === 'changed') await change(kind, key, `${name} changed`, workspace)
    return key
  }

  type Branch = { items: Array<{ id: string; hasChildren: boolean; isFolder?: boolean }> }
  /** A kind's whole tree, in its order, each item as its own address answers it. */
  const seen = async (kind: ContentKind, workspace?: string): Promise<Seen[]> => {
    const out: Seen[] = []
    const walk = async (parent: string | null) => {
      const path = parent ? `children?parentId=${parent}&` : 'root?'
      const { items } = await read<Branch>(`/tree/${kind}/${path}skip=0&take=500`, workspace)
      for (const { id, hasChildren, isFolder } of items) {
        if (!isFolder) {
          const one = await read<{
            variants: Array<{ name: string }>
            values: Named[]
          }>(`/${kind}/${id}`, workspace)
          const name = one.variants[0]?.name as string
          out.push({ key: id, name, parent, title: titleOf(one.values) })
        }
        if (hasChildren) await walk(id)
      }
    }
    await walk(null)
    return out
  }
  const binned = async (kind: 'document' | 'media' | 'element') =>
    (await read<Branch>(`/recycle-bin/${kind}/root?skip=0&take=500`)).items.map((i) => i.id)

  /** Every page and Library item as Main has it, by key. */
  const standing = async (): Promise<Record<string, Standing>> => {
    const out: Record<string, Standing> = {}
    const edited = new Map(
      (
        await h.server.db.q
          .selectFrom('document as d')
          .innerJoin('node as n', 'n.id', 'd.node_id')
          .select(['n.unique_id', 'd.edited'])
          .execute()
      ).map((row) => [String(row.unique_id).toLowerCase(), Boolean(row.edited)]),
    )
    for (const kind of PUBLISHED_KINDS) {
      const repo = new DocumentRepository(h.server.db, {
        kind,
        nodeState: h.server.schema.nodeState,
      })
      const live = new Map((await repo.loadPublished()).map((one) => [one.key, one]))
      for (const { key, name, values } of await repo.loadCurrent()) {
        const served = live.get(key)
        out[key] = {
          name,
          title: titleOf(values),
          edited: edited.get(key) ?? false,
          served: served ? { name: served.name, title: titleOf(served.values) } : null,
        }
      }
    }
    return out
  }

  /**
   * Publishes, holding it to docs/workspaces.md, "What goes live", for every page and Library item
   * of Main's: a draft of Main's is asked about where the publish makes its page live, and only there.
   */
  const publish = async (workspace: string, accept: readonly string[] = []) => {
    const before = await standing()
    const { items } = await read<{ items: Array<{ key: string; kind: string }> }>(
      `${WORKSPACES}/${workspace}/changes`,
    )
    const leaving = new Set(
      items.flatMap((i) => (i.kind === 'trash' || i.kind === 'delete' ? [i.key] : [])),
    )
    type There = Seen & { live: boolean }
    const there = new Map<string, There>()
    for (const kind of PUBLISHED_KINDS)
      for (const one of await seen(kind, workspace))
        if (before[one.key]) {
          const { variants } = await read<{ variants: Array<{ state: string }> }>(
            `/${kind}/${one.key}`,
            workspace,
          )
          const live = variants[0]?.state.startsWith('Published') === true
          there.set(one.key, { ...one, live })
        }
    const goes = (key: string | null): boolean =>
      key !== null && (leaving.has(key) || goes(there.get(key)?.parent ?? null))
    const expected: Record<string, Standing> = {}
    const asks: string[] = []
    for (const [key, was] of Object.entries(before)) {
      const now = there.get(key)
      if (!now || goes(key)) continue
      const { name, title, live } = now
      const changed = name !== was.name || title !== was.title
      if (was.served && !live) expected[key] = { name, title, edited: true, served: null }
      else if (!changed) expected[key] = was
      else {
        expected[key] = { name, title, edited: !live, served: live ? { name, title } : null }
        if (live && was.edited) asks.push(key)
      }
    }
    const { findings } = await read<{ findings: Array<{ id: string; key: string }> }>(
      `${WORKSPACES}/${workspace}/publish`,
    )
    const drafts = findings.filter((f) => f.id.startsWith(DRAFT)).map((f) => f.key)
    expect(drafts.sort(), 'the drafts asked about').toEqual(asks.sort())
    if (asks.length > 0) {
      const path = `${WORKSPACES}/${workspace}/publish`
      await refused('were not published', 'POST', path, { accept: [...ACCEPT, ...accept] })
      expect(await standing()).toEqual(before)
    }
    await publishing(workspace, asks.length > 0 ? [...accept, DRAFT] : accept)
    const after = await standing()
    // One that is down is all a draft, whatever its last save was.
    for (const [key, one] of Object.entries(expected))
      expect({ ...after[key], ...(one.served ? {} : { edited: one.edited }) }).toEqual(one)
  }

  const site = {
    /** How the tries' items of Main's stand before the workspace touches them. */
    inMain: 'live' as InMain,
    standing,
    h,
    root,
    db: h.server.db,
    asked,
    send,
    ok,
    refused,
    read,
    status,
    keyOf,
    uploaded,
    pageType,
    promoType,
    fresh,
    opened,
    publish,
    publishing,
    body,
    make,
    change,
    item,
    seen,
    binned,
    /** Nothing `act` does reaches Main or the other workspace. */
    async quiet<T, R>(
      look: (workspace?: string) => Promise<T>,
      other: string,
      act: () => Promise<R>,
    ): Promise<R> {
      const now = async () => [await look(), await look(other), await standing()]
      const before = await now()
      const done = await act()
      expect(await now()).toEqual(before)
      return done
    },
    /** Looks at what the tests left before it closes (story 940); `but` is what they did on purpose. */
    async close(but?: Parameters<typeof expectUndamaged>[1]) {
      const left = await expectUndamaged(h, but).catch((error: unknown) => error)
      await h.db.close().catch(() => {})
      rmSync(root, { recursive: true, force: true })
      if (left) throw left
    },
  }
  return site
}

export type OperationsSite = Awaited<ReturnType<typeof operationsSite>>

/** One try: the operations it runs, on an item of each origin, unless it says which. */
export interface Try {
  operations: readonly string[]
  says: string
  origins?: readonly Origin[]
  run(s: OperationsSite, origin: Origin): Promise<void>
}

/** So many tries share a site: every look reads the whole of a kind, so a full site is a slow one. */
const TRIES_A_SITE = 8

/** A file's tries, for each way Main's items stand. A try has to ask for each operation it names. */
export function tryAll(
  what: string,
  rows: readonly Try[],
  standings: readonly InMain[] = ['live'],
): void {
  const some = Array.from({ length: Math.ceil(rows.length / TRIES_A_SITE) }, (_, n) =>
    rows.slice(n * TRIES_A_SITE, (n + 1) * TRIES_A_SITE),
  )
  for (const stands of standings)
    for (const tries of some) {
      const where = stands === 'live' ? '' : `, Main’s ${IN_MAIN[stands]}`
      describe(`${what} in a workspace${where} (${dialectUnderTest})`, () => {
        let s: OperationsSite
        beforeAll(async () => {
          // What a page of Main's is that isn't live goes with drafts in Main.
          s = await operationsSite(stands === 'live' ? {} : { writesMain: '1123' })
          s.inMain = stands
        })
        afterAll(() => s.close())
        for (const { operations, says, origins = ORIGINS, run } of tries)
          for (const origin of origins) {
            if (stands !== 'live' && origin === 'made') continue
            test(`${SAID[origin]} ${says}`, async () => {
              s.asked.clear()
              await run(s, origin)
              expect(operations.filter((id) => !s.asked.has(id))).toEqual([])
            })
          }
      })
    }
}
