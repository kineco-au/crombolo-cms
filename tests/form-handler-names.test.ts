/**
 * Story 511: a form's workflows are its handlers. Old files, bundles and queued runs
 * from before the rename still work.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { BUILT_IN_FORM_TYPES } from '@crombolo/core'
import {
  cromboloPlan,
  type Db,
  FormHandlerRepository,
  FormHandlerSecretRepository,
  MIGRATION_STATE_KEY,
  migrate,
  STATE_SITE_FILES,
} from '@crombolo/data'
import { parseForm, writeForm } from '@crombolo/schema'
import { collectFormTypes, type FormHandlerTypeDefinition } from '@crombolo/server'
import { canConnect, dialectUnderTest, migratedDb, undoFormHandlerNames } from './support/db.ts'

const FORM = (key: 'handler' | 'workflow') => `[form]
alias = "contactUs"
name = "Contact us"
store-entries = true

[[page]]

  [[page.group]]

    [[page.group.field]]
    alias = "email"
    type = "email"
    caption = "Email"

[[${key}]]
type = "sendEmail"
name = "Tell the team"

[${key}.settings]
to = "team@example.com"
`

describe('a form file', () => {
  test('is written with [[handler]], and one with [[workflow]] reads the same', () => {
    const written = parseForm('contact.toml', FORM('handler'))
    const old = parseForm('contact.toml', FORM('workflow'))
    expect(written.problems).toEqual([])
    expect(old.problems).toEqual([])
    expect(old.value).toEqual(written.value)
    expect(old.value?.handlers).toMatchObject([{ type: 'sendEmail', name: 'Tell the team' }])
    const out = writeForm(old.value as NonNullable<typeof old.value>)
    expect(out).toContain('[[handler]]')
    expect(out).not.toContain('workflow')
  })

  test('holding both is refused', () => {
    const both = parseForm(
      'contact.toml',
      `${FORM('handler')}\n[[workflow]]\ntype = "sendEmail"\nname = "Again"\n`,
    )
    expect(both.value).toBeUndefined()
    expect(both.problems.map((p) => p.message)).toContain(
      'write the handlers as [[handler]] only, not [[workflow]] as well',
    )
  })
})

describe("a bundle's handler types", () => {
  const crm = (type: string): FormHandlerTypeDefinition => ({
    type,
    label: 'Hand off to the CRM',
    run: () => ({ ok: true }),
  })

  test('are read from forms.handlers, and from forms.workflows as before', () => {
    const collected = collectFormTypes([
      { id: 'new-names', forms: { handlers: [crm('crmHandoff')] } },
      { id: 'old-names', forms: { workflows: [crm('crmLegacy')] } },
    ])
    expect(collected.problems).toEqual([])
    expect([...collected.handlers.keys()].sort()).toEqual(['crmHandoff', 'crmLegacy'])
    expect(collected.types.handlers.get('crmLegacy')?.bundle).toBe('old-names')
    expect(BUILT_IN_FORM_TYPES.handlers.has('sendEmail')).toBe(true)
  })
})

describe(`migration 117 (${dialectUnderTest})`, () => {
  let db: Db | undefined
  afterEach(async () => {
    await db?.close()
    db = undefined
  })

  test('renames the tables, keeps their rows, and a run queued before still runs', async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    db = await migratedDb()
    await undoFormHandlerNames(db)
    await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
      STATE_SITE_FILES,
      MIGRATION_STATE_KEY,
    ])
    const at = '2026-01-01 00:00:00'
    await db.exec(
      `INSERT INTO form_workflow_run (id, form_key, form_alias, workflow_name, workflow_type, run_on,
         entry_id, payload, state, attempts, run_after, create_date, update_date)
       VALUES ('run-1', 'form-1', 'contactUs', 'Tell the team', 'sendEmail', 'submit',
         NULL, '[]', 'pending', 0, ?, ?, ?)`,
      [at, at, at],
    )
    await db.exec(
      `INSERT INTO form_workflow_secret (form_key, workflow_key, header, sealed, url, set_at)
       VALUES ('form-1', 'handler-1', 'Authorization', 'sealed', 'https://crm.example', ?)`,
      [at],
    )

    expect((await migrate(db, cromboloPlan)).applied).toEqual(['RenameFormWorkflowsToHandlers'])

    const [due] = await new FormHandlerRepository(db).due(new Date())
    expect(due).toMatchObject({
      id: 'run-1',
      handlerName: 'Tell the team',
      handlerType: 'sendEmail',
      state: 'pending',
    })
    expect(await new FormHandlerRepository(db).claim('run-1')).toMatchObject({ id: 'run-1' })
    const secrets = await new FormHandlerSecretRepository(db).of('form-1', 'handler-1')
    expect([...secrets.keys()]).toEqual(['Authorization'])
  })
})
