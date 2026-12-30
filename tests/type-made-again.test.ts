/** A type deleted and made again by its name in a workspace, and one undone with its items (story 1013). */

import { beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DataTypeRepository, WorkspaceRepository } from '@crombolo/data'
import { loadSchemaDirectory, runCheck, syncSchema } from '@crombolo/schema'
import { aboutMain } from './support/about-main.ts'
import { canConnect, dialectUnderTest } from './support/db.ts'
import { CHANGES, changesOf, closeChanges } from './support/operation-site.ts'
import { property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

interface Kind {
  path: string
  allowed: string
  element?: boolean
  dir: string
}
const KINDS = {
  page: { path: 'document-type', allowed: 'allowedDocumentTypes', dir: 'content-types' },
  block: {
    path: 'document-type',
    allowed: 'allowedDocumentTypes',
    dir: 'content-types',
    element: true,
  },
  media: { path: 'media-type', allowed: 'allowedMediaTypes', dir: 'media-types' },
} as const satisfies Record<string, Kind>
type Of = keyof typeof KINDS
const DATA = {
  editorAlias: 'Umbraco.TextBox',
  editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
  values: [],
  parent: null,
}

/** Runs on a site of its own, which is looked at for damage once the test has passed. */
const on = async (work: (s: OperationsSite) => Promise<void>) => {
  const s = await operationsSite()
  try {
    await work(s)
  } catch (error) {
    await s.close().catch(() => {})
    throw error
  }
  await s.close()
}

const bodyOf = (of: Of, alias: string, field: string) => {
  const { allowed, element = false }: Kind = KINDS[of]
  return {
    id: crypto.randomUUID(),
    alias,
    name: alias,
    description: null,
    icon: 'icon-document',
    allowedAsRoot: !element,
    variesByCulture: false,
    variesBySegment: false,
    isElement: element,
    allowedInLibrary: element,
    containers: [],
    compositions: [],
    properties: [property(field, field)],
    [allowed]: [],
    parent: null,
  }
}
const make = async (s: OperationsSite, of: Of, alias: string, field: string, workspace?: string) =>
  s.keyOf(await s.ok('POST', `/${KINDS[of].path}`, bodyOf(of, alias, field), workspace))
const remove = (s: OperationsSite, of: Of, key: string, workspace?: string) =>
  s.ok('DELETE', `/${KINDS[of].path}/${key}`, undefined, workspace)
const fieldsOf = async (s: OperationsSite, of: Of, key: string, workspace?: string) =>
  (
    await s.read<{ properties: Array<{ alias: string }> }>(`/${KINDS[of].path}/${key}`, workspace)
  ).properties.map((p) => p.alias)
/** Main's types of an alias, of any kind that are not deleted. */
const inMain = async (s: OperationsSite, alias: string) =>
  (
    await s.db.q
      .selectFrom('content_type')
      .select('alias')
      .where('alias', '=', alias)
      .where('workspace_id', 'is', null)
      .where('retired_at', 'is', null)
      .execute()
  ).length
const fileOf = (s: OperationsSite, of: Of, alias: string) =>
  join(s.h.server.config.componentsDir, KINDS[of].dir, `${alias}.type.ts`)
const pageOf = async (s: OperationsSite, type: string, field: string, more: object = {}) => {
  const name = s.fresh('Page')
  const values = [{ alias: field, culture: null, segment: null, value: `${name} text` }]
  const variants = [{ culture: null, segment: null, name }]
  const body = { documentType: { id: type }, parent: null, values, variants, ...more }
  return { body, name }
}

describe(`a type deleted and made again (${dialectUnderTest}, story 1013)`, () => {
  beforeAll(async () => {
    if (!(await canConnect())) throw new Error(`cannot connect to ${dialectUnderTest}`)
  })

  for (const of of Object.keys(KINDS) as Of[]) {
    test(`a ${of} type of Main's is made again in the workspace, and published`, () =>
      on(async (s) => {
        const first = await make(s, of, 'again', 'old')
        const work = await s.opened()
        for (const field of ['middle', 'fresh']) {
          await remove(s, of, (await listed(s, of, work)) ?? first, work)
          const made = await make(s, of, 'again', field, work)
          expect(await fieldsOf(s, of, made, work)).toEqual([field])
        }
        expect(await fieldsOf(s, of, first)).toEqual(['old'])
        await s.publishing(work)
        const now = (await listed(s, of)) as string
        expect(await fieldsOf(s, of, now)).toEqual(['fresh'])
        expect(await inMain(s, 'again')).toBe(1)
        expect(existsSync(fileOf(s, of, 'again'))).toBe(true)
      }))

    test(`a ${of} type the workspace made is made again there, and published`, () =>
      on(async (s) => {
        const work = await s.opened()
        await remove(s, of, await make(s, of, 'again', 'old', work), work)
        await make(s, of, 'again', 'fresh', work)
        await s.publishing(work)
        expect(await fieldsOf(s, of, (await listed(s, of)) as string)).toEqual(['fresh'])
      }))
  }

  for (const [from, to] of [
    ['page', 'media'],
    ['media', 'page'],
    ['page', 'block'],
  ] as const)
    test(`a ${from} type is made again as a ${to} type, and published`, () =>
      on(async (s) => {
        const first = await make(s, from, 'again', 'old')
        const work = await s.opened()
        await remove(s, from, first, work)
        const made = await make(s, to, 'again', 'fresh', work)
        expect(await fieldsOf(s, to, made, work)).toEqual(['fresh'])
        // Its rows are built again from its files, as Main's are when it is published.
        await make(s, 'page', 'another', 'field')
        await s.ok('POST', `${WORKSPACES}/${work}/update`, {})
        expect(await fieldsOf(s, to, made, work)).toEqual(['fresh'])
        await s.publishing(work)
        expect(await inMain(s, 'again')).toBe(1)
        expect(await fieldsOf(s, to, (await listed(s, to)) as string)).toEqual(['fresh'])
      }))

  test('a release that turns a media type into a page type is refused with a reason', () =>
    on(async (s) => {
      await make(s, 'media', 'again', 'old')
      const { schemaDir, componentsDir, nodeId } = s.h.server.config
      const text = readFileSync(fileOf(s, 'media', 'again'), 'utf8')
      rmSync(fileOf(s, 'media', 'again'))
      const page = text.replaceAll('mediaType', 'pageType').replace(/ {2}key: .*\n/, '')
      writeFileSync(fileOf(s, 'page', 'again'), page)
      const loaded = loadSchemaDirectory(schemaDir, { componentsDir })
      expect(loaded.problems).toEqual([])
      const node = { nodeId, version: '9.0.0', revision: '1' }
      const { outstanding } = await runCheck(s.db, loaded, node, { mode: 'production' })
      expect(outstanding.map((f) => f.message).join()).toContain(
        '"again" is a media type on the site and another kind of type in the files',
      )
      const synced = await syncSchema(s.db, loaded, node, { mode: 'development' })
      expect(synced.action).toBe('applied')
      expect(synced.retiredTypes).toEqual(['again'])
      expect(await listed(s, 'page')).toBeDefined()
    }))

  test('one whose page went with it is that type again, as it is in Main', () =>
    on(async (s) => {
      const type = await make(s, 'page', 'again', 'old')
      const { body } = await pageOf(s, type, 'old')
      const page = s.keyOf(await s.ok('POST', '/document', body))
      const work = await s.opened()
      await s.ok('PUT', `/document/${page}/move-to-recycle-bin`, undefined, work)
      await remove(s, 'page', type, work)
      // A page is in the bin of it, so it can't be a block type.
      await s.refused(
        'already in use',
        'POST',
        '/document-type',
        bodyOf('block', 'again', 'no'),
        work,
      )
      expect(await make(s, 'page', 'again', 'fresh', work)).toBe(type)
      await s.publishing(work)
      expect(await fieldsOf(s, 'page', type)).toEqual(['fresh'])
      await s.ok('PUT', `/recycle-bin/document/${page}/restore`, { target: null })
    }))

  test('a data type is made again by its name, used by a type, and published', () =>
    on(async (s) => {
      const data = { ...DATA, name: 'Words' }
      const first = s.keyOf(await s.ok('POST', '/data-type', data))
      const work = await s.opened()
      let made = first
      for (let i = 0; i < 2; i++) {
        await s.ok('DELETE', `/data-type/${made}`, undefined, work)
        made = s.keyOf(await s.ok('POST', '/data-type', data, work))
      }
      const body = bodyOf('page', 'worded', 'words')
      const words = { ...property('words', 'Words'), dataType: { id: made } }
      await s.ok('POST', '/document-type', { ...body, properties: [words] }, work)
      const id = (await new WorkspaceRepository(s.db).byKey(work))?.id as number
      const scope = { key: work, id }
      const there = new DataTypeRepository(s.db, { workspace: scope })
      expect((await there.byAlias('words'))?.key).toBe(made)
      await s.publishing(work)
      const types = new ContentTypeRepository(s.db)
      const used = (await types.byAlias('worded'))?.properties[0]?.dataTypeKey as string
      expect((await new DataTypeRepository(s.db).byAlias('words'))?.key).toBe(used)
    }))
})

/** The key of the type called `again`, as a place lists it. */
async function listed(s: OperationsSite, of: Of, workspace?: string) {
  const { items } = await s.read<{ items: Array<{ id: string; name: string }> }>(
    `/tree/${KINDS[of].path}/root?skip=0&take=100`,
    workspace,
  )
  return items.find(({ name }) => name === 'again')?.id
}

interface Preview {
  says: string[]
  items: Array<{ key: string; name: string; becomes: string }>
}

describe(`a change that made a type and pages of it, undone (${dialectUnderTest}, story 1013)`, () => {
  const rows = async (s: OperationsSite, keys: readonly string[]) =>
    (await s.db.q.selectFrom('node').select('trashed').where('unique_id', 'in', keys).execute())
      .length
  const served = async (s: OperationsSite, key: string) =>
    (await s.send('GET', `/document/${key}/published`)).status
  /** Publishes a workspace that made a type, a page of it and one below that, and one of another type beneath. */
  const published = async (s: OperationsSite, more = true) => {
    const work = await s.opened()
    const shape = bodyOf('page', 'brief', 'words')
    const beneath = [{ documentType: { id: shape.id }, sortOrder: 0 }]
    const type = s.keyOf(
      await s.ok('POST', '/document-type', { ...shape, allowedDocumentTypes: beneath }, work),
    )
    const add = async (of: string, field: string, parent: string | null) => {
      const { body } = await pageOf(s, of, field, { parent: parent ? { id: parent } : null })
      return s.keyOf(await s.ok('POST', '/document', body, work))
    }
    const top = await add(type, 'words', null)
    const below = await add(type, 'words', top)
    const other = await add(s.pageType, 'title', null)
    const blueprint = more
      ? s.keyOf(
          await s.ok('POST', '/document-blueprint', (await pageOf(s, type, 'words')).body, work),
        )
      : undefined
    await s.publishing(work)
    await closeChanges(s)
    return { type, top, below, other, blueprint, change: (await changesOf(s))[0] as string }
  }

  test('its pages go for good, as their type does, and the undo says so', () =>
    on(async (s) => {
      const { top, below, other, blueprint, change } = await published(s)
      const preview = await s.read<Preview>(`${CHANGES}/${change}/revert`)
      const becomes = new Map(preview.items.map((item) => [item.key, item.becomes]))
      expect(preview.says).toEqual([])
      expect([top, below, other].map((key) => becomes.get(key))).toEqual([
        'removed',
        'removed',
        'bin',
      ])
      await s.ok('POST', `${CHANGES}/${change}/revert`, {})
      expect(await inMain(s, 'brief')).toBe(0)
      expect(await rows(s, [top, below, blueprint as string])).toBe(0)
      expect(await rows(s, [other])).toBe(1)
    }))

  test('undoing that undo brings the type and its pages back, live as they were', () =>
    on(async (s) => {
      const { top, below, other, change } = await published(s, false)
      await s.ok('POST', `${CHANGES}/${change}/revert`, {})
      await closeChanges(s)
      const undo = (await changesOf(s))[0] as string
      expect(undo).not.toBe(change)
      await s.ok('POST', `${CHANGES}/${undo}/revert`, {})
      expect(await inMain(s, 'brief')).toBe(1)
      for (const key of [top, below, other]) expect(await served(s, key)).toBe(200)
    }))

  test('in a workspace the same undo is made whole or refused with a reason', () =>
    on(async (s) => {
      const { top, change } = await published(s)
      const answer = await s.send('POST', `${CHANGES}/${change}/revert`, { inWorkspace: true })
      const said = await answer.text()
      expect([200, 409]).toContain(answer.status)
      if (answer.status === 409) {
        expect(said).toContain('is used by')
        return
      }
      const { undoWorkspace } = JSON.parse(said) as { undoWorkspace: { key: string } }
      await s.publishing(undoWorkspace.key)
      expect(await rows(s, [top])).toBe(0)
      expect((await s.send('GET', WORKSPACES)).status).toBe(200)
    }))

  test('a type only renamed by the change keeps its pages, which go to the bin', () =>
    on(async (s) => {
      aboutMain('1119')
      const type = await make(s, 'page', 'early', 'words')
      await closeChanges(s)
      const model = await s.read(`/document-type/${type}`)
      await s.ok('PUT', `/document-type/${type}`, { ...model, alias: 'late' })
      const page = s.keyOf(await s.ok('POST', '/document', (await pageOf(s, type, 'words')).body))
      await closeChanges(s)
      await s.ok('POST', `${CHANGES}/${(await changesOf(s))[0]}/revert`, {})
      expect(await inMain(s, 'early')).toBe(1)
      expect(await rows(s, [page])).toBe(1)
      await s.ok('PUT', `/recycle-bin/document/${page}/restore`, { target: null })
    }))
})
