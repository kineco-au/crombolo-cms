/** Story 1165: media published from a workspace is as published at once on the server that did it, and is logged as media. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

let s: OperationsSite
afterEach(async () => {
  await s?.close()
})

const named = (name: string, values: unknown[] = []) => ({
  values,
  variants: [{ culture: null, segment: null, name }],
})

/** A picture's fields, its file sent ahead. */
async function picture(name: string) {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', id)
  const bytes = await Bun.file(join(import.meta.dir, 'fixtures', 'pixel.png')).bytes()
  form.set('File', new File([bytes], `${name}.png`))
  const sent = await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  expect(sent.status).toBe(201)
  const value = { src: '', temporaryFileId: id, crops: [], focalPoint: null }
  return named(name, [{ alias: 'umbracoFile', culture: null, segment: null, value }])
}

const makes = async (parent: string | null, name: string, workspace?: string) => {
  const mediaType = { id: SYSTEM_MEDIA_TYPE_KEYS.Image }
  const at = parent ? { id: parent } : null
  const body = { mediaType, parent: at, ...(await picture(name)) }
  return s.keyOf(await s.ok('POST', '/media', body, workspace))
}

const shown = async (key: string) => {
  const item = await s.h.server.cache.media?.byKey(key)
  return item && { name: item.name, url: item.url }
}

describe(`media published from a workspace (${dialectUnderTest}, story 1165)`, () => {
  test('what was renamed, replaced, moved, deleted or made is served as published at once', async () => {
    s = await operationsSite()
    const from = await s.make('media', 'From')
    const to = await s.make('media', 'To')
    const binned = await s.make('media', 'Binned')
    const inner = await s.make('media', 'Inner', from)
    const renamed = await makes(null, 'Renamed')
    const replaced = await makes(null, 'Replaced')
    const below = await makes(inner, 'Below')
    const gone = await makes(null, 'Gone')
    const goneBelow = await makes(binned, 'Gone below')
    const old = await shown(replaced)
    for (const key of [renamed, below, gone, goneBelow, inner])
      expect(await shown(key)).toBeDefined()
    const pathOf = async (key: string) => (await s.h.server.cache.media?.item(key))?.path
    const wasAt = await pathOf(below)

    const w = await s.opened()
    await s.ok(
      'PUT',
      `/media/${renamed}`,
      named('Harbour', (await s.read<{ values: unknown[] }>(`/media/${renamed}`)).values),
      w,
    )
    await s.ok('PUT', `/media/${replaced}`, await picture('Another'), w)
    await s.ok('PUT', `/media/${inner}/move`, { target: { id: to } }, w)
    await s.ok('PUT', `/media/${gone}/move-to-recycle-bin`, undefined, w)
    await s.ok('PUT', `/media/${binned}/move-to-recycle-bin`, undefined, w)
    const made = await makes(null, 'Made', w)
    expect(await shown(made)).toBeUndefined()
    await s.publishing(w)

    const now = {
      renamed: (await shown(renamed))?.name,
      replaced: (await shown(replaced))?.url !== old?.url,
      moved: (await pathOf(below)) !== wasAt,
      gone: await shown(gone),
      goneBelow: await shown(goneBelow),
      made: (await shown(made))?.name,
    }
    expect(now).toEqual({
      renamed: 'Harbour',
      replaced: true,
      moved: true,
      gone: undefined,
      goneBelow: undefined,
      made: 'Made',
    })
  })

  test('the audit log has each item by its own kind, and a page’s history nothing of them', async () => {
    s = await operationsSite()
    const folder = await s.make('media', 'Folder')
    for (const kind of ['document', 'media', 'element'] as const) {
      const [changed, moved, binned] = [
        await s.make(kind, 'Changed'),
        await s.make(kind, 'Moved'),
        await s.make(kind, 'Binned'),
      ]
      const page = kind === 'document' ? await s.make(kind, 'Parent') : folder
      const before = await s.db.q
        .selectFrom('audit_entry')
        .select('id')
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst()
      const w = await s.opened()
      await s.change(kind, changed, 'Changed again', w)
      if (kind !== 'element')
        await s.ok('PUT', `/${kind}/${moved}/move`, { target: { id: page } }, w)
      await s.ok('PUT', `/${kind}/${binned}/move-to-recycle-bin`, undefined, w)
      const made = await s.make(kind, 'Made', null, w)
      await s.publishing(w)
      const keys = [changed, moved, binned, made]
      const rows = await s.db.q
        .selectFrom('audit_entry')
        .select(['entity_type', 'category', 'action', 'entity_key'])
        .where('id', '>', Number(before?.id ?? 0))
        .where('entity_key', 'in', keys)
        .execute()
      const said = [...new Set(rows.map((r) => `${r.category} ${r.entity_type}`))]
      const type = { document: 'Document', media: 'Media', element: 'Element' }[kind]
      expect(said).toEqual([`${kind === 'media' ? 'media' : 'content'} ${type}`])
      expect(new Set(rows.map((r) => r.entity_key)).size).toBe(kind === 'element' ? 3 : 4)
      if (kind === 'document') continue
      for (const key of keys) {
        const log = await s.send('GET', `/document/${key}/audit-log`)
        const items = log.ok ? ((await log.json()) as { items: unknown[] }).items : []
        expect(items).toEqual([])
      }
    }
  })
})
