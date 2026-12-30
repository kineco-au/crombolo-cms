/** Sites of many types, and one type saved, staged and published on them (story 1101). */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { REMOTE_API_PATH } from '@crombolo/server'
import { beside } from './beside.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
  V1,
} from './harness.ts'
import { countingQueries, type QueryCount } from './query-count.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const from = "from '@crombolo/crombolo/schema'"

/** The files of a site of `count` content types, in the mix a site has: pages, blocks and data types that list them. */
export function manyTypes(count: number): Record<string, string> {
  const files: Record<string, string> = {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/shared.type.ts': `import { composition, textstring } ${from}

export const shared = composition({
  name: 'Shared',
  properties: { summary: { type: textstring, name: 'Summary' } },
})
`,
  }
  for (let i = 1; i < count; i++) {
    if (i % 4 === 1) {
      files[`components/content-types/block${i}.type.ts`] =
        `import { blockType, textstring } ${from}

export const block${i} = blockType({
  name: 'Block ${i}',
  properties: {
    heading: { type: textstring, name: 'Heading' },
    words: { type: textstring, name: 'Words' },
  },
})
`
      files[`components/data-types/list${i}.type.ts`] = `import { dataType } ${from}
import { block${i} } from '../content-types/block${i}.type.ts'

export const list${i} = dataType({
  name: 'List ${i}',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: block${i} }],
})
`
      continue
    }
    const list = i - (i % 4 || 4) + 1
    files[`components/content-types/page${i}.type.ts`] = `import { pageType, textstring } ${from}
import { list${list} } from '../data-types/list${list}.type.ts'
import { shared } from './shared.type.ts'

export const page${i} = pageType({
  name: 'Page ${i}',
  allowAtRoot: true,
  compositions: [shared],
  tabs: [
    {
      name: 'Content',
      properties: {
        title: { type: textstring, name: 'Title', mandatory: true },
        intro: { type: textstring, name: 'Intro' },
        body: { type: list${list}, name: 'Body' },
      },
    },
  ],
})
`
    files[`components/content-types/page${i}.tsx`] =
      `export default function Page({ model }: { model: { name: string } }) {\n  return <main>${i} {model.name}</main>\n}\n`
  }
  return files
}

const open: Harness[] = []
const dirs: string[] = []

export async function closeManyTypes() {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

export interface Taken {
  ms: number
  count: QueryCount
}

/** A site of `count` types; the second open at once has a database of its own. */
export const manyTypesSite = (count: number, options: { development?: boolean } = {}) =>
  beside(() => started(count, options), open.length)

async function started(count: number, options: { development?: boolean }) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'many-types-'))
  dirs.push(root)
  writeFiles(root, manyTypes(count))
  const h = await signedInServer({
    eachPublished: true,
    config: {
      ...options,
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      publicDir: join(root, 'public'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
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
  open.push(h)
  await giveAdminsInstallCode(h)
  const db = h.server.db
  const textstring = String(
    (
      await db.q
        .selectFrom('data_type as d')
        .innerJoin('node as n', 'n.id', 'd.node_id')
        .select('n.unique_id')
        .where('d.editor_alias', '=', 'Umbraco.TextBox')
        .executeTakeFirstOrThrow()
    ).unique_id,
  )
  /** Asks and times it, with what it sent to the database; refused, it fails. */
  const timed = async (ask: () => Promise<Response>): Promise<Taken & { answer: Response }> => {
    await h.server.poll()
    const { result, count } = await countingQueries(
      db,
      async () => {
        const began = performance.now()
        const answer = await ask()
        return { answer, ms: performance.now() - began }
      },
      { callers: true },
    )
    expect(result.answer.ok, await result.answer.clone().text()).toBe(true)
    return { ...result, count }
  }
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const remote = (path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const property = (alias: string, sortOrder: number) => ({
    id: crypto.randomUUID(),
    container: null,
    sortOrder,
    alias,
    name: alias,
    description: null,
    dataType: { id: textstring },
    variesByCulture: false,
    variesBySegment: false,
    validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
    appearance: { labelOnTop: false },
  })
  return {
    h,
    db,
    root,
    timed,
    send,
    /** Makes a type, in Main or a workspace. */
    async makes(alias: string, workspace?: string) {
      const id = crypto.randomUUID()
      const body = {
        id,
        alias,
        name: alias,
        description: null,
        icon: 'icon-document',
        allowedAsRoot: true,
        variesByCulture: false,
        variesBySegment: false,
        isElement: false,
        containers: [],
        allowedTemplates: [],
        defaultTemplate: null,
        cleanup: { preventCleanup: false },
        allowedDocumentTypes: [],
        compositions: [],
        collection: null,
        properties: [property('title', 0), property('intro', 1)],
      }
      return {
        key: id,
        ...(await timed(() => send('POST', `${V1}/document-type`, body, workspace))),
      }
    },
    /** Saves a type with one property more. */
    async saves(key: string, alias: string, workspace?: string) {
      const path = `${V1}/document-type/${key}`
      const type = (await (await send('GET', path, undefined, workspace)).json()) as {
        properties: unknown[]
      }
      const properties = [...type.properties, property(alias, type.properties.length)]
      return timed(() => send('PUT', path, { ...type, properties }, workspace))
    },
    async opens(name: string) {
      const made = await send('POST', WORKSPACES, { name })
      expect(made.status).toBe(201)
      return ((await made.json()) as { key: string }).key
    },
    publishes: (key: string) =>
      timed(() => send('POST', `${WORKSPACES}/${key}/publish`, { accept: [] })),
    /** The last change made here, as another site is sent it. */
    async lastChange() {
      const { items } = (await (await remote('changes')).json()) as { items: Array<{ id: string }> }
      const answer = await remote(`changes/${items[0]?.id}/bundle`)
      expect(answer.status).toBe(200)
      return {
        bytes: new Uint8Array(await answer.arrayBuffer()),
        sha: answer.headers.get('crombolo-sha256') as string,
      }
    },
    /** Takes a change as another site sends it, into a workspace: its key. */
    async stages(change: { bytes: Uint8Array; sha: string }) {
      const taken = await timed(() =>
        remote('changes?stage=true', {
          method: 'PUT',
          body: change.bytes as Uint8Array<ArrayBuffer>,
          headers: { 'crombolo-sha256': change.sha, 'content-type': 'application/gzip' },
        }),
      )
      const { workspace } = (await taken.answer.json()) as { workspace: string }
      return { ...taken, workspace }
    },
  }
}
export type ManyTypesSite = Awaited<ReturnType<typeof manyTypesSite>>

/** What a person waits for: one type saved, staged and published. */
export const WAITS = [
  'new type in Main',
  'type saved in Main',
  'first type saved in a workspace',
  'type saved in a workspace',
  'workspace published',
  'change staged elsewhere',
  'change published there',
] as const
export type Wait = (typeof WAITS)[number]

/** One type made, saved, staged and published, here and on a second site of the same types. */
export async function typeWork(
  here: ManyTypesSite,
  there: ManyTypesSite,
  round: number,
): Promise<Record<Wait, Taken>> {
  const main = await here.makes(`main${round}`)
  const saved = await here.saves(main.key, `more${round}`)
  const space = await here.opens(`Types ${round}`)
  const first = await here.makes(`apart${round}`, space)
  const again = await here.saves(first.key, 'more', space)
  const published = await here.publishes(space)
  const staged = await there.stages(await here.lastChange())
  const taken = await there.publishes(staged.workspace)
  return {
    'new type in Main': main,
    'type saved in Main': saved,
    'first type saved in a workspace': first,
    'type saved in a workspace': again,
    'workspace published': published,
    'change staged elsewhere': staged,
    'change published there': taken,
  }
}
