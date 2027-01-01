/**
 * Story 975: a number, a yes or no, or a date of a data type made in the back office before 0.117.0
 * was kept as text. Migration 181 keeps it as a file's is, or leaves it whole for the check to name.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  DocumentRepository,
  MIGRATION_STATE_KEY,
  migrate,
  setMainCheckpoint,
  valuesAsTheyAreMigration,
} from '@crombolo/data'
import { loadSchemaDirectory, runCheck, runFix } from '@crombolo/schema'
import { dialectUnderTest, VALUES_AS_THEY_ARE_REWIND } from './support/db.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const open: OperationsSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

const COLUMN: Record<string, 'int_value' | 'decimal_value' | 'date_value'> = {
  'Umbraco.Integer': 'int_value',
  'Umbraco.TrueFalse': 'int_value',
  'Umbraco.Decimal': 'decimal_value',
  'Umbraco.DateTime': 'date_value',
}
const NONE = { int_value: null, decimal_value: null, date_value: null }

async function started() {
  const s = await operationsSite()
  open.push(s)
  const { db } = s.h.server
  const documents = () => new DocumentRepository(db, { nodeState: s.h.server.schema.nodeState })
  const idOf = async (key: string) =>
    Number(
      (
        await db.q
          .selectFrom('node')
          .select('id')
          .where('unique_id', '=', key)
          .executeTakeFirstOrThrow()
      ).id,
    )
  return {
    s,
    db,
    /** A live page with a value, its data type and what it holds as 0.116.0 kept them. */
    async before(editor: string, value: unknown, text: string) {
      const dataType = s.keyOf(
        await s.ok('POST', '/data-type', {
          name: s.fresh('Held'),
          editorAlias: editor,
          editorUiAlias: `Umb.PropertyEditorUi.${editor.replace('Umbraco.', '')}`,
          values: [],
          parent: null,
        }),
      )
      const type = await makeType(s, PAGE, undefined, {
        properties: [property('held', 'Held', dataType)],
      })
      const page = s.keyOf(
        await s.ok('POST', '/document', {
          documentType: { id: type },
          parent: null,
          template: null,
          values: [{ alias: 'held', culture: null, segment: null, value }],
          variants: [{ culture: null, segment: null, name: s.fresh('Page') }],
        }),
      )
      await s.ok('PUT', `/document/${page}/publish`, { publishSchedules: [{ culture: null }] })
      const types = db.q
        .selectFrom('property_type')
        .select('id')
        .where('data_type_id', '=', await idOf(dataType))
      await db.q
        .updateTable('property_value')
        .set({ ...NONE, text_value: text })
        .where('property_type_id', 'in', types)
        .execute()
      await db.q
        .updateTable('data_type')
        .set({ db_type: 'Ntext' })
        .where('node_id', '=', await idOf(dataType))
        .execute()
      return { dataType, page }
    },
    upgrade: async () => {
      for (const statement of VALUES_AS_THEY_ARE_REWIND) await db.exec(statement)
      await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
        valuesAsTheyAreMigration.from,
        MIGRATION_STATE_KEY,
      ])
      // An upgrade runs before anything watches Main for what is scheduled.
      setMainCheckpoint(db, { begin: async () => undefined })
      expect((await migrate(db, cromboloPlan, { by: 'test' })).applied).toEqual([
        'KeepValuesAsTheyAre',
        'AddChangesOnly',
        'AddWorkspaceUntil',
        'AddMovedFromMain',
        'AddPublishRequests',
        'AddUnfinishedWork',
        'AddServerPlace',
        'AddPublicBlobs',
        'AddChangeJobs',
        'AddKeptPlaces',
      ])
    },
    live: async (page: string) =>
      (await documents().byKeyPublished(page))?.values.find((v) => v.alias === 'held')?.value,
    stored: async (dataType: string) =>
      (
        await db.q
          .selectFrom('data_type')
          .select('db_type')
          .where('node_id', '=', await idOf(dataType))
          .executeTakeFirstOrThrow()
      ).db_type,
    columns: async (dataType: string, column: 'int_value' | 'decimal_value' | 'date_value') =>
      (
        await db.q
          .selectFrom('property_value as v')
          .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
          .select([`v.${column} as own`, 'v.text_value'])
          .where('p.data_type_id', '=', await idOf(dataType))
          .execute()
      ).map((row) => [row.own !== null, row.text_value]),
  }
}

describe(`values once kept as text (${dialectUnderTest}, story 975)`, () => {
  for (const [editor, value, text] of [
    ['Umbraco.Integer', 5, '5'],
    ['Umbraco.TrueFalse', true, 'true'],
    ['Umbraco.TrueFalse', false, 'false'],
    ['Umbraco.Decimal', 1.5, '1.5'],
    ['Umbraco.DateTime', '2026-01-02 03:04:05', '2026-01-02 03:04:05'],
  ] as const)
    test(`${editor} "${text}" is read as a file’s is after the upgrade`, async () => {
      const t = await started()
      const { dataType, page } = await t.before(editor, value, text)
      await t.upgrade()
      expect(await t.live(page)).toBe(value)
      const rows = await t.columns(dataType, COLUMN[editor] as 'int_value')
      expect(rows.length).toBeGreaterThan(0)
      expect(rows.every(([own, left]) => own === true && left === null)).toBe(true)
      await expectUndamaged(t.s.h)
    })

  test('one with a value that isn’t a number is left whole, named by the check, and put right once it is one', async () => {
    const t = await started()
    const { dataType, page } = await t.before('Umbraco.Integer', 5, '05')
    await t.upgrade()
    expect([await t.stored(dataType), await t.live(page)]).toEqual(['Ntext', '05'])
    const { config, schema } = t.s.h.server
    const files = () =>
      loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
    const node = { nodeId: 'cli', ...schema.nodeState }
    const said = async () =>
      (await runCheck(t.db, files(), node, { mode: 'development' })).findings
        .filter((f) => f.code === 'kept-as-text')
        .map((f) => [f.kind, f.subjectKey, f.message.includes('is not a number')])
    expect(await said()).toEqual([['person', dataType, true]])
    await t.db.q
      .updateTable('property_value')
      .set({ text_value: '5' })
      .where('text_value', '=', '05')
      .execute()
    expect(await said()).toEqual([['auto', dataType, false]])
    await runFix(t.db, files(), node, { mode: 'development', by: 'cli' })
    expect(await said()).toEqual([])
    expect([await t.stored(dataType), await t.live(page)]).toEqual(['Integer', 5])
  })

  test('a workspace’s copy goes with it', async () => {
    const t = await started()
    const { dataType, page } = await t.before('Umbraco.Integer', 5, '5')
    const here = await t.s.opened('Here')
    const now = await t.s.read<{ name: string }>(`/data-type/${dataType}`, here)
    await t.s.ok('PUT', `/data-type/${dataType}`, { ...now, name: 'Renamed' }, here)
    await t.upgrade()
    const held = async (where?: string) =>
      (
        await t.s.read<{ values: Array<{ alias: string; value: unknown }> }>(
          `/document/${page}`,
          where,
        )
      ).values.find((v) => v.alias === 'held')?.value
    expect([await held(), await held(here)]).toEqual([5, 5])
  })
})
