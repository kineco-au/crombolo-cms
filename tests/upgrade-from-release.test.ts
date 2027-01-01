/**
 * Story 080: a database as the previous release (0.20.0) left it upgrades to
 * this one, and the Upgrades and imports dashboard says so. The ledger summary it reads is
 * pure, so its rules are tested on hand-made rows.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  changesOnlyMigration,
  cromboloPlan,
  type Db,
  type LedgerRow,
  MIGRATION_STATE_KEY,
  migrate,
  readLedger,
  readState,
  STATE_CONTENT_APPLIED,
  STATE_KEPT_PLACES,
  seedIdentity,
} from '@crombolo/data'
import { summariseUpgrades, VERSION } from '@crombolo/server'
import { staged } from './support/change-only.ts'
import { CHANGES_ONLY_REWIND, migratedDb, undoMediaAccess } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import { closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

const row = (id: number, appliedAt: string, extra: Partial<LedgerRow> = {}): LedgerRow => ({
  id,
  name: `Step${id}`,
  kind: 'expand',
  appliedAt,
  durationMs: 1,
  note: 'release 0.11.0',
  bundle: null,
  ...extra,
})

describe('summarising the ledger', () => {
  test('nothing ran: neither installed nor upgraded', () => {
    expect(summariseUpgrades([], '0.12.0')).toEqual({
      version: '0.12.0',
      installedAt: null,
      lastUpgrade: null,
    })
  })

  test('one run from the start is an install, not an upgrade', () => {
    const summary = summariseUpgrades(
      [row(1, '2026-10-01T10:00:00Z'), row(2, '2026-10-01T10:00:01Z')],
      '0.11.0',
    )
    expect(summary.installedAt).toBe('2026-10-01T10:00:00.000Z')
    expect(summary.lastUpgrade).toBeNull()
  })

  test('a later run is the last upgrade: when, to which release, and how many steps', () => {
    const summary = summariseUpgrades(
      [
        row(1, '2026-10-01T10:00:00Z'),
        row(2, '2026-10-15T09:00:00Z', { note: 'release 0.12.0' }),
        row(3, '2026-10-15T09:00:02Z', { note: 'release 0.12.0' }),
      ],
      '0.12.0',
    )
    expect(summary.lastUpgrade).toEqual({
      at: '2026-10-15T09:00:02.000Z',
      release: '0.12.0',
      steps: 2,
    })
  })

  test("a bundle's steps and value migrations are not the framework's upgrades", () => {
    const summary = summariseUpgrades(
      [
        row(1, '2026-10-01T10:00:00Z'),
        row(2, '2026-10-15T09:00:00Z', { bundle: 'forms' }),
        row(3, '2026-10-15T09:00:00Z', { kind: 'value' }),
      ],
      '0.12.0',
    )
    expect(summary.lastUpgrade).toBeNull()
  })
})

/**
 * Puts a current database back the way 0.34.0 left it, a day ago: before media
 * permissions (050), the media paging indexes (051) and members' uploads (052).
 */
async function asPreviousRelease(db: Db): Promise<void> {
  await undoMediaAccess(db)
  await db.exec("DELETE FROM migration_history WHERE name = 'AddMediaAccess'")
  await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
    STATE_CONTENT_APPLIED,
    MIGRATION_STATE_KEY,
  ])
  const yesterday = new Date(Date.now() - 24 * 3600_000).toISOString()
  await db.exec(`UPDATE migration_history SET applied_at = ?`, [
    db.dialect.name === 'postgres' ? yesterday : yesterday.replace('T', ' ').slice(0, 19),
  ])
}

const dbs: Db[] = []
const harnesses: Harness[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
  while (harnesses.length > 0) await harnesses.pop()?.db.close()
  await closeSites()
})

describe('upgrading from the previous release', () => {
  test('applies only what is new, records it, and the summary calls it an upgrade', async () => {
    const db = await migratedDb()
    dbs.push(db)
    await seedIdentity(db, {
      admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
      hashPassword,
      passwordConfig: passwordConfigJson(),
    })
    await asPreviousRelease(db)
    expect(await readState(db)).toBe(STATE_CONTENT_APPLIED)

    const result = await migrate(db, cromboloPlan, { by: 'upgrade' })
    expect(result.applied).toEqual([
      'AddMediaAccess',
      'AddMediaPagingIndexes',
      'AddMediaMemberUploads',
      'AddMediaMemberGrants',
      'AddBundleGrants',
      'AddJobs',
      'DisableBundles',
      'AddSiteSettingsTypes',
      'AddBundleSchemaPicks',
      'AddFormLibrary',
      'MoveBundlesIntoSettings',
      'AddRemoteTrust',
      'AddMediaTreeOrder',
      'AddSearchRemovals',
      'AddImageAltText',
      'AddTransferRunBundleType',
      'AddBundleGrantReach',
      'AddExtensionSettings',
      'AddBundleKind',
      'AddTrustedSigners',
      'AddContentTypeSeo',
      'AddBundleGrantDelegate',
      'AddExtensionActivity',
      'AddFormWorkflowSecrets',
      'AddUserGroupOwners',
      'PruneGroupPermissions',
      'DropUserStartNodes',
      'AddSessionViewAs',
      'AddCliTokens',
      'AddRemoteExchange',
      'AddExchangeActor',
      'RenameSingleUseToken',
      'AddWorkspaces',
      'AddContentPlaces',
      'AddWorkspaceMerge',
      'AddWorkspaceSchema',
      'AddChanges',
      'AddWorkspaceLinks',
      'AddChangeTransfer',
      'AddEnvironmentValues',
      'AddWorkspacePrivacy',
      'AddServedChanges',
      'AddWorkspaceProcesses',
      'AddWorkspaceConflictsRaised',
      'AddChangeSources',
      'AddGroupStartKeys',
      'AddWorkspaceErrors',
      'AddWorkspaceSchedules',
      'AddWorkspacePlaces',
      'AddWorkspaceDescription',
      'PutUsersInSettings',
      'KeysPerWorkspace',
      'AddServiceAccountSecrets',
      'AddMemberPasswordReset',
      'RenameWebhookEvents',
      'AddMemberManager',
      'AddSharedLinks',
      'AddWorkspaceGroups',
      'FileTypeWording',
      'AddWorkspaceColour',
      'AddSentBackChanges',
      'AddExtensionItems',
      'AddWorkspaceAccess',
      'DeriveTemplateKeys',
      'AddPushDecisionComments',
      'AddPublishVersionNames',
      'AddSiteFiles',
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
      'DropOldForms',
      'AddWorkspaceHolds',
      'AddWorkspaceNowLive',
      'AddPublishedNames',
      'AddWorkspaceGoLive',
      'AddScheduledClashes',
      'AddWorkspaceReleases',
      'AddDeveloperReports',
      'AddSessionSignedInWith',
      'AddExtensionJobs',
      'AddMediaLanguages',
      'AddCustomTablesNames',
      'AddRejectionThreads',
      'AddPersonPictures',
      'AddUserHandles',
      'AddKeptBases',
      'RestoredAsDrafts',
      'AddFoldersInBin',
      'AddCompositionOrder',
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
    expect(await readState(db)).toBe(STATE_KEPT_PLACES)
    const summary = summariseUpgrades(await readLedger(db), VERSION)
    expect(summary.lastUpgrade).toMatchObject({ release: '0.118.0', steps: 141 })
  })

  test('a change staged from another site before the upgrade is one with no workspace after it', async () => {
    const s = await site()
    const page = await s.page('note', 'Note')
    const key = await staged(s, 'Spring', [[page, 'Note again']])
    for (const statement of CHANGES_ONLY_REWIND) await s.db.exec(statement)
    await s.db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
      changesOnlyMigration.from,
      MIGRATION_STATE_KEY,
    ])
    expect((await migrate(s.db, cromboloPlan, { by: 'test' })).applied).toEqual([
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
    const { items } = await s.admin.json<{ items: Array<{ key: string; changeOnly?: boolean }> }>(
      WORKSPACES,
    )
    expect(items.find((w) => w.key === key)?.changeOnly).toBe(true)
    await s.ok(await s.merge(s.admin, key))
    expect((await s.inMain(page)).body).toBe('Note again')
  }, 60_000)

  test('the Upgrades and imports dashboard reports the version, the install and the last upgrade', async () => {
    const h = await signedInServer()
    harnesses.push(h)
    const report = await h.json<{
      upgrades: { version: string; installedAt: string | null; lastUpgrade: unknown }
    }>(`${BACKOFFICE}/crombolo/api/change-report`)
    expect(report.upgrades.version).toBe(VERSION)
    expect(report.upgrades.installedAt).not.toBeNull()
    // Postgres test databases keep their ledger between tests, so whether this
    // one reads as upgraded depends on the run; that it reads its own ledger does not.
    expect(report.upgrades).toEqual(summariseUpgrades(await readLedger(h.server.db), VERSION))
  })
})
