/**
 * Story 975: every built-in editor given to a field of every other. What was written before and what
 * is written after are both read back right, or the change is refused before anything is written.
 * `CROMBOLO_PAIRS=say` prints what each does.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import { editorAlias18, VALUE_EDITORS } from '@crombolo/core'
import {
  ContentTypeRepository,
  cromboloPlan,
  type Db,
  DocumentRepository,
  migrate,
  type NodeSchemaState,
  seedContent,
  seedIdentity,
} from '@crombolo/data'
import { loadSchemaDirectory, syncSchema } from '@crombolo/schema'
import { canConnect, dialectUnderTest, freshDb } from './support/db.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const KEY = '7f0c1f0e-5d1b-4a86-8c57-2f8d7b1a9c01'
const PICK = [{ key: KEY, mediaKey: KEY, mediaTypeAlias: '', crops: [], focalPoint: null }]
const BLOCKS = (layout: string) => ({
  contentData: [],
  settingsData: [],
  expose: [],
  layout: { [layout]: [] },
})

/** A value of each, as its editor sends it, that says as much as it can and still be another's. */
const SAMPLES: Record<string, unknown> = {
  'Umbraco.TextBox': '5',
  'Umbraco.TextArea': '5',
  'Umbraco.MarkdownEditor': '5',
  'Umbraco.EmailAddress': 'ann@example.com',
  'Umbraco.Plain.String': '5',
  'Umbraco.Label': '5',
  'Umbraco.RichText': { markup: '5', blocks: null },
  'Umbraco.Integer': 1,
  'Umbraco.Decimal': 1.5,
  'Umbraco.TrueFalse': true,
  'Umbraco.DateTime': '2026-01-02 03:04:05',
  'Umbraco.DateOnly': { date: '2026-01-02', timeZone: null },
  'Umbraco.TimeOnly': { date: '03:04:00', timeZone: null },
  'Umbraco.DateTimeUnspecified': { date: '2026-01-02T03:04:00', timeZone: null },
  'Umbraco.DateTimeWithTimeZone': { date: '2026-01-02T03:04:05+01:00', timeZone: 'Europe/Paris' },
  'Umbraco.MultipleTextstring': ['one'],
  'Umbraco.Tags': ['one'],
  'Umbraco.CheckBoxList': ['one'],
  'Umbraco.DropDown.Flexible': ['one'],
  'Umbraco.DropDown.Single': ['one'],
  'Umbraco.RadioButtonList': 'one',
  'Umbraco.ColorPicker.EyeDropper': '#ff0000',
  'Umbraco.ColorPicker': { value: 'ff0000', label: 'Red' },
  'Umbraco.ContentPicker': `umb://document/${KEY.replaceAll('-', '')}`,
  'Umbraco.DocumentPicker.Multiple': [{ type: 'document', unique: KEY }],
  'Umbraco.ElementPicker': [KEY],
  'Umbraco.EntityDataPicker': { ids: ['a'] },
  'Umbraco.ImageCropper': { src: '/media/a.png', crops: [], focalPoint: null },
  'Umbraco.MediaPicker3': PICK,
  'Umbraco.MediaPicker.Single': PICK,
  'Umbraco.MemberGroupPicker': KEY,
  'Umbraco.MemberPicker': `umb://member/${KEY.replaceAll('-', '')}`,
  'Umbraco.MemberPicker.Multiple': [KEY],
  'Umbraco.MultiNodeTreePicker': `umb://document/${KEY.replaceAll('-', '')}`,
  'Umbraco.MultiUrlPicker': [{ name: 'Out', url: 'https://example.com', type: 'external' }],
  'Umbraco.UrlPicker.Single': [{ name: 'Out', url: 'https://example.com', type: 'external' }],
  'Umbraco.Slider': { from: 1, to: 1 },
  'Umbraco.Slider.Range': { from: 1, to: 1 },
  'Umbraco.UploadField': { src: '/media/a.pdf' },
  'Umbraco.UserPicker': '1',
  'Umbraco.BlockList': BLOCKS('Umbraco.BlockList'),
  'Umbraco.BlockGrid': BLOCKS('Umbraco.BlockGrid'),
  'Umbraco.SingleBlock': BLOCKS('Umbraco.SingleBlock'),
  'Crombolo.FormPicker': KEY,
  'Crombolo.Commerce.Products': [{ handle: 'a' }],
  'Crombolo.Commerce.Collection': { handle: 'a' },
}
const EDITORS = Object.keys(SAMPLES)

/** What a value says, whichever editor has it. */
function saying(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value === true) return '1'
  if (value === false) return '0'
  if (Array.isArray(value)) return value.map(saying).join('\n')
  if (typeof value !== 'object') {
    const text = String(value)
    if (text === 'true' || text === 'false') return text === 'true' ? '1' : '0'
    return text.replace(/^(\d{4}-\d{2}-\d{2})T/, '$1 ').replace(/ 00:00:00$/, '')
  }
  const held = value as Record<string, unknown>
  if ('markup' in held) return saying(held.markup)
  if ('date' in held && !held.timeZone) return saying(held.date)
  return JSON.stringify(value)
}

/** What values of these say, where they are values of theirs. */
const WRITTEN: Record<string, RegExp> = {
  'Umbraco.EmailAddress': /^[^@]+@[^@]+$/,
  'Umbraco.DateTime': /^\d{4}-\d{2}-\d{2}/,
  'Umbraco.DateOnly': /^\d{4}-\d{2}-\d{2}$/,
  'Umbraco.TimeOnly': /^\d{2}:\d{2}/,
  'Umbraco.DateTimeUnspecified': /^\d{4}-\d{2}-\d{2}/,
  'Umbraco.DateTimeWithTimeZone': /\+01:00/,
  'Umbraco.RadioButtonList': /^(one|two)$/,
  'Umbraco.CheckBoxList': /^(one|two)$/,
  'Umbraco.DropDown.Flexible': /^(one|two)$/,
  'Umbraco.DropDown.Single': /^(one|two)$/,
  'Umbraco.ColorPicker.EyeDropper': /^#/,
}

/** Those whose values point at something, or are made in a way only they know: never another's. */
const APART = new Set(
  [
    'BlockGrid BlockList ColorPicker ContentPicker DocumentPicker.Multiple ElementPicker',
    'EntityDataPicker ImageCropper MediaPicker3 MemberGroupPicker MemberPicker',
    'MemberPicker.Multiple MultiNodeTreePicker MultiUrlPicker SingleBlock Slider UploadField',
    'UserPicker',
  ]
    .join(' ')
    .split(' ')
    .map((name) => `Umbraco.${name}`)
    .concat('Crombolo.FormPicker', 'Crombolo.Commerce.Products', 'Crombolo.Commerce.Collection'),
)
const another = (from: string, to: string) =>
  editorAlias18(from) !== editorAlias18(to) &&
  (APART.has(editorAlias18(from)) || APART.has(editorAlias18(to)))

/** The kind of thing a value is, down to the names in it. */
function shapeOf(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length > 0 ? shapeOf(value[0]) : ''}]`
  if (value === null || typeof value !== 'object') return typeof value
  return `{${Object.keys(value).sort().join()}}`
}

const STATE: NodeSchemaState = { version: '1.0.0', revision: '1' }
const node = { nodeId: 'pairs', ...STATE }
const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const db of open.splice(0)) await db.close().catch(() => {})
})
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const field = (i: number) => `field${i}`
const OPTIONS = "config: { items: ['one', 'two'] }, "

function schemaDir(editors: readonly string[]): string {
  const root = mkdtempSync(join(process.cwd(), 'output', 'pairs-'))
  dirs.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  const files: Record<string, string> = { 'schema/schema.ts': schemaTs('1.0.0') }
  for (const [i, editor] of editors.entries())
    files[`components/data-types/held${i}.type.ts`] =
      `import { dataType } from '@crombolo/crombolo/schema'

export const held${i} = dataType({ name: 'Held ${i}', editor: '${editor}', ${/DropDown|CheckBox|Radio/.test(editor) ? OPTIONS : ''}})
`
  files['components/content-types/thing.type.ts'] =
    `import { pageType } from '@crombolo/crombolo/schema'
${editors.map((_, i) => `import { held${i} } from '../data-types/held${i}.type.ts'`).join('\n')}

export const thing = pageType({
  name: 'Thing',
  allowAtRoot: true,
  properties: {
${editors.map((_, i) => `    ${field(i)}: { type: held${i}, name: 'Field ${i}' },`).join('\n')}
  },
})
`
  writeFiles(root, files)
  return join(root, 'schema')
}

const sync = (db: Db, editors: readonly string[]) =>
  syncSchema(db, loadSchemaDirectory(schemaDir(editors)), node, {
    mode: 'development',
  })

type Outcome = 'right' | 'blank' | 'other' | 'refused' | 'failed'

async function given(
  to: string,
): Promise<Array<{ from: string; before: Outcome; after: Outcome }>> {
  const db = await freshDb()
  open.push(db)
  await migrate(db, cromboloPlan)
  await seedIdentity(db, {
    admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
    hashPassword,
    passwordConfig: passwordConfigJson(),
  })
  await seedContent(db)
  const first = await sync(db, EDITORS)
  expect(first.action, first.reason).toBe('applied')
  const type = await new ContentTypeRepository(db).byAlias('thing')
  const repo = new DocumentRepository(db, { nodeState: STATE, nodeId: 'pairs' })
  const value = (alias: string, value: unknown) => ({ alias, culture: null, segment: null, value })
  const variants = [{ culture: null, segment: null, name: 'Page' }]
  const { key } = await repo.create({
    key: crypto.randomUUID(),
    contentTypeKey: type?.key as string,
    parentKey: null,
    componentKey: null,
    variants,
    values: EDITORS.map((editor, i) => value(field(i), SAMPLES[editor])),
    userId: 1,
  })
  await repo.publish(key, null)
  const held = async () =>
    new Map(((await repo.byKey(key))?.values ?? []).map((v) => [v.alias, v.value]))
  const was = await held()

  // Refused whole, naming each field; the others are changed after.
  const refused = new Set<number>()
  let changed = await sync(
    db,
    EDITORS.map(() => to),
  )
  if (changed.action === 'refused') {
    for (const [, i] of (changed.reason ?? '').matchAll(/"Field (\d+)"/g)) refused.add(Number(i))
    expect(refused.size, changed.reason).toBeGreaterThan(0)
    expect(await held()).toEqual(was)
    changed = await sync(
      db,
      EDITORS.map((editor, i) => (refused.has(i) ? editor : to)),
    )
    const all = refused.size === EDITORS.length - 1 ? 'skipped-same' : 'applied'
    expect(changed.action, changed.reason).toBe(all)
  }
  const now = await held()
  const shape = shapeOf(was.get(field(EDITORS.indexOf(to))))
  const said = (got: unknown, wanted: unknown): Outcome => {
    if (got === undefined || got === null) return 'blank'
    const fits = shapeOf(got) === shape && (WRITTEN[to]?.test(saying(got)) ?? true)
    return fits && saying(got) === saying(wanted) ? 'right' : 'other'
  }
  const written = new Map<number, Outcome>()
  for (const [i] of EDITORS.entries()) {
    if (refused.has(i)) continue
    const values = [...(await held())]
      .filter(([alias]) => alias !== field(i))
      .map(([alias, held]) => value(alias, held))
    try {
      await repo.update({
        key,
        contentTypeKey: type?.key as string,
        parentKey: null,
        variants,
        values: [...values, value(field(i), SAMPLES[to])],
        userId: 1,
      })
      written.set(i, said((await held()).get(field(i)), SAMPLES[to]))
    } catch {
      written.set(i, 'failed')
    }
  }
  const before = (from: string, i: number): Outcome => {
    const outcome = said(now.get(field(i)), was.get(field(i)))
    return outcome === 'right' && another(from, to) ? 'other' : outcome
  }
  return EDITORS.map((from, i) => ({
    from,
    before: refused.has(i) ? 'refused' : before(from, i),
    after: refused.has(i) ? 'refused' : (written.get(i) as Outcome),
  }))
}

describe(`an editor given to a field of another (${dialectUnderTest}, story 975)`, () => {
  beforeAll(async () => {
    if (!(await canConnect())) throw new Error(`cannot connect to ${dialectUnderTest}`)
  })
  test('every built-in editor with a value is tried', () => {
    expect(VALUE_EDITORS.filter((editor) => !EDITORS.includes(editor))).toEqual([])
  })

  for (const to of EDITORS)
    test(`${to}: old and new values are read right, or it is refused`, async () => {
      const found = await given(to)
      if (Bun.env.CROMBOLO_PAIRS === 'say')
        for (const one of found) console.log(`PAIR ${JSON.stringify({ ...one, to })}`)
      const wrong = found.filter(
        ({ before, after }) => !(before === 'refused' || (before === 'right' && after === 'right')),
      )
      expect(wrong.map((w) => `${w.from}: before ${w.before}, after ${w.after}`)).toEqual([])
    }, 60_000)
})
