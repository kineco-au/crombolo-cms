/**
 * Story 511: a form's workflows became its handlers. Runs queued before the rename are still found.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  type Db,
  FormHandlerRunRepository,
  MIGRATION_STATE_KEY,
  migrate,
  STATE_SITE_FILES,
} from '@crombolo/data'
import {
  canConnect,
  dialectUnderTest,
  migratedDb,
  undoFormHandlerNames,
  undoFormsPlaceRetired,
  undoPageTemplatesDropped,
} from './support/db.ts'

describe(`migration 117 (${dialectUnderTest})`, () => {
  let db: Db | undefined
  afterEach(async () => {
    await db?.close()
    db = undefined
  })

  test('renames the tables, keeps their rows, and a run queued before is still there', async () => {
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
      'EmptyFormHandlerRuns',
      'AddEntryWork',
    ])

    expect(await new FormHandlerRunRepository(db).unfinished()).toEqual([
      { id: 'run-1', formAlias: 'contactUs', handlerName: 'Tell the team', state: 'pending' },
    ])
    expect(await db.query('SELECT form_key, handler_key, header FROM form_handler_secret')).toEqual(
      [{ form_key: 'form-1', handler_key: 'handler-1', header: 'Authorization' }],
    )
  })
})
