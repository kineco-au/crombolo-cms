/**
 * Story 975: a field given another editor, by its data type's file or by another data type, keeps
 * what items hold and holds what they are given next, or is refused before anything is written.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  type ContentKind,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  seedContent,
  seedIdentity,
  UserRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { loadSchemaDirectory, runCheck, runFix, runUpgrade, syncSchema } from '@crombolo/schema'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { changesOf, closeChanges, reverted } from './support/operation-site.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { ACCEPT, type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const open: Db[] = []
const dirs: string[] = []
const served: OperationsSite[] = []
afterEach(async () => {
  while (served.length > 0) await served.pop()?.close()
  while (open.length > 0) await open.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const TEXT = 'Umbraco.TextBox'
const NUMBER = 'Umbraco.Integer'
const LONG_TEXT = 'Umbraco.TextArea'
const DATE = 'Umbraco.DateTime'
const FORMATTED = 'Umbraco.RichText'
const S = "from '@crombolo/crombolo/schema'"

const KINDS = ['page', 'composition', 'block', 'media', 'member'] as const
type Kind = (typeof KINDS)[number]
const ITEMS: Record<Kind, ContentKind> = {
  page: 'document',
  composition: 'document',
  block: 'document',
  media: 'media',
  member: 'member',
}

/** The field `held`: of an editor, with its own data type or by naming another; or none. */
interface Held {
  editor?: string
  /** The data type the field names. */
  by?: string
}

const holder = (call: string, alias: string, inner: string, more = '') =>
  `import { ${call} } ${S}
${inner ? `import { ${inner} } from '${call === 'memberType' ? '../../components' : '..'}/data-types/${inner}.type.ts'` : ''}

export const ${alias} = ${call}({
  name: 'Thing',
  ${more}
  properties: { ${inner ? `held: { type: ${inner}, name: 'Held' }` : ''} },
})
`

function files(kind: Kind, { editor, by = 'one' }: Held): Record<string, string> {
  const held = editor ? by : ''
  const dataTypes = editor
    ? {
        [`components/data-types/${by}.type.ts`]: `import { dataType } ${S}

export const ${by} = dataType({ name: 'Kept ${by}', editor: '${editor}' })
`,
      }
    : {}
  const root = 'allowAtRoot: true,'
  switch (kind) {
    case 'page':
      return {
        ...dataTypes,
        'components/content-types/thing.type.ts': holder('pageType', 'thing', held, root),
      }
    case 'media':
      return {
        ...dataTypes,
        'components/media-types/thing.type.ts': holder('mediaType', 'thing', held, root),
      }
    case 'member':
      return {
        ...dataTypes,
        'schema/member-types/thing.type.ts': holder('memberType', 'thing', held),
      }
    case 'composition':
      return {
        ...dataTypes,
        'components/content-types/lent.type.ts': holder('composition', 'lent', held),
        'components/content-types/thing.type.ts': `import { pageType } ${S}
import { lent } from './lent.type.ts'

export const thing = pageType({ name: 'Thing', allowAtRoot: true, compositions: [lent], properties: {} })
`,
      }
    case 'block':
      return {
        ...dataTypes,
        'components/content-types/quote.type.ts': holder('blockType', 'quote', held),
        'components/data-types/quotes.type.ts': `import { dataType } ${S}
import { quote } from '../content-types/quote.type.ts'

export const quotes = dataType({ name: 'Quotes', editor: 'Umbraco.BlockList', blocks: [{ element: quote }] })
`,
        'components/content-types/thing.type.ts': `import { pageType } ${S}
import { quotes } from '../data-types/quotes.type.ts'

export const thing = pageType({
  name: 'Thing',
  allowAtRoot: true,
  properties: { quotes: { type: quotes, name: 'Quotes' } },
})
`,
      }
  }
}

async function site(kind: Kind) {
  const db = await migratedDb()
  open.push(db)
  await seedIdentity(db, {
    admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
    hashPassword,
    passwordConfig: passwordConfigJson(),
  })
  await seedContent(db)
  let release = 0
  const loaded = (held: Held) => {
    const root = mkdtempSync(join(tmpdir(), 'crombolo-editor-'))
    dirs.push(root)
    writeFiles(root, { 'schema/schema.ts': schemaTs(`1.${release}.0`), ...files(kind, held) })
    return loadSchemaDirectory(join(root, 'schema'))
  }
  const state = () => ({ version: `1.${release}.0`, revision: '1' })
  const node = () => ({ nodeId: 'node-a', ...state() })
  const docs = (workspace?: number) =>
    new DocumentRepository(db, { kind: ITEMS[kind], nodeState: state() }).inWorkspace(workspace)
  const typeKey = async (alias: string) =>
    (
      await new ContentTypeRepository(db, {
        kind: kind === 'media' || kind === 'member' ? kind : 'document',
      }).byAlias(alias)
    )?.key as string
  /** `value` in the field, or in a block, with a block for each of `beside`. */
  const written = async (editor: string, value: unknown, beside: readonly unknown[] = []) => {
    if (kind !== 'block') return [{ alias: 'held', culture: null, segment: null, value }]
    const blocks = [value, ...beside].map((value) => ({ id: crypto.randomUUID(), value }))
    const quote = await typeKey('quote')
    return [
      {
        alias: 'quotes',
        culture: null,
        segment: null,
        value: {
          contentData: blocks.map(({ id, value }) => ({
            key: id,
            contentTypeKey: quote,
            values: [{ alias: 'held', culture: null, segment: null, editorAlias: editor, value }],
          })),
          settingsData: [],
          expose: blocks.map(({ id }) => ({ contentKey: id, culture: null, segment: null })),
          layout: { 'Umbraco.BlockList': blocks.map(({ id }) => ({ contentKey: id })) },
        },
      },
    ]
  }
  const heldBy = (values: ReadonlyArray<{ alias: string; value: unknown }> = []) => {
    if (kind !== 'block') return values.find((v) => v.alias === 'held')?.value
    const list = values.find((v) => v.alias === 'quotes')?.value as
      | { contentData: Array<{ values: Array<{ editorAlias: string; value: unknown }> }> }
      | undefined
    return list?.contentData
      .map(({ values: [held] }) => `${held?.editorAlias} ${JSON.stringify(held?.value)}`)
      .join()
  }
  /** Opens a workspace. */
  const there = async () => {
    const [owner] = await new UserRepository(db).all()
    const { id } = await new WorkspaceRepository(db).open({
      name: 'Draft',
      ownerKey: owner?.key as string,
    })
    return id
  }
  const options = { mode: 'production' as const, by: 'cli' }
  return {
    db,
    /** What reading `value` of an editor gives, as this kind keeps it. */
    as: (editor: string, value: unknown) =>
      kind === 'block' ? `${editor} ${JSON.stringify(value)}` : value,
    sync: (held: Held) => {
      release += 1
      return syncSchema(db, loaded(held), node(), { mode: 'development' })
    },
    /** The next release, checked, fixed and upgraded to. */
    release: (held: Held) => {
      const before = state()
      release += 1
      const [schema, at] = [loaded(held), node()]
      return {
        check: () => runCheck(db, schema, at, options),
        fix: () => runFix(db, schema, at, options),
        upgrade: (force?: string, policy: 'strict' | 'pending-allowed' = 'strict') =>
          runUpgrade(db, schema, at, {
            ...options,
            policy,
            ...(force ? { force } : {}),
          }),
        /** As the servers of the release before still read it. */
        beforeIt: async (key: string) =>
          heldBy(
            (await new DocumentRepository(db, { kind: ITEMS[kind], nodeState: before }).byKey(key))
              ?.values,
          ),
      }
    },
    there,
    make: async (editor: string, value: unknown, name = 'One', beside: readonly unknown[] = []) =>
      (
        await docs().create({
          key: crypto.randomUUID(),
          contentTypeKey: await typeKey('thing'),
          parentKey: null,
          componentKey: null,
          variants: [{ culture: null, segment: null, name }],
          values: await written(editor, value, beside),
          userId: 1,
        })
      ).key,
    save: async (key: string, editor: string, value: unknown, workspace?: number) =>
      docs(workspace).update({
        key,
        contentTypeKey: await typeKey('thing'),
        parentKey: null,
        variants: [{ culture: null, segment: null, name: 'One' }],
        values: await written(editor, value),
        userId: 1,
      }),
    read: async (key: string, workspace?: number) =>
      heldBy((await docs(workspace).byKey(key))?.values),
    live: async (key: string) => heldBy((await docs().byKeyPublished(key))?.values),
    publish: (key: string) => docs().publish(key, null),
    unpublish: (key: string) => docs().unpublish(key, null),
  }
}

const WAYS: Record<string, (editor: string) => Held> = {
  'its data type’s file has another editor': (editor) => ({ editor }),
  'it has another data type': (editor) => ({ editor, by: editor === TEXT ? 'one' : 'two' }),
}
const codes = (report: { outstanding: ReadonlyArray<{ code: string; kind: string }> }) =>
  report.outstanding.map((f) => `${f.kind} ${f.code}`)

for (const kind of KINDS)
  describe(`a field of a ${kind} type (${dialectUnderTest}, story 975)`, () => {
    for (const [way, as] of Object.entries(WAYS)) {
      test(`${way}: the check finds it, and the fix converts it`, async () => {
        const s = await site(kind)
        expect((await s.sync(as(TEXT))).action).toBe('applied')
        const key = await s.make(TEXT, '5')
        const next = s.release(as(NUMBER))
        expect(codes(await next.check())).toEqual(['auto value-conversion'])
        const fixed = await next.fix()
        expect(fixed.sync.action, fixed.sync.reason).toBe('applied')
        expect(codes(fixed.check)).toEqual([])
        expect(await next.beforeIt(key)).toBe(s.as(TEXT, '5') as string)
        expect((await next.upgrade()).action).toBe('upgraded')
        expect(await s.read(key)).toBe(s.as(NUMBER, 5) as number)
        expect(codes(await next.check())).toEqual([])
        await s.save(key, NUMBER, 7)
        expect(await s.read(key)).toBe(s.as(NUMBER, 7) as number)
      })

      test(`${way}: a value that can't be another's has to be settled first`, async () => {
        const s = await site(kind)
        await s.sync(as(TEXT))
        const key = await s.make(TEXT, 'five')
        const next = s.release(as(NUMBER))
        expect(codes(await next.check())).toEqual(['person value-lost'])
        expect((await next.fix()).skipped).toBe(1)
        expect((await next.upgrade()).action).toBe('refused')
        expect(await next.beforeIt(key)).toBe(s.as(TEXT, 'five') as string)
      })

      test(`${way}: in one go it is converted, or refused with why`, async () => {
        const s = await site(kind)
        await s.sync(as(TEXT))
        const key = await s.make(TEXT, '5')
        expect((await s.sync(as(NUMBER))).action).toBe('applied')
        expect(await s.read(key)).toBe(s.as(NUMBER, 5) as number)
        expect((await s.sync(as(TEXT))).action).toBe('applied')
        expect(await s.read(key)).toBe(s.as(TEXT, '5') as string)
        await s.save(key, TEXT, 'five')
        const refused = await s.sync(as(NUMBER))
        expect(refused.action).toBe('refused')
        expect(refused.reason).toContain('"Held"')
        expect(refused.reason).toContain('"One"')
        expect(await s.read(key)).toBe(s.as(TEXT, 'five') as string)
      })
    }

    for (const [other, value] of [
      [NUMBER, 5],
      [LONG_TEXT, '5'],
    ] as const)
      test(`changed to ${other} and back twice, it is converted each time`, async () => {
        const s = await site(kind)
        await s.sync({ editor: TEXT })
        const key = await s.make(TEXT, '5')
        for (let i = 0; i < 4; i++) {
          const [editor, by] = i % 2 ? [TEXT, 'one'] : [other, 'two']
          const next = s.release({ editor, by })
          expect(codes((await next.fix()).check)).toEqual([])
          expect((await next.upgrade()).action).toBe('upgraded')
          expect(await s.read(key)).toBe(s.as(editor, i % 2 ? '5' : value) as string)
        }
      })

    // A block's own value goes with its field at the next save, so nothing is left to bring back.
    if (kind !== 'block')
      test('taken away and brought back as another, it is found and converted', async () => {
        const s = await site(kind)
        await s.sync({ editor: TEXT })
        const key = await s.make(TEXT, '5')
        expect((await s.sync({})).action).toBe('applied')
        const next = s.release({ editor: NUMBER, by: 'two' })
        expect(codes(await next.check())).toEqual(['auto value-conversion'])
        expect(codes((await next.fix()).check)).toEqual([])
        expect((await next.upgrade()).action).toBe('upgraded')
        expect(await s.read(key)).toBe(5)
      })
  })

describe(`what a field given another editor holds next (${dialectUnderTest}, story 975)`, () => {
  test('text in what was a date', async () => {
    const s = await site('page')
    await s.sync({ editor: DATE })
    const key = await s.make(DATE, '2026-01-02 03:04:05')
    await s.sync({ editor: TEXT })
    expect(await s.read(key)).toBe('2026-01-02 03:04:05')
    await s.save(key, TEXT, 'In spring')
    expect(await s.read(key)).toBe('In spring')
  })

  test('long text in what was a text box', async () => {
    const s = await site('page')
    await s.sync({ editor: TEXT })
    const key = await s.make(TEXT, 'Short')
    await s.sync({ editor: LONG_TEXT })
    const long = 'word '.repeat(200)
    await s.save(key, LONG_TEXT, long)
    expect(await s.read(key)).toBe(long)
    // A text box may hold as much on this site as the field it was.
    expect((await s.sync({ editor: TEXT })).action).toBe('applied')
    await s.save(key, TEXT, `${long}more`)
    expect(await s.read(key)).toBe(`${long}more`)
  })

  test('long text in a text area given a text box of its own, which holds less', async () => {
    const s = await site('page')
    await s.sync({ editor: LONG_TEXT, by: 'two' })
    const key = await s.make(LONG_TEXT, 'word '.repeat(200))
    expect((await s.sync({ editor: TEXT })).action).toBe('refused')
    await s.save(key, LONG_TEXT, 'Short')
    expect((await s.sync({ editor: TEXT })).action).toBe('applied')
    expect(await s.read(key)).toBe('Short')
  })

  test('a live page’s value behind its draft is converted too, and one there refuses the change', async () => {
    const s = await site('page')
    await s.sync({ editor: TEXT })
    const key = await s.make(TEXT, '5')
    await s.publish(key)
    await s.save(key, TEXT, '6')
    expect((await s.sync({ editor: NUMBER })).action).toBe('applied')
    expect([await s.live(key), await s.read(key)]).toEqual([5, 6])
    await s.sync({ editor: TEXT })
    await s.save(key, TEXT, 'six')
    await s.publish(key)
    await s.save(key, TEXT, '6')
    expect((await s.sync({ editor: NUMBER })).action).toBe('refused')
    const next = s.release({ editor: NUMBER })
    expect(codes((await next.fix()).check)).toEqual(['person value-lost'])
    expect(codes(await next.check())).toEqual(['person value-lost'])
  })

  test('a value written on the old release after the fix is found and converted again', async () => {
    const s = await site('page')
    await s.sync({ editor: TEXT })
    const key = await s.make(TEXT, '5')
    const [before, type] = [
      new DocumentRepository(s.db, { nodeState: { version: '1.1.0', revision: '1' } }),
      await new ContentTypeRepository(s.db).byAlias('thing'),
    ]
    const next = s.release({ editor: NUMBER })
    await next.fix()
    await before.update({
      key,
      contentTypeKey: type?.key as string,
      parentKey: null,
      variants: [{ culture: null, segment: null, name: 'One' }],
      values: [{ alias: 'held', culture: null, segment: null, value: '8' }],
      userId: 1,
    })
    expect(codes(await next.check())).toEqual(['auto unconverted-value'])
    expect((await next.upgrade()).action).toBe('refused')
    expect(codes((await next.fix()).check)).toEqual([])
    expect((await next.upgrade()).action).toBe('upgraded')
    expect(await s.read(key)).toBe(8)
  })

  test('an upgrade forced over a value that can’t be converted goes ahead', async () => {
    const s = await site('page')
    await s.sync({ editor: TEXT })
    const [five, word] = [await s.make(TEXT, '5'), await s.make(TEXT, 'five', 'Two')]
    const next = s.release({ editor: NUMBER })
    await next.fix()
    expect((await next.upgrade()).action).toBe('refused')
    expect((await next.upgrade(undefined, 'pending-allowed')).action).toBe('refused')
    expect((await next.upgrade('agreed')).action).toBe('upgraded')
    expect([await s.read(five), await s.read(word)]).toEqual([5, undefined])
  })

  const bold = { markup: '<p><strong>Bold</strong></p>', blocks: null }
  const plain = { markup: 'plain', blocks: null }
  test('forced where both are kept alike, it reads empty (story 1142)', async () => {
    const s = await site('page')
    await s.sync({ editor: FORMATTED })
    const [draft, live, behind, down, fits, there] = [
      await s.make(FORMATTED, bold),
      await s.make(FORMATTED, bold, 'Live'),
      await s.make(FORMATTED, bold, 'Behind'),
      await s.make(FORMATTED, bold, 'Down'),
      await s.make(FORMATTED, plain, 'Fits'),
      await s.make(FORMATTED, plain, 'There'),
    ]
    for (const key of [live, behind, down, fits]) await s.publish(key)
    await s.unpublish(down)
    await s.save(behind, FORMATTED, plain)
    const workspace = await s.there()
    await s.save(there, FORMATTED, bold, workspace)
    const next = s.release({ editor: LONG_TEXT })
    await next.fix()
    expect((await next.upgrade()).action).toBe('refused')
    expect((await next.upgrade('agreed')).action).toBe('upgraded')
    const read = async (key: string) => [await s.read(key), await s.live(key)]
    expect(await read(draft)).toEqual([undefined, undefined])
    expect(await read(live)).toEqual([undefined, undefined])
    expect(await read(behind)).toEqual(['plain', undefined])
    expect(await read(down)).toEqual([undefined, undefined])
    expect(await read(fits)).toEqual(['plain', 'plain'])
    expect([await s.read(there), await s.read(there, workspace)]).toEqual(['plain', undefined])
  })

  test('and in a block, the others with it as they were (story 1142)', async () => {
    const s = await site('block')
    await s.sync({ editor: FORMATTED })
    const key = await s.make(FORMATTED, bold, 'One', [plain])
    await s.publish(key)
    const next = s.release({ editor: LONG_TEXT })
    await next.fix()
    expect((await next.upgrade()).action).toBe('refused')
    expect((await next.upgrade('agreed')).action).toBe('upgraded')
    const both = `${LONG_TEXT} null,${LONG_TEXT} "plain"`
    expect([await s.read(key), await s.live(key)]).toEqual([both, both])
  })
})

describe(`a data type’s editor in the back office (${dialectUnderTest}, story 975)`, () => {
  const started = async () => {
    const s = await operationsSite()
    served.push(s)
    return s
  }
  const dataType = (editorAlias: string, name = 'Kept') => ({
    name,
    editorAlias,
    editorUiAlias: `Umb.PropertyEditorUi.${editorAlias.replace('Umbraco.', '')}`,
    values: [],
  })
  type Item = { values: Array<{ alias: string; value: unknown }> }
  /** A page with `held` of a data type made there, and `words` beside it. */
  const paged = async (s: OperationsSite, editor: string, value: unknown) => {
    const kept = s.keyOf(await s.ok('POST', '/data-type', { ...dataType(editor), parent: null }))
    const type = await makeType(s, PAGE, undefined, {
      properties: [property('words', 'Words'), { ...property('held', 'Held', kept), sortOrder: 1 }],
    })
    const page = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: null,
        template: null,
        values: [
          { alias: 'words', culture: null, segment: null, value: 'Some' },
          { alias: 'held', culture: null, segment: null, value },
        ],
        variants: [{ culture: null, segment: null, name: 'One' }],
      }),
    )
    const heldIn = async (here?: string) =>
      (await s.read<Item>(`/document/${page}`, here)).values.find((v) => v.alias === 'held')?.value
    return { kept, type, page, heldIn }
  }

  test('a number made there is a number, as from a file', async () => {
    const s = await started()
    const { heldIn } = await paged(s, NUMBER, 5)
    expect(await heldIn()).toBe(5)
    const { heldIn: decimal } = await paged(s, 'Umbraco.Decimal', 1.5)
    expect(await decimal()).toBe(1.5)
  })

  test('given another, what pages hold is converted, or the save refused naming the page', async () => {
    const s = await started()
    const { kept, page, heldIn } = await paged(s, TEXT, '5')
    await s.ok('PUT', `/data-type/${kept}`, dataType(NUMBER))
    expect(await heldIn()).toBe(5)
    await s.ok('PUT', `/data-type/${kept}`, dataType(TEXT))
    expect(await heldIn()).toBe('5')
    const now = await s.read<Item>(`/document/${page}`)
    await s.ok('PUT', `/document/${page}`, {
      ...now,
      values: now.values.map((v) => (v.alias === 'held' ? { ...v, value: 'five' } : v)),
    })
    await s.refused('\\"One\\"', 'PUT', `/data-type/${kept}`, dataType(NUMBER))
    expect(await heldIn()).toBe('five')
    expect((await s.read<{ editorAlias: string }>(`/data-type/${kept}`)).editorAlias).toBe(TEXT)
  })

  test('a field given another data type is held to the same', async () => {
    const s = await started()
    const { type, heldIn } = await paged(s, TEXT, 'five')
    const other = s.keyOf(await s.ok('POST', '/data-type', dataType(NUMBER, 'Other')))
    const model = await s.read<{ properties: Array<{ alias: string }> }>(`/document-type/${type}`)
    await s.refused('\\"One\\"', 'PUT', `/document-type/${type}`, {
      ...model,
      properties: model.properties.map((p) =>
        p.alias === 'held' ? { ...p, dataType: { id: other } } : p,
      ),
    })
    expect(await heldIn()).toBe('five')
  })

  for (const [from, to, before, after] of [
    [TEXT, NUMBER, '5', 5],
    [LONG_TEXT, 'Umbraco.MultipleTextstring', 'a\nb', ['a', 'b']],
  ] as const)
    test(`${from} given ${to} in a workspace is read there, and published with what it holds`, async () => {
      const s = await started()
      const { kept, page, heldIn } = await paged(s, from, before)
      const here = await s.opened('Here')
      await s.ok('PUT', `/data-type/${kept}`, dataType(to), here)
      expect(await heldIn()).toEqual(before)
      expect(await heldIn(here)).toEqual(after as never)
      const now = await s.read<Item>(`/document/${page}`, here)
      await s.ok(
        'PUT',
        `/document/${page}`,
        {
          ...now,
          values: now.values.map((v) => (v.alias === 'words' ? { ...v, value: 'Other' } : v)),
        },
        here,
      )
      expect(await heldIn(here)).toEqual(after as never)
      await s.ok('POST', `/crombolo/crombolo/api/workspaces/${here}/publish`, {
        accept: [...ACCEPT, 'publishes-shared-draft'],
      })
      expect(await heldIn()).toEqual(after as never)
    })

  const given = async (s: OperationsSite, page: string, value: unknown, here?: string) => {
    const now = await s.read<Item>(`/document/${page}`, here)
    const values = now.values.map((v) => (v.alias === 'held' ? { ...v, value } : v))
    await s.ok('PUT', `/document/${page}`, { ...now, values }, here)
  }

  test('what is typed there after it is published as typed, and undoing it gives Main back what it had', async () => {
    const s = await started()
    const { kept, page, heldIn } = await paged(s, TEXT, '5')
    const here = await s.opened('Here')
    await s.ok('PUT', `/data-type/${kept}`, dataType(NUMBER), here)
    await given(s, page, 9, here)
    expect([await heldIn(), await heldIn(here)]).toEqual(['5', 9])
    await s.ok('POST', `/crombolo/crombolo/api/workspaces/${here}/publish`, {
      accept: [...ACCEPT, 'publishes-shared-draft'],
    })
    expect(await heldIn()).toBe(9)
    await closeChanges(s)
    const undone = await reverted(s, (await changesOf(s))[0] as string)
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await heldIn()).toBe('5')
  })

  test('given another in Main, what a workspace holds of it is converted, or it is refused', async () => {
    const s = await started()
    const { kept, page, heldIn } = await paged(s, TEXT, '5')
    const here = await s.opened('Here')
    await given(s, page, 'nine', here)
    await s.refused('\\"One\\"', 'PUT', `/data-type/${kept}`, dataType(NUMBER))
    expect([await heldIn(), await heldIn(here)]).toEqual(['5', 'nine'])
    await given(s, page, '9', here)
    await s.ok('PUT', `/data-type/${kept}`, dataType(NUMBER))
    expect([await heldIn(), await heldIn(here)]).toEqual([5, 9])
  })

  test('one that would lose what Main’s pages hold is refused in a workspace too', async () => {
    const s = await started()
    const { kept, heldIn } = await paged(s, TEXT, 'five')
    const here = await s.opened('Here')
    await s.refused('\\"One\\"', 'PUT', `/data-type/${kept}`, dataType(NUMBER), here)
    expect(await heldIn(here)).toBe('five')
  })
})
