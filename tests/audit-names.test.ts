/** Story 1276: an entry of the audit log names what it is about, wherever that was made. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { typeTemplateKey } from '@crombolo/core'
import { AuditLog } from '@crombolo/data'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(60_000)
closeSites()

const type = (name: string, alias: string, more: Record<string, unknown> = {}) => ({
  alias,
  name,
  icon: 'icon-document',
  description: null,
  allowedAsRoot: true,
  variesByCulture: false,
  variesBySegment: false,
  isElement: false,
  collection: null,
  properties: [],
  containers: [],
  compositions: [],
  parent: null,
  ...more,
})
const PAGE_TYPE = {
  allowedInLibrary: false,
  cleanup: {
    preventCleanup: false,
    keepAllVersionsNewerThanDays: null,
    keepLatestVersionPerDayForDays: null,
  },
  allowedDocumentTypes: [],
  allowedTemplates: [],
  defaultTemplate: null,
}

interface Made {
  entity: string
  path: string
  /** What is sent to make it or save it, by its name. */
  body: (name: string) => Record<string, unknown>
  key?: string
}

const DEFINITIONS: Made[] = [
  {
    entity: 'DocumentType',
    path: 'document-type',
    body: (name) => type(name, 'offer', PAGE_TYPE),
  },
  {
    entity: 'MediaType',
    path: 'media-type',
    body: (name) => type(name, 'poster', { allowedMediaTypes: [] }),
  },
  {
    entity: 'DataType',
    path: 'data-type',
    body: (name) => ({
      name,
      editorAlias: 'Umbraco.TextArea',
      editorUiAlias: 'Umb.PropertyEditorUi.TextArea',
      values: [],
      parent: null,
    }),
  },
  {
    entity: 'DictionaryItem',
    path: 'dictionary',
    body: (name) => ({
      name,
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Hello' }],
    }),
  },
  {
    entity: 'Language',
    path: 'language',
    key: 'da-DK',
    body: (name) => ({
      isoCode: 'da-DK',
      name,
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    }),
  },
]

const CONTENT = [
  ['document', 'Document'],
  ['media', 'Media'],
  ['element', 'Element'],
  ['document-blueprint', 'DocumentBlueprint'],
] as const

async function site(options: { onDisk?: boolean } = {}) {
  const s = await workspaceSite({}, options)
  const log = new AuditLog(s.h.server.db)
  const names = async (entityKey: string, entity: string) =>
    (await log.query({ entityKey, ascending: true }, { skip: 0, take: 100 })).items
      .filter((entry) => entry.entityType === entity)
      .map((entry) => [entry.action, entry.entityName])
  /** Every entry of a key: what was done, to what kind of thing, by what name. */
  const said = async (entityKey: string) =>
    (await log.query({ entityKey, ascending: true }, { skip: 0, take: 100 })).items.map((entry) => [
      entry.action,
      entry.entityType,
      entry.entityName,
    ])
  const ok = async (...asked: Parameters<typeof s.send>) => {
    const answer = await s.send(...asked)
    expect(answer.status, `${asked[1]} ${asked[2]}: ${await answer.clone().text()}`).toBeLessThan(
      300,
    )
    return answer
  }
  return { ...s, names, said, ok }
}

describe(`an entry names what it is about (${dialectUnderTest})`, () => {
  for (const each of DEFINITIONS)
    test(`a ${each.entity} made, renamed and deleted in a workspace`, async () => {
      const { h, names, ok, workspace } = await site()
      const where = await workspace('Spring')
      const answer = await ok(h, 'POST', `${V1}/${each.path}`, each.body('Spring one'), where)
      const key = each.key ?? (answer.headers.get('umb-generated-resource') as string)
      await ok(h, 'PUT', `${V1}/${each.path}/${key}`, each.body('Summer one'), where)
      await ok(h, 'DELETE', `${V1}/${each.path}/${key}`, undefined, where)
      expect(await names(key, each.entity)).toEqual([
        ['Create', 'Spring one'],
        ['Save', 'Summer one'],
        ['Delete', 'Summer one'],
      ])
    })

  test('one Main has, renamed in a workspace, has the name it was given there', async () => {
    const { h, names, ok, workspace, typeKey } = await site()
    const key = await typeKey('promo')
    const where = await workspace('Spring')
    const now = (await (
      await ok(h, 'GET', `${V1}/document-type/${key}`, undefined, where)
    ).json()) as Record<string, unknown>
    await ok(h, 'PUT', `${V1}/document-type/${key}`, { ...now, name: 'Banner' }, where)
    expect(await names(key, 'DocumentType')).toEqual([['Save', 'Banner']])
  })

  for (const place of ['a workspace', 'Main'])
    test(`a page type’s template, made and saved in ${place}`, async () => {
      const { h, names, ok, workspace } = await site()
      const where = place === 'Main' ? undefined : await workspace('Spring')
      const page = await ok(
        h,
        'POST',
        `${V1}/document-type`,
        type('Offer', 'offer', PAGE_TYPE),
        where,
      )
      const key = typeTemplateKey(page.headers.get('umb-generated-resource') as string)
      const template = { name: 'Offer', alias: 'offer', content: 'export default () => <main />\n' }
      await ok(h, 'POST', `${V1}/template`, template, where)
      await ok(
        h,
        'PUT',
        `${V1}/template/${key}`,
        { ...template, content: 'export default () => <p />\n' },
        where,
      )
      await ok(h, 'DELETE', `${V1}/template/${key}`, undefined, where)
      expect(await names(key, 'Template')).toEqual([
        ['Create', 'Offer'],
        ['Save', 'Offer'],
        ['Delete', 'Offer'],
      ])
    })

  for (const [kind, entity] of CONTENT)
    test(`a ${entity} made in a workspace, published, renamed and deleted in another`, async () => {
      const { h, send, ok, make, said, workspace } = await site()
      const first = await workspace('Spring')
      const key = await make(kind, 'Spring one', null, first)
      await ok(h, 'POST', `${WORKSPACES}/${first}/publish`, {})
      const made = await said(key)
      expect(made.length).toBeGreaterThan(1)
      for (const entry of made) expect(entry.slice(1)).toEqual([entity, 'Spring one'])

      const second = await workspace('Summer')
      const now = (await (
        await ok(h, 'GET', `${V1}/${kind}/${key}`, undefined, second)
      ).json()) as Record<string, unknown>
      await ok(
        h,
        'PUT',
        `${V1}/${kind}/${key}`,
        { ...now, variants: [{ culture: null, segment: null, name: 'Summer one' }] },
        second,
      )
      await ok(h, 'POST', `${WORKSPACES}/${second}/publish`, {})
      const renamed = (await said(key)).slice(made.length)
      expect(renamed.length).toBeGreaterThan(1)
      for (const entry of renamed) expect(entry.slice(1)).toEqual([entity, 'Summer one'])

      const third = await workspace('Autumn')
      const gone =
        kind === 'document-blueprint'
          ? await send(h, 'DELETE', `${V1}/${kind}/${key}`, undefined, third)
          : await send(h, 'PUT', `${V1}/${kind}/${key}/move-to-recycle-bin`, {}, third)
      expect(gone.status, await gone.clone().text()).toBe(200)
      await ok(h, 'POST', `${WORKSPACES}/${third}/publish`, { accept: ['page-deleted'] })
      const deleted = (await said(key)).slice(made.length + renamed.length)
      expect(deleted.length).toBeGreaterThan(1)
      for (const entry of deleted) expect(entry.slice(1)).toEqual([entity, 'Summer one'])
    })

  for (const [kind, entity] of CONTENT)
    test(`a ${entity} under one key in two workspaces has in each entry the name it had there`, async () => {
      const { h, ok, make, said, workspace } = await site()
      const [summer, spring] = [await workspace('Summer'), await workspace('Spring')]
      const key = crypto.randomUUID()
      // Summer's comes first, so that a look by the key alone finds it first.
      await make(kind, 'Summer one', null, summer, key)
      await make(kind, 'Spring one', null, spring, key)
      const made = (await said(key)).map((entry) => entry.slice(1))
      expect(made).toEqual([
        [entity, 'Summer one'],
        [entity, 'Spring one'],
      ])
      await ok(h, 'POST', `${WORKSPACES}/${spring}/publish`, {})
      const published = (await said(key)).slice(made.length)
      expect(published.length).toBeGreaterThan(0)
      for (const entry of published) expect(entry.slice(1)).toEqual([entity, 'Spring one'])

      const [third, fourth] = [await workspace('Autumn'), await workspace('Winter')]
      const now = (await (await ok(h, 'GET', `${V1}/${kind}/${key}`, undefined, third)).json()) as {
        [field: string]: unknown
      }
      const rename = (name: string, where: string) =>
        ok(
          h,
          'PUT',
          `${V1}/${kind}/${key}`,
          { ...now, variants: [{ culture: null, segment: null, name }] },
          where,
        )
      await rename('Winter one', fourth)
      await rename('Autumn one', third)
      const renamed = (await said(key)).slice(made.length + published.length)
      expect(renamed.map((entry) => entry.slice(1))).toEqual([
        [entity, 'Winter one'],
        [entity, 'Autumn one'],
      ])
      await ok(h, 'POST', `${WORKSPACES}/${third}/publish`, {})
      const last = (await said(key)).slice(made.length + published.length + renamed.length)
      expect(last.length).toBeGreaterThan(0)
      for (const entry of last) expect(entry.slice(1)).toEqual([entity, 'Autumn one'])
    })

  test('a Library folder under one key in two workspaces is named by the one it was changed in', async () => {
    const { h, ok, said, workspace } = await site()
    const [summer, spring] = [await workspace('Summer'), await workspace('Spring')]
    const id = crypto.randomUUID()
    for (const [name, where] of [
      ['Summer folder', summer],
      ['Spring folder', spring],
    ] as const)
      await ok(h, 'POST', `${V1}/element/folder`, { id, name, parent: null }, where)
    await ok(h, 'PUT', `${V1}/element/folder/${id}`, { name: 'Spring offers' }, spring)
    expect((await said(id)).map((entry) => entry[2])).toEqual([
      'Summer folder',
      'Spring folder',
      'Spring offers',
    ])
    await ok(h, 'POST', `${WORKSPACES}/${spring}/publish`, {})
    const published = (await said(id)).slice(3)
    for (const entry of published) expect(entry[2]).toBe('Spring offers')
  })

  test('a Library folder is a folder in every entry, deleted for good too', async () => {
    const { h, ok, folder, said } = await site()
    const key = await folder('element', 'Banners')
    await ok(h, 'PUT', `${V1}/element/folder/${key}/move-to-recycle-bin`, {})
    await ok(h, 'DELETE', `${V1}/recycle-bin/element/folder/${key}`)
    const entries = await said(key)
    expect(entries.map(([action]) => action)).toEqual(['Create', 'Trash', 'Delete'])
    for (const entry of entries) expect(entry.slice(1)).toEqual(['ElementFolder', 'Banners'])
  })

  test('a publish names the workspace, and `crombolo audit list` shows each name', async () => {
    const { h, names, ok, workspace } = await site({ onDisk: true })
    const where = await workspace('Spring')
    const each = DEFINITIONS[2] as Made
    const answer = await ok(h, 'POST', `${V1}/data-type`, each.body('Big text'), where)
    const key = answer.headers.get('umb-generated-resource') as string
    await ok(h, 'POST', `${WORKSPACES}/${where}/publish`, {})
    expect(await names(where, 'Workspace')).toContainEqual(['Publish', 'Spring'])
    expect(await names(key, 'DataType')).toEqual([['Create', 'Big text']])
    if (dialectUnderTest === 'sqlite') {
      const { config } = h.server
      const run = await commandBeside(['audit', 'list', '--category', 'schema'], {
        cwd: config.siteDir,
        env: {
          ...process.env,
          CROMBOLO_DB_DIALECT: 'sqlite',
          CROMBOLO_SQLITE_FILE: config.sqliteFile,
        },
      })
      expect(run.code, run.err).toBe(0)
      expect(run.out + run.err).toContain('DataType "Big text"')
    }
  })
})
