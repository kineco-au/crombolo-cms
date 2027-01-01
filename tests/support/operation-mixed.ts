/**
 * Story 1049: sequences on a site with two languages, pages, media and Library items that use one
 * another, words of the dictionary and types. They are judged by the second site alone: it
 * takes each change, and has what the first has.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import type { DialectName } from '@crombolo/data'
import { installBundleContent, VERSION } from '@crombolo/server'
import { exportBundle, writeBundle, writeBundlePackage } from '@crombolo/transfer'
import { finishImports, importsToFinish } from '../../packages/server/src/import-finish.ts'
import { settleAnswers } from './answers.ts'
import { BACKOFFICE, V1 } from './harness.ts'
import { askedBack, askedFirst } from './operation-asked.ts'
import { DAYS_PASS, daysPass, keptByWork } from './operation-days.ts'
import { asOnlyAChange, editedInWorkspace } from './operation-one-step.ts'
import { breaks, type Fault, type Labels } from './operation-rules.ts'
import type { Planned, SequencePlace } from './operation-sequences.ts'
import {
  CONFIG,
  changesOf,
  closeChanges,
  importReverted,
  picture,
  reverted,
  savedStart,
  type Written,
  waitingPublished,
  waitingUndo,
  writesOf,
} from './operation-site.ts'
import { LEAVE_UNDO, PUBLISH_UNDO } from './operation-undo.ts'
import { timeComes, untils, withUntil } from './operation-until.ts'
import { secondSite } from './second-site.ts'
import { expectUndamaged } from './undamaged.ts'
import { property } from './workspace-definition-tries.ts'
import { ACCEPT, type OperationsSite, operationsSite, WORKSPACES } from './workspace-operations.ts'

export const EN = 'en-US'
export const DA = 'da-DK'
const S = "from '@crombolo/crombolo/schema'"
const TITLE = "title: { type: textstring, name: 'Title', variesByCulture: true }"
const USES = `about: { type: contentPicker, name: 'About' }, photo: { type: mediaPicker, name: 'Photo' }`

const FILES = {
  'components/content-types/varied.type.ts': `import { contentPicker, mediaPicker, pageType, textstring } ${S}

export const varied = pageType({
  name: 'Varied',
  allowAtRoot: true,
  get allowChildren() {
    return [varied]
  },
  variesByCulture: true,
  properties: { ${TITLE}, note: { type: textstring, name: 'Note' }, ${USES} },
})
`,
  'components/content-types/varied.tsx': 'export default () => <main />\n',
  'components/content-types/saying.type.ts': `import { blockType, contentPicker, mediaPicker, textstring } ${S}

export const saying = blockType({
  name: 'Saying',
  allowInLibrary: true,
  variesByCulture: true,
  properties: { ${TITLE}, note: { type: textstring, name: 'Note' }, ${USES} },
})
`,
  'components/content-types/rare.type.ts': `import { blockType, textstring } ${S}

export const rare = blockType({
  name: 'Rare',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' }, extra: { type: textstring, name: 'Extra' } },
})
`,
  'components/media-types/album.type.ts': `import { mediaType, textstring } ${S}

export const album = mediaType({
  name: 'Album',
  allowAtRoot: true,
  get allowChildren() {
    return [album]
  },
  variesByCulture: true,
  properties: { ${TITLE} },
})
`,
}

type Kind = 'document' | 'element' | 'media'
export type MixedKind = Kind | 'word' | 'language' | 'type' | 'file'
const ITEMS: readonly MixedKind[] = ['document', 'element', 'media']
/** What stands on the site, by name. */
export const MIXED_THINGS: Readonly<Record<string, MixedKind>> = {
  Home: 'document',
  About: 'document',
  Section: 'document',
  Old: 'document',
  Uses: 'document',
  Saying: 'element',
  Rare: 'element',
  Album: 'media',
  Inner: 'media',
  Photo: 'media',
  Greeting: 'word',
  Bye: 'word',
  German: 'language',
  'the rare type': 'type',
  'the varied type': 'type',
  'the stylesheet': 'file',
}

interface Variant {
  culture: string | null
  segment: string | null
  name: string
}
interface Value {
  alias: string
  culture: string | null
  segment: string | null
  value: unknown
}
interface Read {
  values: Value[]
  variants: Variant[]
}
interface TypeRead {
  name: string
  properties: Array<ReturnType<typeof property>>
}

interface Doing {
  s: OperationsSite
  key: string
  kind: MixedKind
  workspace?: string
  keys: ReadonlyMap<string, string>
}
export interface Done {
  answer: Response
  made?: string
}
export interface MixedOperation {
  kinds: readonly MixedKind[]
  /** Where alone it is done; both without. */
  only?: 'published' | 'a workspace'
  makes?: boolean
  run(doing: Doing): Promise<Done | Response>
}

const german = { isoCode: 'de-DE', name: 'German', isDefault: false, isMandatory: false }
const value = (alias: string, culture: string | null, says: unknown): Value => ({
  alias,
  culture,
  segment: null,
  value: says,
})
const named = (culture: string | null, name: string): Variant => ({ culture, segment: null, name })
const bothNamed = (name: string) => ({
  values: [value('title', EN, name), value('title', DA, `${name} på dansk`)],
  variants: [named(EN, name), named(DA, `${name} på dansk`)],
})
const aliasIn = async (s: OperationsSite, alias: string) =>
  String(
    (
      await s.db.q
        .selectFrom('content_type as t')
        .innerJoin('node as n', 'n.id', 't.node_id')
        .select('n.unique_id')
        .where('t.alias', '=', alias)
        .where('t.workspace_id', 'is', null)
        .executeTakeFirstOrThrow()
    ).unique_id,
  )
const TYPE_OF = { document: 'varied', element: 'saying', media: 'album' } as const

async function bodyOf(s: OperationsSite, kind: Kind, name: string, parent: string | null) {
  const type = { id: await aliasIn(s, TYPE_OF[kind]) }
  return {
    [kind === 'media' ? 'mediaType' : 'documentType']: type,
    parent: parent ? { id: parent } : null,
    ...bothNamed(name),
  }
}

/** Reads an item where it is worked on, changes it and saves it. */
async function edited(
  { s, key, kind, workspace }: Doing,
  change: (now: Read) => void | Promise<void>,
): Promise<Response> {
  const read = await s.send('GET', `/${kind}/${key}`, undefined, workspace)
  if (!read.ok) return read
  const now = (await read.json()) as Read
  await change(now)
  return s.send('PUT', `/${kind}/${key}`, now, workspace)
}
const varies = (now: Read) => now.variants.some((v) => v.culture !== null)
const sets = (now: Read, alias: string, culture: string | null, says: unknown) => {
  const own = now.values.find((v) => v.alias === alias && v.culture === culture)
  if (own) own.value = says
  else now.values.push(value(alias, culture, says))
}
const text = (culture: string) => (doing: Doing) =>
  edited(doing, (now) => sets(now, 'title', varies(now) ? culture : null, doing.s.fresh('Text')))
const rename = (culture: string) => (doing: Doing) =>
  edited(doing, (now) => {
    const name = doing.s.fresh('Name')
    const own = now.variants.find((v) => v.culture === (varies(now) ? culture : null))
    if (own) own.name = name
    else now.variants.push(named(culture, name))
  })
const schedules = (cultures: readonly (string | null)[]) => ({
  publishSchedules: cultures.map((culture) => ({ culture })),
})
const culturesOf = async ({ s, key, kind, workspace }: Doing) => {
  const read = await s.send('GET', `/${kind}/${key}`, undefined, workspace)
  if (!read.ok) {
    await read.text()
    return [null]
  }
  return ((await read.json()) as Read).variants.map((v) => v.culture)
}
const picks = (key: string, photo: string) => ({
  about: `umb://document/${key.replaceAll('-', '')}`,
  photo: [{ key: photo, mediaKey: photo, mediaTypeAlias: 'Image', crops: [], focalPoint: null }],
})
const word = async (
  { s, key, workspace }: Doing,
  change: (now: {
    name: string
    translations: Array<{ isoCode: string; translation: string }>
  }) => void,
) => {
  const read = await s.send('GET', `/dictionary/${key}`, undefined, workspace)
  if (!read.ok) return read
  const now = (await read.json()) as Parameters<typeof change>[0]
  change(now)
  return s.send('PUT', `/dictionary/${key}`, now, workspace)
}
const translated = (isoCode: string) => (doing: Doing) =>
  word(doing, (now) => {
    now.translations = [
      ...now.translations.filter((t) => t.isoCode !== isoCode),
      { isoCode, translation: doing.s.fresh('Word') },
    ]
  })
const typeEdited = async (
  { s, key, workspace }: Doing,
  change: (now: TypeRead) => void,
): Promise<Response> => {
  const read = await s.send('GET', `/document-type/${key}`, undefined, workspace)
  if (!read.ok) return read
  const now = (await read.json()) as TypeRead
  change(now)
  return s.send('PUT', `/document-type/${key}`, now, workspace)
}

const PUBLISHED: readonly MixedKind[] = ['document', 'element']
const asItem = (kinds: readonly MixedKind[], run: MixedOperation['run']): MixedOperation => ({
  kinds,
  run,
})

/** The one member type, made or given another name. */
export async function memberTypeSet(s: OperationsSite): Promise<Response> {
  const body = {
    alias: 'customer',
    name: s.fresh('Customer'),
    icon: 'icon-user',
    properties: [],
    containers: [],
    compositions: [],
  }
  const { items } = await s.read<{ items: Array<{ id: string; name: string }> }>(
    '/tree/member-type/root?skip=0&take=100',
  )
  const own = items.find(({ name }) => name.startsWith('Customer'))
  return own ? s.send('PUT', `/member-type/${own.id}`, body) : s.send('POST', '/member-type', body)
}

export const MIXED_OPERATIONS: Readonly<Record<string, MixedOperation>> = {
  write: asItem(ITEMS, text(EN)),
  writeDanish: asItem(ITEMS, text(DA)),
  rename: asItem(ITEMS, rename(EN)),
  renameDanish: asItem(ITEMS, rename(DA)),
  note: asItem(PUBLISHED, (doing) =>
    edited(doing, (now) => sets(now, 'note', null, doing.s.fresh('Note'))),
  ),
  pick: asItem(PUBLISHED, (doing) =>
    edited(doing, (now) => {
      const { about, photo } = picks(
        doing.keys.get('About') as string,
        doing.keys.get('Photo') as string,
      )
      sets(now, 'about', null, about)
      sets(now, 'photo', null, photo)
    }),
  ),
  unpick: asItem(PUBLISHED, (doing) =>
    edited(doing, (now) => {
      now.values = now.values.filter((v) => v.alias !== 'about' && v.alias !== 'photo')
    }),
  ),
  move: {
    kinds: [...ITEMS, 'word'],
    async run({ s, key, kind, workspace, keys }) {
      const [one, other] =
        kind === 'document'
          ? [keys.get('Section'), null]
          : kind === 'media'
            ? [keys.get('Album'), null]
            : kind === 'word'
              ? [keys.get('Greeting'), null]
              : [keys.get('Shelf'), null]
      const path = kind === 'word' ? 'dictionary' : kind
      const read = await s.send('GET', `/${path}/${key}`, undefined, workspace)
      if (!read.ok) return read
      const { parent } = (await read.json()) as { parent?: { id: string } | null }
      // A word says nothing of what it is in.
      const top =
        kind === 'word' &&
        (
          await s.read<{ items: Array<{ id: string }> }>(
            '/tree/dictionary/root?skip=0&take=100',
            workspace,
          )
        ).items.some(({ id }) => id === key)
      const within = kind === 'word' ? !top : parent?.id === one
      const to = within || key === one ? other : one
      return s.send('PUT', `/${path}/${key}/move`, { target: to ? { id: to } : null }, workspace)
    },
  },
  sort: asItem(['document', 'media'], async ({ s, key, kind, workspace }) => {
    const read = await s.send('GET', `/${kind}/${key}`, undefined, workspace)
    if (!read.ok) return read
    const { parent } = (await read.json()) as { parent?: { id: string } | null }
    const at = parent ? `children?parentId=${parent.id}&` : 'root?'
    const { items } = await s.read<{ items: Array<{ id: string }> }>(
      `/tree/${kind}/${at}skip=0&take=100`,
      workspace,
    )
    const beside = items.map((i) => i.id).filter((id) => id !== key)
    const next = items[0]?.id === key ? [...beside, key] : [key, ...beside]
    const sorting = next.map((id, sortOrder) => ({ id, sortOrder }))
    return s.send('PUT', `/${kind}/sort`, { parent: parent ?? null, sorting }, workspace)
  }),
  publish: asItem(PUBLISHED, async (doing) => {
    const { s, key, kind, workspace } = doing
    if (!workspace)
      return s.send('PUT', `/${kind}/${key}/publish`, schedules(await culturesOf(doing)))
    return s.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/publishing/bring-back`,
      { page: key },
      workspace,
    )
  }),
  publishDanish: {
    kinds: PUBLISHED,
    only: 'published',
    run: ({ s, key, kind }) => s.send('PUT', `/${kind}/${key}/publish`, schedules([DA])),
  },
  unpublish: asItem(PUBLISHED, ({ s, key, kind, workspace }) =>
    s.send('PUT', `/${kind}/${key}/unpublish`, { cultures: null }, workspace),
  ),
  unpublishDanish: asItem(PUBLISHED, ({ s, key, kind, workspace }) =>
    s.send('PUT', `/${kind}/${key}/unpublish`, { cultures: [DA] }, workspace),
  ),
  close: asItem(['document'], async ({ s, key, workspace, keys }) => {
    const path = `/document/${key}/public-access`
    const now = await s.send('GET', path, undefined, workspace)
    await now.text()
    if (now.ok) return s.send('DELETE', path, undefined, workspace)
    const page = { id: keys.get('Sign in') }
    return s.send(
      'POST',
      path,
      {
        memberUserNames: [],
        memberGroupNames: ['Friends'],
        loginDocument: page,
        errorDocument: page,
      },
      workspace,
    )
  }),
  replaceFile: asItem(['media'], async (doing) => {
    const read = await doing.s.send('GET', `/media/${doing.key}`, undefined, doing.workspace)
    const now = read.ok ? ((await read.json()) as Read) : undefined
    if (!now?.values.some((v) => v.alias === 'umbracoFile'))
      return Response.json({ message: 'it has no file' }, { status: 409 })
    const form = new FormData()
    const temporaryFileId = crypto.randomUUID()
    form.set('Id', temporaryFileId)
    form.set('File', new File([doing.s.fresh('File')], 'photo.png'))
    const sent = await doing.s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
    if (!sent.ok) return sent
    sets(now, 'umbracoFile', null, { src: '', temporaryFileId, crops: [], focalPoint: null })
    return doing.s.send('PUT', `/media/${doing.key}`, now, doing.workspace)
  }),
  copy: {
    kinds: PUBLISHED,
    makes: true,
    async run({ s, key, kind, workspace }) {
      const more = kind === 'document' ? { relateToOriginal: false, includeDescendants: true } : {}
      const answer = await s.send(
        'POST',
        `/${kind}/${key}/copy`,
        { target: null, ...more },
        workspace,
      )
      return { answer, ...(answer.ok ? { made: s.keyOf(answer) } : {}) }
    },
  },
  make: {
    kinds: ['document', 'media', 'element', 'word', 'type'],
    makes: true,
    async run({ s, key, kind, workspace, keys }) {
      const name = s.fresh('Made')
      const rare = async () => ({
        documentType: { id: key },
        parent: null,
        values: [value('title', null, name)],
        variants: [named(null, name)],
      })
      const answer =
        kind === 'word'
          ? await s.send(
              'POST',
              '/dictionary',
              {
                name,
                parent: { id: key },
                translations: [{ isoCode: EN, translation: name }],
              },
              workspace,
            )
          : kind === 'type' && key !== keys.get('the rare type')
            ? Response.json({ message: 'it is a type of pages' }, { status: 409 })
            : kind === 'type'
              ? await s.send('POST', '/element', await rare(), workspace)
              : await s.send(
                  'POST',
                  `/${kind}`,
                  await bodyOf(s, kind as Kind, name, kind === 'element' ? null : key),
                  workspace,
                )
      return { answer, ...(answer.ok ? { made: s.keyOf(answer) } : {}) }
    },
  },
  bin: asItem(ITEMS, ({ s, key, kind, workspace }) =>
    s.send('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace),
  ),
  restore: {
    kinds: ITEMS,
    only: 'published',
    run: ({ s, key, kind }) =>
      s.send('PUT', `/recycle-bin/${kind}/${key}/restore`, { target: null }),
  },
  delete: {
    kinds: [...ITEMS, 'word', 'language', 'type'],
    async run({ s, key, kind, workspace }) {
      if (kind === 'word') return s.send('DELETE', `/dictionary/${key}`, undefined, workspace)
      if (kind === 'language') return s.send('DELETE', `/language/${key}`, undefined, workspace)
      if (kind === 'type') return s.send('DELETE', `/document-type/${key}`, undefined, workspace)
      const read = await s.send('GET', `/${kind}/${key}`, undefined, workspace)
      if (!read.ok) return read
      const { isTrashed } = (await read.json()) as { isTrashed?: boolean }
      const at = isTrashed && !workspace ? `/recycle-bin/${kind}/${key}` : `/${kind}/${key}`
      return s.send('DELETE', at, undefined, workspace)
    },
  },
  translate: asItem(['word'], translated(EN)),
  translateDanish: asItem(['word'], translated(DA)),
  renameWord: asItem(['word'], (doing) =>
    word(doing, (now) => {
      now.name = doing.s.fresh('Word')
    }),
  ),
  addLanguage: asItem(['language'], ({ s, workspace }) =>
    s.send('POST', '/language', { ...german, fallbackIsoCode: null }, workspace),
  ),
  changeLanguage: asItem(['language'], ({ s, workspace }) =>
    s.send(
      'PUT',
      '/language/de-DE',
      { ...german, name: s.fresh('German'), fallbackIsoCode: EN },
      workspace,
    ),
  ),
  addField: asItem(['type'], (doing) =>
    typeEdited(doing, (now) => {
      const name = doing.s.fresh('Field')
      now.properties.push({ ...property(name.replace(' ', '').toLowerCase(), name), sortOrder: 9 })
    }),
  ),
  /** Both gather in one change of Main, as they are made within its time (story 1204). */
  addFieldBesideMemberType: {
    kinds: ['type'],
    only: 'published',
    async run(doing) {
      const set = await memberTypeSet(doing.s)
      if (!set.ok) return set
      return (await MIXED_OPERATIONS.addField?.run(doing)) as Response
    },
  },
  removeField: asItem(['type'], (doing) =>
    typeEdited(doing, (now) => {
      now.properties = now.properties.filter((p) => p.alias !== 'extra' && p.alias !== 'note')
    }),
  ),
  renameField: asItem(['type'], (doing) =>
    typeEdited(doing, (now) => {
      const own = now.properties.find((p) => p.alias === 'extra' || p.alias === 'note')
      if (own) own.name = doing.s.fresh('Field')
    }),
  ),
  importFiles: { kinds: ['file'], only: 'published', run: ({ s }) => filesImported(s) },
  importCutShortAndUndone: {
    kinds: ['file'],
    only: 'published',
    run: ({ s }) => cutShortAndUndone(s),
  },
  saveFile: asItem(['file'], ({ s, key, workspace }) =>
    s.send('PUT', key, { content: `body { color: ${s.fresh('saved')} }\n` }, workspace),
  ),
  saveAnother: asItem(['file'], ({ s, workspace }) =>
    s.send(
      'PUT',
      `/script/${encodeURIComponent('/site.js')}`,
      { content: `console.log('${s.fresh('saved')}')\n` },
      workspace,
    ),
  ),
  /** A file the site reads as it starts, in the change with the rest (story 1220). */
  writeStartUpFile: {
    kinds: ['type'],
    only: 'a workspace',
    run: ({ s, workspace }) =>
      s.send('PUT', `${WORKSPACES}/${workspace}/site-files`, {
        path: 'routes/said.ts',
        text: `export default ${JSON.stringify(s.fresh('Said'))}\n`,
      }),
  },
  undo: {
    kinds: ITEMS,
    run: ({ s, key, workspace }) =>
      s.send('DELETE', `${WORKSPACES}/${workspace}/changes`, { page: key }),
  },
}

/** Asks to undo a change of Main's; an import of files is undone at once, as `crombolo site revert` does. */
export const undoneIn = (s: OperationsSite, change: string) =>
  IMPORTS.get(s)?.has(change) ? importReverted(s, change) : reverted(s, change)

/** The imports made of each site, which are undone by a command of their own. */
const IMPORTS = new WeakMap<OperationsSite, Set<string>>()

/** The bundle's id, the same each time it is imported. */
export const FILES_BUNDLE = '1f0c5a52-1082-4c7e-8d55-3b1f6a0e9c44'

/** An import of files that is killed before they are in, undone, and looked for by the next start (story 1322). */
async function cutShortAndUndone(s: OperationsSite): Promise<Response> {
  const over = atStopPoints((at) => {
    if (at === 'import:committed') throw new Error('killed')
  })
  await filesImported(s)
    .catch((error) => {
      if (error.message !== 'killed') throw error
    })
    .finally(over)
  const [left] = await importsToFinish(s.db)
  if (!left) throw new Error('It left nothing to finish.')
  IMPORTS.set(s, (IMPORTS.get(s) ?? new Set()).add(left.run))
  const undone = await undoneIn(s, left.run)
  const finished = await finishImports(s.db, s.h.server.config)
  if (finished.length > 0) throw new Error('An import that was undone was finished.')
  return undone
}

/** Imports a site file that writes the stylesheet, and a component the site hasn't got. */
export async function filesImported(s: OperationsSite): Promise<Response> {
  const { db, config } = s.h.server
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-imported-files-'))
  try {
    const { set } = await exportBundle(db, {
      roots: [],
      asGiven: [],
      descendants: false,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    const files = [
      { path: 'styles/site.css', text: 'body { color: blue }\n' },
      { path: 'components/parts/imported.tsx', text: 'export default () => <p>Imported</p>\n' },
    ]
    const its = { ...set, manifest: { ...set.manifest, id: FILES_BUNDLE } }
    for (const file of writeBundlePackage(writeBundle(its, undefined, files), {
      name: '@acme/files',
      version: '1.0.0',
      id: 'acme-files',
      label: 'Files',
      peerRange: `^${VERSION}`,
      bundleType: 'site',
      private: true,
    })) {
      const path = join(dir, file.path)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, file.bytes ?? (file.text as string))
    }
    const { runId, problems } = await installBundleContent(
      db,
      config,
      {
        bundle: dir,
        installCode: true,
        replaceFiles: true,
        backupTaken: true,
        firstContent: true,
      },
      { vouchedBy: 'site' },
    )
    if (!runId) return Response.json({ message: problems.join(' ') }, { status: 409 })
    IMPORTS.set(s, (IMPORTS.get(s) ?? new Set()).add(runId))
    return Response.json({})
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function filled(s: OperationsSite) {
  const keys = new Map<string, string>()
  for (const language of [{ ...german, isoCode: DA, name: 'Danish' }, german])
    await s.ok('POST', '/language', { ...language, fallbackIsoCode: null })
  await s.ok('POST', '/member-group', { name: 'Friends' })
  const make = async (kind: Kind, name: string, parent: string | null = null, live = [EN, DA]) => {
    const key = s.keyOf(await s.ok('POST', `/${kind}`, await bodyOf(s, kind, name, parent)))
    keys.set(name, key)
    if (kind !== 'media') await s.ok('PUT', `/${kind}/${key}/publish`, schedules(live))
    return key
  }
  await make('document', 'Sign in')
  const home = await make('document', 'Home')
  const about = await make('document', 'About', home)
  await make('document', 'Section')
  await make('document', 'Old', home, [EN])
  const album = await make('media', 'Album')
  await make('media', 'Inner', album)
  const photo = await picture(s, 'Photo', null)
  keys.set('Photo', photo)
  const uses = await make('document', 'Uses')
  const now = await s.read<Read>(`/document/${uses}`)
  for (const [alias, says] of Object.entries(picks(about, photo))) sets(now, alias, null, says)
  await s.ok('PUT', `/document/${uses}`, now)
  await s.ok('PUT', `/document/${uses}/publish`, schedules([EN, DA]))
  const shelf = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id: shelf, name: 'Shelf', parent: null })
  keys.set('Shelf', shelf)
  await make('element', 'Saying')
  const type = await aliasIn(s, 'rare')
  const rare = s.keyOf(
    await s.ok('POST', '/element', {
      documentType: { id: type },
      parent: null,
      values: [value('title', null, 'Rare'), value('extra', null, 'Extra')],
      variants: [named(null, 'Rare')],
    }),
  )
  await s.ok('PUT', `/element/${rare}/publish`, schedules([null]))
  keys.set('Rare', rare).set('the rare type', type)
  keys.set('the varied type', await aliasIn(s, 'varied')).set('German', 'de-DE')
  keys.set('the stylesheet', `/stylesheet/${encodeURIComponent('/site.css')}`)
  for (const name of ['Greeting', 'Bye']) {
    const translations = [EN, DA].map((isoCode) => ({ isoCode, translation: `${name} ${isoCode}` }))
    const parent = name === 'Bye' ? { id: keys.get('Greeting') } : null
    keys.set(name, s.keyOf(await s.ok('POST', '/dictionary', { name, parent, translations })))
  }
  await closeChanges(s)
  return keys
}

export const startOn = (dialect?: DialectName) =>
  savedStart(`mixed on ${dialect}`, async () => {
    const s = await operationsSite({
      config: CONFIG,
      files: FILES,
      ...(dialect ? { dialect } : {}),
    })
    const writes = writesOf(s)
    const keys = await filled(s)
    return { s, more: { keys, writes: [...writes] as Written[] } }
  })

/** The two languages under each other's ids, as a site that made them the other way round has them. */
async function languagesSwapped(s: OperationsSite) {
  const rows = await s.db.q
    .selectFrom('language')
    .select(['id', 'iso_code', 'culture_name', 'is_default', 'is_mandatory'])
    .execute()
  const [en, da] = [EN, DA].map((iso) => rows.find((row) => row.iso_code === iso))
  if (!en || !da) throw new Error('The site has not got both languages.')
  const set = (id: number, { id: _, ...values }: Partial<typeof en>) =>
    s.db.q.updateTable('language').set(values).where('id', '=', id).execute()
  await set(en.id, { iso_code: 'xx' })
  await set(da.id, en)
  await set(en.id, da)
  s.h.server.cache.invalidate()
}

const beside = (
  s: OperationsSite,
  keys: ReadonlyMap<string, string>,
  writes: readonly Written[],
  labels: Labels,
  dialect?: DialectName,
) =>
  secondSite(
    s,
    {
      name: 'mixed',
      from: s,
      writes,
      files: FILES,
      // Swapped while it has no content, as what is stored names a language by its id.
      languages: languagesSwapped,
      async after(there) {
        const own = await bodyOf(there, 'document', 'Its own', null)
        for (const [alias, says] of Object.entries(
          picks(keys.get('About') as string, keys.get('Photo') as string),
        ))
          own.values.push(value(alias, null, says))
        const key = there.keyOf(await there.ok('POST', '/document', own))
        await there.ok('PUT', `/document/${key}/move-to-recycle-bin`)
        const rare = there.keyOf(
          await there.ok('POST', '/element', {
            documentType: { id: await aliasIn(there, 'rare') },
            parent: null,
            values: [value('title', null, 'Its own rare')],
            variants: [named(null, 'Its own rare')],
          }),
        )
        await there.ok('PUT', `/element/${rare}/move-to-recycle-bin`)
      },
    },
    labels,
    dialect,
  )

/** Five to ten steps, most on what an earlier one was done to. */
export function mixedSteps(next: () => number, places: readonly SequencePlace[]): Planned[] {
  const one = <T>(of: readonly T[]) => of[Math.floor(next() * of.length)] as T
  type Thing = { on: NonNullable<Planned['on']>; kind: MixedKind; place: SequencePlace }
  const things: Thing[] = Object.entries(MIXED_THINGS).map(([on, kind]) => ({
    on,
    kind,
    place: 'published',
  }))
  const touched: Thing[] = []
  const steps: Planned[] = []
  const undone = new Set<number>()
  const length = 5 + Math.floor(next() * 6)
  while (steps.length < length) {
    const id = steps.length + 1
    const place = one([...places, 'one workspace', 'one workspace'] as const)
    const inWorkspace = place !== 'published'
    if (inWorkspace && steps.some((s) => s.place === place) && next() < 0.15) {
      steps.push({ id, place, operation: 'go live' })
      for (const thing of things) if (thing.place === place) thing.place = 'published'
      continue
    }
    if (!inWorkspace && next() < 0.15) {
      const can = steps.filter(
        (s) =>
          !undone.has(s.id) &&
          s.operation !== 'undo' &&
          (s.operation === 'go live' || s.place === 'published'),
      )
      if (can.length === 0) continue
      const { id: undoes } = one(can)
      undone.add(undoes)
      steps.push({ id, place, operation: 'undo', undoes })
      continue
    }
    const found = (thing: Thing) => thing.place === 'published' || thing.place === place
    const near = touched.filter(found)
    const to = near.length > 0 && next() < 0.6 ? one(near) : one(things.filter(found))
    const can = Object.entries(MIXED_OPERATIONS).filter(
      ([name, { kinds, only }]) =>
        kinds.includes(to.kind) &&
        (!only || (only === 'published') !== inWorkspace) &&
        (name !== 'undo' || inWorkspace),
    )
    const [operation, { makes }] = one(can)
    steps.push({ id, place, operation, on: to.on })
    if (!touched.includes(to)) touched.push(to)
    if (!makes) continue
    const made: Thing = {
      on: { madeBy: id },
      kind: to.kind === 'type' ? 'element' : to.kind,
      place,
    }
    things.push(made)
    touched.push(made)
  }
  return steps
}

/** Does the steps, each change of Main's taken on the second site, and says where the two part. */
export async function playedMixed(
  steps: readonly Planned[],
  {
    between,
    alone,
    ahead,
    once,
    until,
    asked,
  }: {
    between?: readonly [DialectName, DialectName] | undefined
    alone: boolean
    ahead: boolean
    once: boolean
    until: boolean
    asked: boolean
  },
): Promise<{ steps: string[]; faults: Fault[] }> {
  const { saved, more } = await startOn(between?.[0])
  const on = between ? { dialect: between[0] } : {}
  const s = await operationsSite({ from: saved, config: CONFIG, ...on })
  const labels = new Map([...more.keys].map(([name, key]) => [key, name]))
  const writes = writesOf(s)
  const second = alone ? undefined : await beside(s, more.keys, more.writes, labels, between?.[1])
  const down = until ? untils() : undefined
  const said: string[] = []
  const faults: Fault[] = []
  const open = new Map<string, string>()
  /** The workspaces since whose opening Main has changed. */
  const late = new Set<string>()
  const done = new Map<number, { made?: string; kind?: MixedKind; changes: string[] }>()
  /** The undos that wait to be published, by the step each undoes. */
  const undos = new Map<number, { change: string; asked: number }>()

  /** Does it in Main, and has the second site take what that made. */
  const inMain = async (act: () => Promise<Response>): Promise<[Response, string[]]> => {
    const before = new Set(await changesOf(s))
    writes.length = 0
    const answer = await act()
    await closeChanges(s)
    if (answer.ok) for (const place of open.keys()) late.add(place)
    const changes = (await changesOf(s)).filter((each) => !before.has(each)).reverse()
    return [answer, changes]
  }
  const follow = async (changes: readonly string[]) => {
    if (!second) return
    faults.push(...(await second.follow({ changes, writes })))
    said.push(...second.steps.splice(0))
  }
  const tell = async (says: string, answer: Response) => {
    const text = answer.ok ? '' : await answer.text()
    said.push(`${says}: ${answer.ok ? 'done' : `refused: ${text}`}`)
    if (answer.status >= 500) faults.push(...breaks('server error', [`${answer.status} ${text}`]))
    return answer.ok
  }

  const goLive = async (place: string): Promise<string[]> => {
    const workspace = open.get(place)
    if (!workspace) return []
    const at = `${WORKSPACES}/${workspace}`
    type Preview = {
      findings: Array<{ id: string }>
      conflicts: Array<{ key: string; field: string }>
      toAccept?: Array<{ accept: string }>
    }
    const view = async () => (await (await s.send('GET', `${at}/publish`)).json()) as Preview
    let plan = await view()
    for (const { key, field } of plan.conflicts)
      await (
        await s.send('POST', `${at}/conflicts`, { page: key, answers: { [field]: 'mine' } })
      ).text()
    if (plan.conflicts.length > 0) plan = await view()
    const accept = [
      ...ACCEPT,
      ...plan.findings.map((f) => f.id),
      ...(plan.toAccept ?? []).map((a) => a.accept),
    ]
    if (once) await asOnlyAChange(s.h, workspace)
    if (ahead && !late.has(place)) await second?.takeOpen(workspace)
    const requested = asked ? await askedFirst(s, workspace) : undefined
    if (requested) {
      said.push(`${place}, ${requested.says}`)
      faults.push(...breaks('meant', requested.faults))
    }
    const comes = await withUntil(s, workspace, down)
    const [answer, changes] = await inMain(() =>
      s.send('POST', `${at}/publish`, { accept, ...comes.body }),
    )
    if (!(await tell(`${place}, publish`, answer))) {
      if (requested?.asked) await askedBack(s, workspace)
      if (once) await editedInWorkspace(s.h, workspace)
      if (second && ahead) second.parted = true
      return []
    }
    comes.done()
    open.delete(place)
    late.delete(place)
    await follow(changes)
    return changes
  }

  const doStep = async ({ id, place, operation, on, undoes }: Planned) => {
    const says = `${place}, ${operation}`
    if (operation === DAYS_PASS) {
      const stays = await keptByWork(s)
      const [, changes] = await inMain(async () => {
        faults.push(...breaks('refused', await daysPass(s, stays)))
        return Response.json({})
      })
      said.push(says)
      await follow(changes)
      if (second && !second.parted && stays.size === 0 && faults.length === 0) {
        faults.push(...breaks('refused', await daysPass(second.s)))
        await follow([])
      }
      return
    }
    if (operation === 'go live') {
      done.set(id, { changes: await goLive(place) })
      return
    }
    if (undoes !== undefined) {
      const [change] = done.get(undoes)?.changes ?? []
      if (!change) return void said.push(`${says}: there is nothing to undo`)
      if (operation !== PUBLISH_UNDO) {
        const [answer, changes] = await inMain(() => undoneIn(s, change))
        if (!(await tell(says, answer))) return
        const waits = await waitingUndo(answer)
        // Nothing of Main's is changed yet, which the second site is held to.
        await follow(changes)
        if (!waits) return void done.set(id, { changes })
        if (changes.length > 0)
          faults.push(...breaks('quiet', ['an undo is in a change before it is published']))
        undos.set(undoes, { change: waits, asked: id })
        if (operation === LEAVE_UNDO) return
      }
      const waits = undos.get(undoes)
      if (!waits) return void said.push(`${says}: no undo of it waits`)
      undos.delete(undoes)
      const [answer, changes] = await inMain(() => waitingPublished(s, waits.change))
      if (!(await tell(`${place}, publish the undo`, answer)))
        return void (await (await s.send('DELETE', `${WORKSPACES}/${waits.change}`)).text())
      done.set(id, { changes })
      done.set(waits.asked, { changes })
      await follow(changes)
      return
    }
    const own = typeof on === 'object' ? done.get(on.madeBy) : undefined
    const key = typeof on === 'string' ? more.keys.get(on) : own?.made
    const kind = typeof on === 'string' ? MIXED_THINGS[on] : own?.kind
    if (!key || !kind) return void said.push(`${says}: what it is done to was never made`)
    const doing = MIXED_OPERATIONS[operation] as MixedOperation
    const inWorkspace = place !== 'published'
    if (inWorkspace && !open.has(place)) open.set(place, await s.opened(place))
    const workspace = open.get(place)
    let made: string | undefined
    const act = async () => {
      const result = await doing.run({
        s,
        key,
        kind,
        keys: more.keys,
        ...(workspace ? { workspace } : {}),
      })
      if (result instanceof Response) return result
      made = result.made
      return result.answer
    }
    const name = `${says} ${labels.get(key) ?? key}`
    if (inWorkspace) {
      if (await tell(name, await act())) done.set(id, { changes: [] })
    } else {
      const [answer, changes] = await inMain(act)
      if (!(await tell(name, answer))) return
      done.set(id, { changes })
      if (made) labels.set(made, `what step ${id} made`)
      await follow(changes)
    }
    if (made) {
      labels.set(made, `what step ${id} made`)
      const its = kind === 'type' ? 'element' : kind
      done.set(id, { ...(done.get(id) as { changes: string[] }), made, kind: its })
    }
  }

  try {
    const over = () => faults.length > 0 || second?.parted === true
    for (const each of steps) {
      await doStep(each)
      if (over()) break
    }
    for (const place of [...open.keys()]) if (!over()) await goLive(place)
    if (down && !over()) {
      const [, changes] = await inMain(async () => {
        faults.push(...breaks('refused', await timeComes(s, down)))
        return Response.json({})
      })
      said.push(`the time to unpublish comes: ${down.up.length} put up`)
      await follow(changes)
    }
  } finally {
    for (const each of [s, second?.s])
      if (each)
        await expectUndamaged(each.h).catch((error: Error) => {
          // Each may take away what is still used there, once told: the rest is damage.
          const [, ...damage] = error.message.split('\n')
          const rest = damage.filter((says) => !/reference-gone: /.test(says))
          if (damage.length > 0 && rest.length === 0) return
          const where = each === s ? '' : 'on the other site: '
          faults.push(...breaks('damage', [`${where}${rest.join('; ') || error.message}`]))
        })
    faults.push(...breaks('server error', await settleAnswers()))
    for (const each of [s, second]) await each?.close().catch(() => {})
  }
  const plain = (says: string) => {
    let out = says
    for (const [key, label] of labels) out = out.replaceAll(key, `<${label}>`)
    return out.trim()
  }
  return { steps: said, faults: faults.map(({ rule, says }) => ({ rule, says: plain(says) })) }
}
