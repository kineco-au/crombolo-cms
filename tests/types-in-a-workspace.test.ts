/** Types and files in a workspace, changed as they could be in Main (story 1166). */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DataTypeRepository } from '@crombolo/data'
import { loadSchemaDirectory, runCheck } from '@crombolo/schema'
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
  /** What the publish says of the files, and what it asks to be accepted. */
  const plan = async (key: string) => {
    const { files, toAccept } = await said<{
      files: { writes: string[]; problems: string[] }
      toAccept: Array<{ id: string; says: string }>
    }>(await s.send('GET', `${WORKSPACES}/${key}/publish`))
    return { ...files, toAccept }
  }
  const publish = (key: string, accept: string[] = []) =>
    s.send('POST', `${WORKSPACES}/${key}/publish`, { accept })
  const read = async (kind: TypeSiteKind, key: string, workspace?: string) =>
    said<Record<string, unknown>>(await s.send('GET', `${kind.path}/${key}`, undefined, workspace))
  const statusOf = async (kind: TypeSiteKind, key: string, workspace?: string) =>
    (await s.send('GET', `${kind.path}/${key}`, undefined, workspace)).status
  return { ...s, said, opens, plan, publish, read, statusOf }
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
      const { toAccept } = await s.plan(w)
      await s.said(
        await s.publish(
          w,
          toAccept.map((i) => i.id),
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
      const { toAccept } = await s.plan(w)
      expect(toAccept).toEqual([])
      await s.said(await s.publish(w))
      expect(await s.statusOf(kind, key)).toBe(404)
      expect((await types.all()).map((t) => t.alias)).not.toContain('has space')
      expect(s.problems()).toEqual([])
    })
  }

  test('its deletion, once published, is not undone, and says why', async () => {
    const s = await site()
    const { key } = await s.left(PAGE, 'has space')
    const w = await s.opens()
    await s.said(await s.send('DELETE', `document-type/${key}`, undefined, w))
    await s.said(await s.publish(w))
    const changes = `${BACKOFFICE}/crombolo/api/changes`
    const { items } = await s.said<{ items: Array<{ id: string }> }>(await s.send('GET', changes))
    const refused = await s.send('POST', `${changes}/${items[0]?.id}/revert`, {})
    expect(refused.status).toBe(409)
    // Said once, and nothing of the place it is noted at.
    const said = await refused.text()
    expect(
      said.split('The type \\"Left\\" had no file, so its deletion can’t be reverted.'),
    ).toHaveLength(2)
    expect(said).not.toContain('.type.ts')
    expect(await s.statusOf(PAGE, key)).toBe(404)
    expect(s.problems()).toEqual([])
  })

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
    const changes = async () => (await s.plan(w)).writes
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
    const { key, types } = await s.left(PAGE, 'has space')
    const left = await types.byKey(key)
    if (left) await types.save({ ...left, allowedAsRoot: true })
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
    expect(refused.status).toBe(409)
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
    const key = madeKey(
      await s.make(PAGE, 'article', { allowedAsRoot: true, properties: [property(line?.key)] }),
    )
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
    const { toAccept } = await s.plan(w)
    expect(toAccept).toEqual([])
    await s.said(await s.publish(w))
    expect(await s.read(PAGE, key)).toMatchObject({ properties: [{ dataType: { id: area?.key } }] })
    expect(before?.split('.')[0]).toBe(version()?.split('.')[0] as string)
  })

  for (const used of ['unused', 'used'] as const)
    test(`the check of the files says so too, where the type is ${used}`, async () => {
      const { s, area } = await changed(used)
      const loaded = loadSchemaDirectory(join(s.root, 'schema'))
      const type = loaded.set.contentTypes.find((t) => t.alias === 'article')
      for (const p of type?.properties ?? []) p.type = area?.alias as string
      const node = { nodeId: 'check', version: '9.0.0', revision: '1' }
      const { classification } = await runCheck(s.db, loaded, node, { mode: 'development' })
      expect(classification).toBe(used === 'used' ? 'breaking' : 'additive')
    })

  for (const used of ['used', 'in the bin'] as const)
    test(`is accepted by name where a page of the type is ${used === 'used' ? 'there' : used}`, async () => {
      const { s, w } = await changed(used)
      const { toAccept } = await s.plan(w)
      expect(toAccept.map((i) => i.id)).toEqual(['property-editor-changed:article.body'])
      expect((await s.publish(w)).status).toBe(409)
    })
})

describe(`a type or a field renamed or removed there (${dialectUnderTest})`, () => {
  type How = 'renamed' | 'removed'
  /** A type with a field and a template, in Main; with a page of it, there or in the bin. */
  const article = async (used?: 'there' | 'in the bin') => {
    const s = await site()
    const line = await new DataTypeRepository(s.db).byAlias('textstring')
    const key = madeKey(
      await s.make(PAGE, 'article', { allowedAsRoot: true, properties: [property(line?.key)] }),
    )
    writeFiles(s.root, {
      [`${PAGE.dir}/article.tsx`]: 'export default function Article() {\n  return <p>News</p>\n}\n',
    })
    if (used) {
      const id = crypto.randomUUID()
      const variants = [{ culture: null, segment: null, name: 'A page' }]
      const body = {
        id,
        documentType: { id: key },
        parent: null,
        template: null,
        values: [],
        variants,
      }
      await s.said(await s.send('POST', 'document', body), 201)
      if (used === 'in the bin')
        await s.said(await s.send('PUT', `document/${id}/move-to-recycle-bin`))
    }
    const w = await s.opens()
    const type = async (how: How) => {
      if (how === 'removed')
        return s.said(await s.send('DELETE', `${PAGE.path}/${key}`, undefined, w))
      const next = { ...(await s.read(PAGE, key, w)), alias: 'story' }
      await s.said(await s.send('PUT', `${PAGE.path}/${key}`, next, w))
    }
    const field = async (how: How) => {
      const now = await s.read(PAGE, key, w)
      const properties =
        how === 'removed' ? [] : (now.properties as object[]).map((p) => ({ ...p, alias: 'words' }))
      await s.said(await s.send('PUT', `${PAGE.path}/${key}`, { ...now, properties }, w))
    }
    return { s, w, key, type, field }
  }

  /** A block type or a page type of Main's that only a page of an open workspace uses. */
  const onlyInAWorkspace = async (
    where: 'this workspace' | 'another',
    as: 'a page of it' | 'a block of it',
  ) => {
    const s = await site()
    const line = await new DataTypeRepository(s.db).byAlias('textstring')
    const block = as === 'a block of it'
    const key = madeKey(
      await s.make(PAGE, 'quote', {
        allowedAsRoot: !block,
        isElement: block,
        properties: [property(line?.key)],
      }),
    )
    const contentKey = crypto.randomUUID()
    const text = [{ alias: 'body', culture: null, segment: null, value: 'Said here' }]
    let page = key
    if (block) {
      const list = crypto.randomUUID()
      const editor = {
        id: list,
        name: 'Quotes',
        parent: null,
        editorAlias: 'Umbraco.BlockList',
        editorUiAlias: 'Umb.PropertyEditorUi.BlockList',
        values: [{ alias: 'blocks', value: [{ contentElementTypeKey: key }] }],
      }
      await s.said(await s.send('POST', 'data-type', editor), 201)
      page = madeKey(
        await s.make(PAGE, 'board', { allowedAsRoot: true, properties: [property(list)] }),
      )
    }
    const w = await s.opens()
    const value = {
      layout: { 'Umbraco.BlockList': [{ contentKey }] },
      contentData: [{ key: contentKey, contentTypeKey: key, values: text }],
      settingsData: [],
      expose: [{ contentKey, culture: null, segment: null }],
    }
    const body = {
      documentType: { id: page },
      parent: null,
      template: null,
      values: block ? [{ alias: 'body', culture: null, segment: null, value }] : text,
      variants: [{ culture: null, segment: null, name: 'A page' }],
    }
    const at = where === 'another' ? await s.opens() : w
    await s.said(await s.send('POST', 'document', body, at), 201)
    const field = async (how: How) => {
      const now = await s.read(PAGE, key, w)
      const properties =
        how === 'removed' ? [] : (now.properties as object[]).map((p) => ({ ...p, alias: 'words' }))
      await s.said(await s.send('PUT', `${PAGE.path}/${key}`, { ...now, properties }, w))
    }
    const renamed = async () =>
      s.said(
        await s.send(
          'PUT',
          `${PAGE.path}/${key}`,
          { ...(await s.read(PAGE, key, w)), alias: 'saying' },
          w,
        ),
      )
    return { s, w, field, renamed }
  }

  for (const where of ['this workspace', 'another'] as const)
    test(`a type renamed is accepted by name where all there is is a block of it in ${where}`, async () => {
      const { s, w, renamed } = await onlyInAWorkspace(where, 'a block of it')
      await renamed()
      expect((await s.plan(w)).toAccept.map((i) => i.id)).toEqual(['type-renamed:quote'])
    })

  for (const how of ['renamed', 'removed'] as const) {
    test(`a type nothing is made of is ${how} with nothing to accept, its template with it`, async () => {
      const { s, w, key, type } = await article()
      await type(how)
      expect((await s.plan(w)).toAccept).toEqual([])
      await s.said(await s.publish(w))
      if (how === 'removed') expect(await s.statusOf(PAGE, key)).toBe(404)
      else expect(await s.read(PAGE, key)).toMatchObject({ alias: 'story' })
    })

    test(`and so is a field of it, on a type renamed too`, async () => {
      const { s, w, key, type, field } = await article()
      await field(how)
      await type('renamed')
      expect((await s.plan(w)).toAccept).toEqual([])
      await s.said(await s.publish(w))
      const { alias, properties } = await s.read(PAGE, key)
      expect(alias).toBe('story')
      expect((properties as Array<{ alias: string }>).map((p) => p.alias)).toEqual(
        how === 'removed' ? [] : ['words'],
      )
    })

    for (const used of ['there', 'in the bin'] as const)
      test(`a field ${how} is accepted by name where a page of the type is ${used}`, async () => {
        const { s, w, field } = await article(used)
        await field(how)
        const { toAccept } = await s.plan(w)
        const kind = how === 'removed' ? 'property-retired' : 'property-renamed'
        expect(toAccept.map((i) => i.id)).toEqual([`${kind}:article.body`])
        expect((await s.publish(w)).status).toBe(409)
      })

    for (const where of ['this workspace', 'another'] as const)
      for (const as of ['a page of it', 'a block of it'] as const)
        test(`a field ${how} is accepted by name where all there is is ${as} in ${where}`, async () => {
          const { s, w, field } = await onlyInAWorkspace(where, as)
          await field(how)
          const { toAccept } = await s.plan(w)
          const kind = how === 'removed' ? 'property-retired' : 'property-renamed'
          expect(toAccept.map((i) => i.id)).toEqual([`${kind}:quote.body`])
          if (how === 'removed') expect(toAccept[0]?.says).toEndWith('Used in an open workspace.')
          expect((await s.publish(w)).status).toBe(409)
        })

    test(`the check of the files has nothing to settle for either ${how}`, async () => {
      const { s } = await article()
      const loaded = loadSchemaDirectory(join(s.root, 'schema'))
      const types = loaded.set.contentTypes
      const type = types.find((t) => t.alias === 'article')
      if (!type) throw new Error('There is no article type.')
      const keyed = await new ContentTypeRepository(s.db).byAlias('article')
      if (how === 'removed') type.properties = []
      else {
        Object.assign(type, { key: keyed?.key, alias: 'story' })
        for (const p of type.properties)
          Object.assign(p, { key: keyed?.properties[0]?.key, alias: 'words' })
      }
      const node = { nodeId: 'check', version: '9.0.0', revision: '1' }
      const checked = await runCheck(s.db, loaded, node, { mode: 'development' })
      expect([checked.classification, checked.outstanding]).toEqual(['additive', []])
    })
  }

  test('a type renamed is accepted by name where a page of it is there, its template too', async () => {
    const { s, w, type } = await article('there')
    await type('renamed')
    const ids = (await s.plan(w)).toAccept.map((i) => i.id)
    expect(ids).toContain('type-renamed:article')
    expect(ids.some((id) => id.startsWith('file-'))).toBe(true)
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

  test('a folder where a member type’s file goes is refused by name in Main', async () => {
    const kind = KINDS.find(({ what }) => what === 'member') as TypeSiteKind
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
      const { problems } = await s.plan(w)
      expect(problems.join()).toContain(path)
      expect(problems.join()).toContain('is a folder')
      const refused = await s.publish(w)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain(path)
      expect(await s.kept()).toEqual(before)
    })

  /** What is said of it, each path from the site's own folder. */
  const belowAFile = (dir: string) =>
    new RegExp(
      `${dir}/shop is a file, where the folder of \\S*${dir}/shop/new/moved\\.type\\.ts goes\\. Rename or remove the file\\.`,
    )
  const folder = { crombolo: { folder: 'shop/new' } }
  test('a file where a folder of member types goes is refused by name in Main', async () => {
    const kind = KINDS.find(({ what }) => what === 'member') as TypeSiteKind
    const s = await site()
    writeFiles(s.root, { [`${kind.dir}/shop`]: 'in the way' })
    const before = await s.kept()
    const refused = await s.make(kind, 'moved', folder)
    expect(await s.kept()).toEqual(before)
    const said = await refused.text()
    expect(refused.status, said).toBe(400)
    expect(said).toMatch(belowAFile(kind.dir))
  })

  for (const kind of THERE)
    test(`and as a workspace with a ${kind.what} type in a folder is published`, async () => {
      const s = await site()
      const w = await s.opens()
      await s.said(await s.make(kind, 'moved', folder, w), 201)
      writeFiles(s.root, { [`${kind.dir}/shop`]: 'in the way' })
      const before = await s.kept()
      expect((await s.plan(w)).problems.join()).toMatch(belowAFile(kind.dir))
      const refused = await s.publish(w)
      expect(refused.status).toBe(409)
      expect(await refused.text()).toMatch(belowAFile(kind.dir))
      expect(await s.kept()).toEqual(before)
    })

  test('a stylesheet made there in a folder that isn’t is made with it', async () => {
    const s = await site()
    const w = await s.opens()
    const body = { name: 'a.css', parent: { path: '/nowhere' }, content: 'a{}' }
    await s.said(await s.send('POST', `${V1}/stylesheet`, body, w), 201)
  })
})
