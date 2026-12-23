/**
 * Story 511: a form's workflows are its handlers. Runs queued before the rename still work.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  cromboloPlan,
  type Db,
  FormHandlerRepository,
  FormHandlerSecretRepository,
  MIGRATION_STATE_KEY,
  migrate,
  STATE_SITE_FILES,
} from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import {
  canConnect,
  dialectUnderTest,
  migratedDb,
  undoFormHandlerNames,
  undoFormsPlaceRetired,
  undoPageTemplatesDropped,
} from './support/db.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const FORM = (key: 'handlers' | 'workflows') => `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  name: 'Contact us',
  storeEntries: true,
  pages: [{ groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email' }] }] }],
  get ${key}() {
    return [{ type: 'sendEmail', name: 'Tell the team', settings: { to: 'team@example.com' } }]
  },
})
`

describe('a form file', () => {
  const dirs: string[] = []
  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  })
  const load = (text: string) => {
    const site = mkdtempSync(join(process.cwd(), 'output', 'form-handlers-'))
    dirs.push(site)
    writeFiles(site, { 'schema/schema.ts': SCHEMA_TS, 'components/forms/contactUs.form.ts': text })
    return loadSchemaDirectory(join(site, 'schema'))
  }

  test('says its handlers as handlers', () => {
    const loaded = load(FORM('handlers'))
    expect(loaded.problems).toEqual([])
    expect(loaded.set.forms?.[0]?.handlers).toMatchObject([
      { type: 'sendEmail', name: 'Tell the team' },
    ])
  })

  test('one saying workflows is refused, naming the key', () => {
    const loaded = load(FORM('workflows'))
    expect(loaded.problems.map((p) => `${p.path}: ${p.message}`).join('\n')).toContain('workflows')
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
    await undoFormsPlaceRetired(db)
    await undoPageTemplatesDropped(db)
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

    expect((await migrate(db, cromboloPlan)).applied).toEqual([
      'RenameFormWorkflowsToHandlers',
      'DropPageTemplates',
      'RetireFormsPlace',
      'AddCommerceHandles',
      'AddCommerceCustomerSignIns',
      'AddVersionHistory',
      'AddChangePublishedBefore',
      'AddPageComments',
      'AddSiteSearchFilters',
      'AddTranslationJobs',
      'AddPropertyAfterVersion',
      'AddCommerceIdTokens',
      'AddSiteSearchPhrases',
      'AddDefaultLanguagePages',
      'ConvertDataTypeSettings',
      'AddSearchQueueOutside',
      'AddSearchSynonyms',
      'AddGroupSharedFieldsAndBlueprints',
      'GiveLibraryGroupsTheirLibrary',
      'AddTranslationService',
      'RenameWorkspacesCalledMain',
      'AddAgentSignIn',
      'AddRemoteTrustRuleGroups',
      'RenameAreasAndPermissions',
      'AddWorkspaceRequests',
      'AddWorkspaceMarks',
      'AddMergedComments',
      'AddWorkspaceHandovers',
      'TakeWorkflowsOutOfWorkspaces',
      'AddApprovalNotices',
      'NameOwnWorkspaces',
      'AddRolledBackTo',
      'AddAnalyticsFigures',
      'AddMergeChoices',
      'KeepWebhooksInTheDatabase',
      'RemoveRequestsForOnePage',
      'GiveWorkspacesMainsActions',
      'AddJobPlaces',
      'AddScratchRecords',
      'AddScratchRecordPeople',
      'AddLinkedWorkspaces',
      'AddFormTypes',
      'MarkSensitiveAnswers',
    ])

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
