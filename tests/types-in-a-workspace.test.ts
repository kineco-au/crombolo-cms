/** Types and files in a workspace, changed as they could be in Main (story 1166). */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DataTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'
import {
  closeTypeSites,
  KINDS,
  madeKey,
  PAGE,
  type TypeSiteKind,
  typeSite,
} from './support/type-site.ts'

afterEach(closeTypeSites)

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const THERE = KINDS.filter(({ what }) => what !== 'member')

async function site(config: Parameters<typeof typeSite>[0] = {}) {
  const s = await typeSite(config)
  const said = async <T>(response: Response, status = 200) => {
    const text = await response.text()
    expect(response.status, text).toBe(status)
    return (text ? JSON.parse(text) : undefined) as T
  }
  const opens = async (name = 'One') =>
    (await said<{ key: string }>(await s.send('POST', WORKSPACES, { name }), 201)).key
  const plan = (key: string) => s.send('GET', `${WORKSPACES}/${key}/publish`)
  const publish = (key: string, accept: string[] = []) =>
    s.send('POST', `${WORKSPACES}/${key}/publish`, { accept })
  const read = async (kind: TypeSiteKind, key: string, workspace?: string) =>
    said<Record<string, unknown>>(await s.send('GET', `${kind.path}/${key}`, undefined, workspace))
  const statusOf = async (kind: TypeSiteKind, key: string, workspace?: string) =>
    (await s.send('GET', `${kind.path}/${key}`, undefined, workspace)).status
  return { ...s, said, opens, plan, publish, read, statusOf }
}
type Plan = {
  items: Array<{ id: string; accept: boolean; says: string }>
  refusals: string[]
}

describe(`a type an earlier release left with no file (${dialectUnderTest})`, () => {
  for (const kind of THERE) {
    test(`a ${kind.what} type is given an alias in a workspace, and has its file once published`, async () => {
      const s = await site()
      const { key, types } = await s.left(kind, 'has space')
      const w = await s.opens()
      const changed = { ...(await s.read(kind, key, w)), alias: 'mended', name: 'Mended' }
      await s.said(await s.send('PUT', `${kind.path}/${key}`, changed, w))
      expect(await s.read(kind, key, w)).toMatchObject({ alias: 'mended', name: 'Mended' })
      expect((await types.byKey(key))?.alias).toBe('has space')
      const { items } = await s.said<Plan>(await s.plan(w))
      await s.said(
        await s.publish(
          w,
          items.filter((i) => i.accept).map((i) => i.id),
        ),
      )
      expect(await types.byKey(key)).toMatchObject({ alias: 'mended', name: 'Mended' })
      expect(existsSync(join(s.root, kind.dir, 'mended.type.ts'))).toBe(true)
      expect(s.problems()).toEqual([])
    })

    test(`a ${kind.what} type is deleted in a workspace, and from Main as it is published`, async () => {
      const s = await site()
      const { key, types } = await s.left(kind, 'has space')
      const w = await s.opens()
      await s.said(await s.send('DELETE', `${kind.path}/${key}`, undefined, w))
      expect(await s.statusOf(kind, key, w)).toBe(404)
      expect(await s.statusOf(kind, key)).toBe(200)
      // Another type saved there builds the workspace's types again.
      await s.said(await s.make(kind, 'another', {}, w), 201)
      expect(await s.statusOf(kind, key, w)).toBe(404)
      const { items } = await s.said<Plan>(await s.plan(w))
      const goes = items.filter((i) => i.accept)
      expect(goes.map((i) => i.id)).toEqual(['type-retired:has space'])
      expect(goes[0]?.says).toContain('The type "Left" is removed')
      await s.said(await s.publish(w, ['type-retired:has space']))
      expect(await s.statusOf(kind, key)).toBe(404)
      expect((await types.all()).map((t) => t.alias)).not.toContain('has space')
      expect(s.problems()).toEqual([])
    })
  }

  test('one left alone stays, as other types are saved there and published', async () => {
    const s = await site()
    const { key } = await s.left(PAGE, 'has space')
    const w = await s.opens()
    await s.said(await s.make(PAGE, 'another', {}, w), 201)
    expect(await s.read(PAGE, key, w)).toMatchObject({ alias: 'has space' })
    await s.said(await s.publish(w))
    expect(await s.read(PAGE, key)).toMatchObject({ alias: 'has space' })
  })

  test('its deletion or its new alias taken back there, it is as Main has it', async () => {
    const s = await site()
    const { key } = await s.left(PAGE, 'has space')
    const w = await s.opens()
    const read = await s.read(PAGE, key, w)
    const changes = async () =>
      (
        await s.said<{ files: { writes: string[] } | null }>(
          await s.send('GET', `${WORKSPACES}/${w}`),
        )
      ).files?.writes ?? []
    for (const change of [
      () => s.send('DELETE', `document-type/${key}`, undefined, w),
      () => s.send('PUT', `document-type/${key}`, { ...read, alias: 'mended', name: 'Mended' }, w),
    ]) {
      await s.said(await change())
      const [file, ...others] = await changes()
      expect(others).toEqual([])
      const undone = await s.send('DELETE', `${WORKSPACES}/${w}/changes`, { path: file })
      expect((await s.said<{ undone: { name: string } }>(undone)).undone.name).toMatch(
        /^(Left|Mended)$/,
      )
      expect(await changes()).toEqual([])
      expect(await s.read(PAGE, key, w)).toEqual(read)
    }
  })

  test('one with a page is not deleted there, and stays with it as others are published', async () => {
    const s = await site()
    const { key } = await s.left(PAGE, 'has space')
    const page = crypto.randomUUID()
    const body = {
      id: page,
      documentType: { id: key },
      parent: null,
      template: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'A page' }],
    }
    await s.said(await s.send('POST', 'document', body), 201)
    const w = await s.opens()
    const refused = await s.send('DELETE', `document-type/${key}`, undefined, w)
    expect(refused.status).toBe(400)
    expect(await refused.text()).toContain('A page')
    await s.said(await s.make(PAGE, 'another', {}, w), 201)
    await s.said(await s.publish(w))
    expect(await s.read(PAGE, key)).toMatchObject({ alias: 'has space' })
    await s.said(await s.send('GET', `document/${page}`))
  })

  test('on a site with no files, a type is saved there and published', async () => {
    const s = await site({ schemaDir: join(process.cwd(), 'output', 'no-such-schema') })
    const { key, types } = await s.left(PAGE, 'long-kept')
    const w = await s.opens()
    await s.said(await s.make(PAGE, 'another', {}, w), 201)
    await s.said(await s.publish(w))
    expect((await types.byKey(key))?.alias).toBe('long-kept')
    expect(await types.byAlias('another')).toBeDefined()
  })
})

const property = (dataType: string | undefined) => ({
  id: crypto.randomUUID(),
  container: null,
  alias: 'body',
  name: 'Body',
  description: null,
  dataType: { id: dataType },
  variesByCulture: false,
  variesBySegment: false,
  sortOrder: 0,
  validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
  appearance: { labelOnTop: false },
})

describe(`a field given another data type there (${dialectUnderTest})`, () => {
  /** A type with a field, its field changed in a workspace. */
  const changed = async (used: 'unused' | 'used' | 'in the bin') => {
    const s = await site()
    const types = new DataTypeRepository(s.db)
    const [line, area] = [await types.byAlias('textstring'), await types.byAlias('textarea')]
    const key = madeKey(await s.make(PAGE, 'article', { properties: [property(line?.key)] }))
    if (used !== 'unused') {
      const id = crypto.randomUUID()
      const body = {
        id,
        documentType: { id: key },
        parent: null,
        template: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'A page' }],
      }
      await s.said(await s.send('POST', 'document', body), 201)
      if (used === 'in the bin')
        await s.said(await s.send('PUT', `document/${id}/move-to-recycle-bin`))
    }
    const version = () => /version: '([^']+)'/.exec(s.files()['schema/schema.ts'] as string)?.[1]
    const before = version()
    const w = await s.opens()
    const read = await s.read(PAGE, key, w)
    const properties = (read.properties as object[]).map((p) => ({
      ...p,
      dataType: { id: area?.key },
    }))
    await s.said(await s.send('PUT', `document-type/${key}`, { ...read, properties }, w))
    return { s, w, key, area, version, before }
  }

  test('is published with nothing to accept where nothing is made of the type, as a small change', async () => {
    const { s, w, key, area, version, before } = await changed('unused')
    const { items } = await s.said<Plan>(await s.plan(w))
    expect(items.filter((i) => i.accept)).toEqual([])
    await s.said(await s.publish(w))
    expect(await s.read(PAGE, key)).toMatchObject({ properties: [{ dataType: { id: area?.key } }] })
    expect(before?.split('.')[0]).toBe(version()?.split('.')[0] as string)
  })

  for (const used of ['used', 'in the bin'] as const)
    test(`is accepted by name where a page of the type is ${used === 'used' ? 'there' : used}`, async () => {
      const { s, w } = await changed(used)
      const { items } = await s.said<Plan>(await s.plan(w))
      expect(items.filter((i) => i.accept).map((i) => i.id)).toEqual([
        'property-editor-changed:article.body',
      ])
      expect((await s.publish(w)).status).toBe(409)
    })
})

describe(`what stands in a type’s way on disk (${dialectUnderTest})`, () => {
  for (const name of ['What?', 'C#', 'a%20b'])
    test(`a template in a folder called ${name} stops no publish`, async () => {
      const s = await site()
      writeFiles(s.root, {
        [`components/content-types/${name}/news.tsx`]:
          'export default function News() {\n  return <p>News</p>\n}\n',
      })
      const w = await s.opens()
      await s.said(await s.make(PAGE, 'other', {}, w), 201)
      await s.said(await s.publish(w))
      expect(existsSync(join(s.root, PAGE.dir, 'other.type.ts'))).toBe(true)
    })

  for (const kind of KINDS)
    test(`a folder where a ${kind.what} type's file goes is refused by name in Main`, async () => {
      const s = await site()
      const path = `${kind.dir}/moved.type.ts`
      mkdirSync(join(s.root, path), { recursive: true })
      const before = await s.kept()
      const refused = await s.make(kind, 'moved')
      expect(await s.kept()).toEqual(before)
      const said = await refused.text()
      expect(refused.status, said).toBe(400)
      expect(said).toContain(path)
      expect(said).toContain('is a folder')
    })

  for (const kind of THERE)
    test(`and as a workspace with a ${kind.what} type is published`, async () => {
      const s = await site()
      const path = `${kind.dir}/moved.type.ts`
      const w = await s.opens()
      await s.said(await s.make(kind, 'moved', {}, w), 201)
      mkdirSync(join(s.root, path), { recursive: true })
      const before = await s.kept()
      const { refusals } = await s.said<Plan>(await s.plan(w))
      expect(refusals.join()).toContain(path)
      expect(refusals.join()).toContain('is a folder')
      const refused = await s.publish(w)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain(path)
      expect(await s.kept()).toEqual(before)
    })

  test('a stylesheet made there in a folder that isn’t is made with it', async () => {
    const s = await site()
    const w = await s.opens()
    const body = { name: 'a.css', parent: { path: '/nowhere' }, content: 'a{}' }
    await s.said(await s.send('POST', `${V1}/stylesheet`, body, w), 201)
  })
})
