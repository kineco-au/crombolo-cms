/**
 * Story 933: a field made again by its name has one key, in Main and in its definition file, and
 * every workspace shows what Main has in it, also on a site where the two had come apart.
 */

import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, FormEntryRepository } from '@crombolo/data'
import { syncSchemaDirectory } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signedInServer, V1 } from './support/harness.ts'
import { changesOf, closeChanges, reverted } from './support/operation-site.ts'
import { publishedBeside } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { formFiles } from './support/site-forms.ts'
import {
  makeData,
  makeType,
  PAGE,
  property,
  type TypeKind,
} from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'
import { folder } from './support/workspace-ways.ts'

const ELEMENT: TypeKind = { ...PAGE, element: true }
const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
const MEMBER: TypeKind = {
  ...PAGE,
  path: 'member-type',
  ref: 'memberType',
  allowed: 'allowedMemberTypes',
}
const [MAIN, TYPED, DANISH] = ['As in Main', 'Typed in the workspace', 'da-DK']
const NUMERIC = '2e6d3631-066e-44b8-aec4-96f09099b2b5'
const TRUE_FALSE = '92897bc6-a5f3-4ffe-ae27-f2e7e33dda49'

let s: OperationsSite
let english: string
let tried = 0
/** A site of its own for every ten: a workspace builds all the types made before it. */
beforeEach(async () => {
  if (tried++ % 10 > 0) return
  await s?.close()
  s = await operationsSite()
  const { items } = await s.read<{ items: Array<{ isoCode: string }> }>('/language?skip=0&take=9')
  english = items[0]?.isoCode as string
  await s.ok('POST', '/language', {
    isoCode: DANISH,
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
})
afterAll(() => s.close())

type Type = Record<string, unknown> & {
  id: string
  alias: string
  properties: Array<ReturnType<typeof property>>
}
interface Value {
  alias: string
  culture: string | null
  value: unknown
}
/** A type with `extra`, or composed of one, and what its items are made of. */
interface At {
  of: TypeKind
  /** The type `extra` is on. */
  type: string
  item: string
  varies: boolean
}
const FIELDS = (varies = false) => [
  { ...property('words', 'Words'), variesByCulture: varies },
  { ...property('extra', 'Extra'), sortOrder: 1, variesByCulture: varies },
]
const typeAt = (of: TypeKind, key: string, workspace?: string) =>
  s.read<Type>(`/${of.path}/${key}`, workspace)
const save = (at: At, next: Type, workspace?: string) =>
  s.ok('PUT', `/${at.of.path}/${at.type}`, next, workspace)
async function made(of: TypeKind, varies = false): Promise<At> {
  const more = { variesByCulture: varies, properties: FIELDS(varies) }
  const type = await makeType(s, of, undefined, more)
  return { of, type, item: type, varies }
}
async function composed(): Promise<At> {
  const type = await makeType(s, PAGE, undefined, { properties: FIELDS().slice(1) })
  const compositions = [{ documentType: { id: type }, compositionType: 'Composition' }]
  const item = await makeType(s, PAGE, undefined, { compositions })
  return { of: PAGE, type, item, varies: false }
}
const KINDS: Record<string, () => Promise<At>> = {
  'a page type': () => made(PAGE),
  'a page type in two languages': () => made(PAGE, true),
  'a composition': composed,
  'a block type': () => made(ELEMENT),
  'a media type': () => made(MEDIA),
  'a member type': () => made(MEMBER),
}

const itemKind = (of: TypeKind) =>
  of.element ? 'element' : of.path === 'media-type' ? 'media' : 'document'
const values = (at: At, extra: string, words = 'Kept') =>
  (at.varies ? [english, DANISH] : [null]).flatMap((culture) => {
    const said = culture === DANISH ? ' (Danish)' : ''
    return [
      { alias: 'words', culture, segment: null, value: words },
      { alias: 'extra', culture, segment: null, value: `${extra}${said}` },
    ]
  })
const sayings = (extra: string, at: At) => (at.varies ? [extra, `${extra} (Danish)`] : [extra])
const made1 = async (at: At, workspace?: string) => {
  const cultures = at.varies ? [english, DANISH] : [null]
  const body = {
    [at.of.ref]: { id: at.item },
    parent: null,
    values: values(at, MAIN),
    variants: cultures.map((culture) => ({ culture, segment: null, name: s.fresh('Item') })),
  }
  const key = s.keyOf(await s.ok('POST', `/${itemKind(at.of)}`, body, workspace))
  if (at.of !== MEDIA && !workspace)
    await s.ok('PUT', `/${itemKind(at.of)}/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    })
  return key
}
const edit = async (at: At, key: string, next: Value[], workspace?: string) => {
  const now = await s.read<object>(`/${itemKind(at.of)}/${key}`, workspace)
  await s.ok('PUT', `/${itemKind(at.of)}/${key}`, { ...now, values: next }, workspace)
}
const extraOf = async (path: string, workspace?: string) =>
  (await s.read<{ values: Value[] }>(path, workspace)).values
    .filter((v) => v.alias === 'extra')
    .map((v) => v.value)
    .sort()
/** As an editor sees it, and as it is live. */
const shows = async (at: At, key: string, extra: string, workspace?: string, live = extra) => {
  const path = `/${itemKind(at.of)}/${key}`
  expect(await extraOf(path, workspace)).toEqual(sayings(extra, at))
  if (at.of !== MEDIA)
    expect(await extraOf(`${path}/published`, workspace)).toEqual(sayings(live, at))
}
const publish = async (workspace: string, ...accept: string[]) => {
  const answer = await s.send('POST', `${WORKSPACES}/${workspace}/publish`, { accept })
  expect(`${answer.status} ${await answer.text()}`).toMatch(/^200 /)
}

const FOLDER = (of: TypeKind) =>
  of === MEMBER ? 'schema/member-types' : `components/${of === MEDIA ? 'media' : 'content'}-types`
const fileOf = (of: TypeKind, alias: string) => {
  const at = join(s.root, FOLDER(of))
  const file = readdirSync(at, { recursive: true })
    .map(String)
    .find((f) => f.endsWith(`${alias}.type.ts`))
  return join(at, file as string)
}
/** What `crombolo types sync` and a start do, of the files as they are; a new version of them, or not. */
async function sync(next = true) {
  const settings = join(s.root, 'schema', 'schema.ts')
  const text = readFileSync(settings, 'utf8')
  const major = Number(/version: '(\d+)\./.exec(text)?.[1])
  if (next) writeFileSync(settings, text.replace(/version: '[^']+'/, `version: '${major + 1}.0.0'`))
  const { config, db, schema } = s.h.server
  const node = { nodeId: config.nodeId, revision: config.schemaRevision }
  const report = await syncSchemaDirectory(db, config, node)
  expect(report.problems).toEqual([])
  // The site watches its files, and may have taken them first.
  expect(['applied', 'skipped-same']).toContain(report.action)
  if (report.state?.version) schema.nodeState.version = report.state.version
}
const keyIn = (text: string) =>
  /extra: \{\s*key: '([0-9a-f-]+)'/.exec(text)?.[1] as string | undefined
/** Main's field and its file have one key. */
const inStep = async (at: At) => {
  const type = await typeAt(at.of, at.type)
  const own = type.properties.find((p) => p.alias === 'extra')?.id
  const said = keyIn(readFileSync(fileOf(at.of, type.alias), 'utf8'))
  if (said) expect(own).toBe(said)
}

/** How `extra` is removed and made again under another key; items are kept where they can be. */
const WAYS: Record<string, (at: At) => Promise<void>> = {
  async 'the field, in Main'(at) {
    const whole = await typeAt(at.of, at.type)
    const [extra, ...rest] = [...whole.properties].reverse()
    await save(at, { ...whole, properties: rest })
    const again = { ...(extra as Type['properties'][0]), id: crypto.randomUUID() }
    await save(at, { ...whole, properties: [...rest, again] })
  },
  async 'the field, replaced in one save'(at) {
    const whole = await typeAt(at.of, at.type)
    const properties = whole.properties.map((p) =>
      p.alias === 'extra' ? { ...p, id: crypto.randomUUID() } : p,
    )
    await save(at, { ...whole, properties })
  },
  async 'the field, in a workspace'(at) {
    const whole = await typeAt(at.of, at.type)
    const rest = whole.properties.filter((p) => p.alias !== 'extra')
    const removes = await s.opened()
    await save(at, { ...whole, properties: rest }, removes)
    await publish(removes, 'property-retired')
    const here = await s.opened()
    const extra = whole.properties.find((p) => p.alias === 'extra') as Type['properties'][0]
    const again = { ...extra, id: crypto.randomUUID() }
    await save(at, { ...whole, properties: [...rest, again] }, here)
    await publish(here)
  },
  async 'the field, in its file'(at) {
    const file = fileOf(at.of, (await typeAt(at.of, at.type)).alias)
    const key = crypto.randomUUID()
    const text = readFileSync(file, 'utf8')
    const next = text.includes('extra: {\n')
      ? text.replace(/(extra: \{\n)(\s*key: '[^']+',\n)?/, `$1      key: '${key}',\n`)
      : text.replace(/extra: \{ (key: '[^']+', )?/, `extra: { key: '${key}', `)
    expect(next).toContain(key)
    writeFileSync(file, next)
    await sync()
  },
}

describe(`a field made again by its name (${dialectUnderTest})`, () => {
  for (const [what, kind] of Object.entries(KINDS))
    for (const [how, again] of Object.entries(WAYS)) {
      if (what === 'a member type' && how.includes('workspace')) continue
      test(`${what}: ${how}`, async () => {
        const at = await kind()
        if (at.of === MEMBER) {
          await again(at)
          return inStep(at)
        }
        const key = await made1(at)
        const open = await s.opened()
        await makeData(s, open)
        await again(at)
        await inStep(at)
        await shows(at, key, MAIN)
        const [plain, changed] = [await s.opened(), await s.opened()]
        await makeData(s, changed)
        for (const workspace of [open, plain, changed]) await shows(at, key, MAIN, workspace)
        // Another field alone, then this one: neither loses anything, nor is asked about.
        await edit(at, key, values(at, MAIN, 'Changed'), changed)
        await publish(changed)
        expect(await extraOf(`/${itemKind(at.of)}/${key}`)).toEqual(sayings(MAIN, at))
        const last = await s.opened()
        await makeData(s, last)
        await edit(at, key, values(at, TYPED), last)
        await publish(last)
        expect(await extraOf(`/${itemKind(at.of)}/${key}`)).toEqual(sayings(TYPED, at))
      })
    }

  const DELETED = ['a page type', 'a block type', 'a media type', 'a member type']
  for (const what of DELETED)
    for (const [goes, where] of [
      ['in Main', 'Main'],
      ['in Main', 'a workspace'],
      ['by a publish', 'Main'],
      ['by a publish', 'a workspace'],
    ]) {
      if (what === 'a member type' && (where !== 'Main' || goes !== 'in Main')) continue
      test(`${what} deleted ${goes}, and made again by its name in ${where}`, async () => {
        const was = await (KINDS[what] as () => Promise<At>)()
        const { alias, name } = await typeAt(was.of, was.type)
        const from = goes === 'in Main' ? undefined : await s.opened()
        await s.ok('DELETE', `/${was.of.path}/${was.type}`, undefined, from)
        if (from) await publish(from, 'property-retired', 'type-retired')
        const here = where === 'Main' ? undefined : await s.opened()
        const type = await makeType(s, was.of, here, { alias, name, properties: FIELDS() })
        const at = { ...was, type, item: type }
        const key = at.of === MEMBER ? undefined : await made1(at, here)
        if (here) await publish(here)
        await inStep(at)
        if (!key) return
        const read = `/${itemKind(at.of)}/${key}`
        const next = await s.opened()
        expect(await extraOf(read, next)).toEqual([MAIN])
        await makeData(s, next)
        expect([await extraOf(read), await extraOf(read, next)]).toEqual([[MAIN], [MAIN]])
        await edit(at, key, values(at, MAIN, 'Changed'), next)
        await publish(next)
        expect(await extraOf(read)).toEqual([MAIN])
      })
    }

  test('a type imported over one of its name', async () => {
    const at = await made(PAGE)
    const key = await made1(at)
    const udt = await (await s.ok('GET', `/document-type/${at.type}/export`)).text()
    const old = (await typeAt(PAGE, at.type)).properties.find((p) => p.alias === 'extra')?.id
    const id = await s.uploaded(udt.replaceAll(old as string, crypto.randomUUID()))
    await s.ok('PUT', `/document-type/${at.type}/import`, { file: { id } })
    await inStep(at)
    const here = await s.opened()
    await makeData(s, here)
    await shows(at, key, MAIN, here)
  })

  test('one renamed after, with the key its file has, keeps its values', async () => {
    const at = await made(PAGE)
    const key = await made1(at)
    await WAYS['the field, in Main']?.(at)
    const file = fileOf(PAGE, (await typeAt(PAGE, at.type)).alias)
    const text = readFileSync(file, 'utf8')
    expect(keyIn(text)).toBeDefined()
    writeFileSync(file, text.replace('extra: {', 'renamed: {'))
    await sync()
    const now = await s.read<{ values: Value[] }>(`/document/${key}`)
    expect(now.values.find((v) => v.alias === 'renamed')?.value).toBe(MAIN)
  })

  test('one renamed in the save that gives another its name is not taken for it', async () => {
    const at = await made(PAGE)
    const key = await made1(at)
    const whole = await typeAt(PAGE, at.type)
    const [words, extra] = whole.properties as [Type['properties'][0], Type['properties'][0]]
    const properties = [words, { ...extra, id: crypto.randomUUID() }, { ...extra, alias: 'old' }]
    await save(at, { ...whole, properties })
    const fields = (await typeAt(PAGE, at.type)).properties.map((p) => p.alias)
    expect(fields.sort()).toEqual(['extra', 'old', 'words'])
    const now = await s.read<{ values: Value[] }>(`/document/${key}`)
    expect(now.values.find((v) => v.alias === 'old')?.value).toBe(MAIN)
    expect(now.values.find((v) => v.alias === 'extra')).toBeUndefined()
  })
})

describe(`a form’s field made again by its name (${dialectUnderTest})`, () => {
  // An answer is held by its field's name, so what could be lost is the field itself.
  for (const [how, again] of Object.entries(WAYS))
    test(`${how}: every workspace has the field and its answers`, async () => {
      const alias = s.fresh('form').replace(' ', '')
      const formKey = crypto.randomUUID()
      writeFiles(
        s.root,
        formFiles(alias, {
          key: formKey,
          name: alias,
          fields: [
            ['words', 'textstring', 'Words'],
            ['extra', 'textstring', 'Extra'],
          ],
        }),
      )
      await sync()
      const type = (await new ContentTypeRepository(s.db).byAlias(`${alias}Answers`))?.key as string
      const at: At = { of: PAGE, type, item: type, varies: false }
      await new FormEntryRepository(s.db).create({
        formKey,
        formAlias: alias,
        culture: null,
        pageKey: null,
        ipHash: null,
        userAgent: null,
        values: [
          { fieldAlias: 'words', values: ['Kept'], sensitive: false },
          { fieldAlias: 'extra', values: [MAIN], sensitive: false },
        ],
      })
      /** The field's key where it is looked at, and what its answers are. */
      const seen = async (workspace?: string): Promise<unknown[]> => {
        const path = `${BACKOFFICE}/crombolo/api/form-entries/forms/${formKey}`
        const { items } = await s.read<{
          items: Array<{ values: Array<{ fieldAlias: string; values: string[] }> }>
        }>(path, workspace)
        const { properties } = await typeAt(PAGE, type, workspace)
        return [
          properties.filter((p) => p.alias === 'extra').map((p) => p.id),
          items.map((i) => i.values.find((v) => v.fieldAlias === 'extra')?.values),
        ]
      }
      expect((await seen())[1]).toEqual([[MAIN]])
      const open = await s.opened()
      await makeData(s, open)
      await again(at)
      await inStep(at)
      const [own] = await seen()
      expect(own).toHaveLength(1)
      const changed = await s.opened()
      const there = await typeAt(PAGE, type, changed)
      const more = { ...property('more', 'More'), sortOrder: 2 }
      await save(at, { ...there, properties: [...there.properties, more] }, changed)
      for (const workspace of [undefined, open, changed])
        expect(await seen(workspace)).toEqual([own, [[MAIN]]])
      await publish(changed)
      expect(await seen()).toEqual([own, [[MAIN]]])
      expect((await typeAt(PAGE, type)).properties.map((p) => p.alias)).toContain('more')
    })
})

describe(`a site whose field and file had two keys (${dialectUnderTest})`, () => {
  /** Main's field under a key its file has not, as before 0.116.0. */
  const apart = async (at: At) => {
    // The site watches its files, and would put the two in step before the test does.
    await Bun.sleep(400)
    const { properties } = await typeAt(at.of, at.type)
    const file = properties.find((p) => p.alias === 'extra')?.id as string
    const own = crypto.randomUUID()
    await s.db.q
      .updateTable('property_type')
      .set({ unique_id: own })
      .where('unique_id', '=', file)
      .execute()
    return { own, file }
  }
  /** What a workspace built before the upgrade has: its copy stands for the file's key. */
  const KINDS_HERE = Object.entries(KINDS).filter(([what]) => what !== 'a member type')
  for (const [what, kind] of KINDS_HERE) {
    test(`${what}: a workspace that changes a type shows Main’s values, before the site starts again and after`, async () => {
      const at = await kind()
      const key = await made1(at)
      const { file } = await apart(at)
      const here = await s.opened()
      await makeData(s, here)
      await shows(at, key, MAIN, here)
      const another = await s.opened()
      await makeData(s, another)
      const now = await s.read<{ values: Value[] }>(`/${itemKind(at.of)}/${key}`, another)
      const next = now.values.map((v) => (v.alias === 'words' ? { ...v, value: 'Changed' } : v))
      await edit(at, key, next, another)
      await publish(another)
      await shows(at, key, MAIN)
      await sync(false)
      const main = (await typeAt(at.of, at.type)).properties.find((p) => p.alias === 'extra')
      expect(main?.id).toBe(file)
      await shows(at, key, MAIN)
      await shows(at, key, MAIN, here)
      await edit(at, key, values(at, TYPED), here)
      await publish(here)
      expect(await extraOf(`/${itemKind(at.of)}/${key}`)).toEqual(sayings(TYPED, at))
    })

    for (const wrote of ['the field', 'another field', 'nothing'])
      test(`${what}: a workspace open at the upgrade, that wrote ${wrote}, is put right`, async () => {
        const at = await kind()
        const key = await made1(at)
        const here = await s.opened()
        await makeData(s, here)
        await apart(at)
        const read = `/${itemKind(at.of)}/${key}`
        // As it was: Main's value isn't seen, and what is written is the copy's alone.
        expect(await extraOf(read, here)).toEqual([])
        const blank = values(at, MAIN, 'Changed').filter((v) => v.alias === 'words')
        if (wrote === 'the field') await edit(at, key, values(at, TYPED, 'Changed'), here)
        if (wrote === 'another field') await edit(at, key, blank, here)
        await sync(false)
        const now = wrote === 'the field' ? TYPED : MAIN
        await shows(at, key, now, here, MAIN)
        await publish(here)
        expect(await extraOf(read)).toEqual(sayings(now, at))
      })
  }

  test('a sync of new files puts it right too', async () => {
    const at = await made(PAGE)
    const key = await made1(at)
    const here = await s.opened()
    await makeData(s, here)
    const { file } = await apart(at)
    await edit(at, key, values(at, TYPED), here)
    await sync()
    const type = await typeAt(PAGE, at.type)
    expect(type.properties.find((p) => p.alias === 'extra')?.id).toBe(file)
    await shows(at, key, TYPED, here, MAIN)
  })

  test('a check of the files changes nothing', async () => {
    const at = await made(PAGE)
    const { own } = await apart(at)
    const { config, db } = s.h.server
    const node = { nodeId: config.nodeId, revision: config.schemaRevision }
    await syncSchemaDirectory(db, config, node, { dryRun: true })
    const type = await new ContentTypeRepository(db).byKey(at.type)
    expect(type?.properties.find((p) => p.alias === 'extra')?.key).toBe(own)
  })
})

describe(`what a workspace makes again itself (${dialectUnderTest})`, () => {
  for (const [how, dataType] of [
    ['stored alike, has its value', undefined],
    ['stored another way, keeps its value', NUMERIC],
  ] as const)
    test(`a field it took away and made again, ${how}`, async () => {
      const at = await made(PAGE)
      const key = await made1(at)
      const here = await s.opened()
      await edit(at, key, values(at, TYPED), here)
      const whole = await typeAt(PAGE, at.type, here)
      const rest = whole.properties.filter((p) => p.alias !== 'extra')
      await save(at, { ...whole, properties: rest }, here)
      const again = { ...property('extra', 'Extra', dataType), sortOrder: 1 }
      await save(at, { ...whole, properties: [...rest, again] }, here)
      const read = `/document/${key}`
      expect(await extraOf(read, here)).toEqual(dataType ? [] : [TYPED])
      if (dataType) return
      await publish(here)
      expect(await extraOf(read)).toEqual([TYPED])
      await inStep(at)
    })

  const asNumber = async (at: At, here: string) => {
    const whole = await typeAt(PAGE, at.type, here)
    const rest = whole.properties.filter((p) => p.alias !== 'extra')
    await save(at, { ...whole, properties: rest }, here)
    const again = { ...property('extra', 'Extra', NUMERIC), sortOrder: 1 }
    await save(at, { ...whole, properties: [...rest, again] }, here)
  }
  const CHANGES = 'property-editor-changed'

  test('stored another way while Main’s is live, it is asked about at the publish, and what Main’s held is kept', async () => {
    const at = await made(PAGE)
    const [typedIn, left, fits] = [await made1(at), await made1(at), await made1(at)]
    await edit(at, fits, values(at, '42'))
    await s.ok('PUT', `/document/${fits}/publish`, { publishSchedules: [{ culture: null }] })
    const here = await s.opened()
    await asNumber(at, here)
    await s.ok(
      'PUT',
      `/document/${typedIn}`,
      {
        ...(await s.read<object>(`/document/${typedIn}`, here)),
        values: values(at, MAIN).map((v) => (v.alias === 'extra' ? { ...v, value: 7 } : v)),
      },
      here,
    )
    const asked = await s.send('POST', `${WORKSPACES}/${here}/publish`, { accept: [] })
    expect(`${asked.status} ${await asked.text()}`).toMatch(
      /^409 .*changes from textstring to numeric.*Accept/s,
    )
    await publish(here, CHANGES)
    expect(await extraOf(`/document/${typedIn}`)).toEqual([7])
    expect(await extraOf(`/document/${left}`)).toEqual([])
    expect(await extraOf(`/document/${fits}`)).toEqual([42])

    const now = await typeAt(PAGE, at.type)
    const text = property('extra', 'Extra').dataType
    await save(at, {
      ...now,
      properties: now.properties.map((p) => (p.alias === 'extra' ? { ...p, dataType: text } : p)),
    })
    expect(await extraOf(`/document/${left}`)).toEqual([MAIN])
  })

  test('stored another way and changed once more there, it is saved and published the same', async () => {
    const at = await made(PAGE)
    const key = await made1(at)
    const here = await s.opened()
    await asNumber(at, here)
    const whole = await typeAt(PAGE, at.type, here)
    const dataType = { id: TRUE_FALSE }
    await save(
      at,
      {
        ...whole,
        properties: whole.properties.map((p) => (p.alias === 'extra' ? { ...p, dataType } : p)),
      },
      here,
    )
    await publish(here, CHANGES)
    expect(await extraOf(`/document/${key}`)).toEqual([])
  })

  test('undoing the publish of one stored another way gives Main back what it held', async () => {
    const at = await made(PAGE)
    const key = await made1(at)
    const here = await s.opened()
    await asNumber(at, here)
    await publish(here, CHANGES)
    await closeChanges(s)
    const undone = await reverted(s, (await changesOf(s))[0] as string)
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await extraOf(`/document/${key}`)).toEqual([MAIN])
    await inStep(at)
  })

  test('one of a name Main’s gains after stands for Main’s, with what was typed', async () => {
    const at = await made(PAGE)
    const key = await made1(at)
    const added = () => ({ ...property('added', 'Added'), sortOrder: 2 })
    const here = await s.opened()
    const whole = await typeAt(PAGE, at.type)
    await save(at, { ...whole, properties: [...whole.properties, added()] }, here)
    const more = { alias: 'added', culture: null, segment: null, value: TYPED }
    await edit(at, key, [...values(at, MAIN), more], here)
    await save(at, { ...whole, properties: [...whole.properties, added()] })
    await makeData(s, here)
    const addedIn = async (workspace?: string) =>
      (await s.read<{ values: Value[] }>(`/document/${key}`, workspace)).values.find(
        (v) => v.alias === 'added',
      )?.value
    expect(await addedIn(here)).toBe(TYPED)
    await publish(here)
    expect(await addedIn()).toBe(TYPED)
  })
})

describe(`two sites on the same definition files (${dialectUnderTest})`, () => {
  test('both end with the files’ key, whichever each had, and neither writes them', async () => {
    await s.close()
    const root = mkdtempSync(join(process.cwd(), 'output', 'same-files-'))
    const [first, second, stray] = Array.from({ length: 3 }, () => crypto.randomUUID())
    const TYPE = 'components/content-types/contentPage.type.ts'
    const typeFile = (
      key: string | undefined,
    ) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { extra: { key: '${key}', type: textstring, name: 'Extra' } },
})
`
    const settings = (major: number) =>
      SCHEMA_TS.replace(/version: '[^']+'/, `version: '${major}.0.0'`)
    const written = () =>
      [TYPE, 'schema/schema.ts'].map((path) => readFileSync(join(root, path), 'utf8'))
    const started = async () => {
      const h = await signedInServer({
        eachPublished: true,
        config: {
          siteDir: root,
          schemaDir: join(root, 'schema'),
          componentsDir: join(root, 'components'),
          componentsCacheDir: join(root, '.cache', 'components'),
          schemaWritable: true,
          development: false,
        },
      })
      const { config, db } = h.server
      const type = () => new ContentTypeRepository(db).byAlias('contentPage')
      const made = await h.post(`${V1}/document`, {
        documentType: { id: (await type())?.key },
        parent: null,
        values: [{ alias: 'extra', culture: null, segment: null, value: MAIN }],
        variants: [{ culture: null, segment: null, name: 'Item' }],
      })
      expect(made.status, await made.clone().text()).toBe(201)
      const page = made.headers.get('umb-generated-resource')
      /** The field's key, and what the page holds in it. */
      const holds = async () => [
        (await type())?.properties[0]?.key,
        (await h.json<{ values: Value[] }>(`${V1}/document/${page}`)).values.map((v) => v.value),
      ]
      /** As when the site starts. */
      const takesFiles = async () => {
        const node = { nodeId: config.nodeId, revision: config.schemaRevision }
        expect((await syncSchemaDirectory(db, config, node)).problems).toEqual([])
      }
      return { db, h, holds, takesFiles }
    }
    /** One after the other, each on a database of its own: Postgres has one to give at a time. */
    const site = async (act: (on: Awaited<ReturnType<typeof started>>) => Promise<void>) => {
      const on = await started()
      try {
        await act(on)
      } finally {
        await on.h.db.close()
      }
    }
    try {
      writeFiles(root, { [TYPE]: typeFile(first), 'schema/schema.ts': settings(1) })
      // One that had the key the files had before they were given another.
      await site(async ({ holds, takesFiles }) => {
        expect(await holds()).toEqual([first, [MAIN]])
        writeFiles(root, { [TYPE]: typeFile(second), 'schema/schema.ts': settings(2) })
        await takesFiles()
        expect(await holds()).toEqual([second, [MAIN]])
        expect(written()).toEqual([typeFile(second), settings(2)])
      })
      // One that kept a key of its own over the files', as before 0.116.0.
      await site(async ({ db, holds, takesFiles }) => {
        await db.q
          .updateTable('property_type')
          .set({ unique_id: stray })
          .where('unique_id', '=', second as string)
          .execute()
        expect(await holds()).toEqual([stray, [MAIN]])
        await takesFiles()
        expect(await holds()).toEqual([second, [MAIN]])
        expect(written()).toEqual([typeFile(second), settings(2)])
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
      s = await operationsSite()
    }
  }, 60_000)
})

describe('with `crombolo types property`, in a site’s folder', () => {
  test('a field removed and added, then renamed, keeps its values', async () => {
    await s.close()
    const way = await folder()
    s = way.s
    try {
      const run = async (...args: string[]) => {
        const done = await publishedBeside(['types', 'property', ...args], async (each) => {
          const ran = await way.run(each)
          return { ...ran, code: ran.code ?? 1 }
        })
        expect(done.code, `${args.join(' ')}: ${done.err}${done.out}`).toBe(0)
      }
      // A view reading the field would have the rename refused.
      const view = join(s.root, 'components', 'content-types', 'contentPage.tsx')
      writeFileSync(view, 'export default () => <main />\n')
      const at: At = { of: PAGE, type: s.pageType, item: s.pageType, varies: false }
      const body = {
        documentType: { id: at.type },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: MAIN }],
        variants: [{ culture: null, segment: null, name: 'Item' }],
      }
      const key = s.keyOf(await s.ok('POST', '/document', body))
      await run('remove', 'contentPage', 'title')
      await run('add', 'contentPage', 'title', '--type', 'textstring', '--name', 'Title')
      await run('rename', 'contentPage', 'title', 'heading')
      const rows = await s.db.q
        .selectFrom('property_value as v')
        .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
        .innerJoin('node as n', 'n.id', 'v.node_id')
        .select(['p.alias', 'v.varchar_value'])
        .where('n.unique_id', '=', key)
        .execute()
      expect(rows.map((r) => [r.alias, r.varchar_value])).toEqual([['heading', MAIN]])
    } finally {
      await way.close()
      s = await operationsSite()
    }
  }, 60_000)
})
