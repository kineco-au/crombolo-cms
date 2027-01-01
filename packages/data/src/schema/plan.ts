/**
 * The migration chain. Append new migrations; never edit a released one.
 *
 * Every step here declares `release: '0.3.0'`, because 0.3.0 is the first release
 * there has ever been: nothing was published before the repository was split, so
 * none of these shipped in any earlier version, whatever the numbers said while
 * they were being written.
 *
 * `release` is compared between a contract and the expand it removes — a
 * contract may only take away what an *earlier* release added — and a contract
 * may only ship in a major (`x.0.0`), because every minor and patch is rolled
 * under live nodes. The first contract will therefore name 1.0.0 at the earliest.
 */

import { MigrationPlan } from '../migrations.ts'
import { agentSignInMigration } from './agent-sign-in.ts'
import { analyticsFiguresMigration } from './analytics-figures.ts'
import { approvalNoticesMigration } from './approval-notices.ts'
import { approvalSchedulesMigration } from './approval-schedules.ts'
import { approvalsMigration } from './approvals.ts'
import { areaNamesMigration } from './area-names.ts'
import { assistantMigration } from './assistant.ts'
import { auditLogMigration } from './audit-log.ts'
import { bundleComponentsMigration } from './bundle-components.ts'
import { bundleGrantDelegateMigration } from './bundle-grant-delegate.ts'
import { bundleGrantReachMigration } from './bundle-grant-reach.ts'
import { bundleGrantsMigration } from './bundle-grants.ts'
import { bundleKindMigration } from './bundle-kind.ts'
import { bundlePackageMigration } from './bundle-package.ts'
import { bundleSchemaPicksMigration } from './bundle-schema-picks.ts'
import { bundlesDisabledMigration } from './bundles-disabled.ts'
import { bundlesInSettingsMigration } from './bundles-in-settings.ts'
import { bundlesRenameMigration } from './bundles-rename.ts'
import { changeJobsMigration } from './change-jobs.ts'
import { changePublishedBeforeMigration } from './change-published-before.ts'
import { changeReportMigration } from './change-report.ts'
import { changeSourcesMigration } from './change-sources.ts'
import { changeTransferMigration } from './change-transfer.ts'
import { changesMigration } from './changes.ts'
import { changesOnlyMigration } from './changes-only.ts'
import { cliTokensMigration } from './cli-tokens.ts'
import { clientIdPrefixMigration } from './client-id-prefix.ts'
import { commerceCustomerSignInsMigration } from './commerce-customer-sign-ins.ts'
import { commerceHandlesMigration } from './commerce-handles.ts'
import { commerceIdTokensMigration } from './commerce-id-tokens.ts'
import { compositionOrderMigration } from './composition-order.ts'
import { contentMigration } from './content.ts'
import { contentAppliedMigration } from './content-applied.ts'
import { contentCheckpointMigration } from './content-checkpoint.ts'
import { contentEditingMigration } from './content-editing.ts'
import { contentEventsMigration } from './content-events.ts'
import { contentNotificationsMigration } from './content-notifications.ts'
import { contentPlacesMigration } from './content-places.ts'
import { contentTypeSeoMigration } from './content-type-seo.ts'
import { createdPackagesMigration } from './created-packages.ts'
import { dataTypeSettingsMigration } from './data-type-settings.ts'
import { defaultLanguagePagesMigration } from './default-language-pages.ts'
import { deliveryMemberTokensMigration } from './delivery-member-tokens.ts'
import { developerReportsMigration } from './developer-reports.ts'
import { diagnosticsMigration } from './diagnostics.ts'
import { dropAssistantMigration } from './drop-assistant.ts'
import { elementsMigration } from './elements.ts'
import { entryAnswersMarkedMigration } from './entry-answers-marked.ts'
import { entryWorkMigration } from './entry-work.ts'
import { environmentValuesMigration } from './environment-values.ts'
import { exchangeActorMigration } from './exchange-actor.ts'
import { extensionActivityMigration } from './extension-activity.ts'
import { extensionItemsMigration } from './extension-items.ts'
import { extensionJobsMigration } from './extension-jobs.ts'
import { extensionSettingsMigration } from './extension-settings.ts'
import { fileTypeWordingMigration } from './file-type-wording.ts'
import { foldersInBinMigration } from './folders-in-bin.ts'
import { formHandlerNamesMigration } from './form-handler-names.ts'
import { formLibraryMigration } from './form-library.ts'
import { formPermissionPrefixMigration } from './form-permission-prefix.ts'
import { formPermissionsMigration } from './form-permissions.ts'
import { formTypesMigration } from './form-types.ts'
import { formWorkflowSecretsMigration } from './form-workflow-secrets.ts'
import { formWorkflowsMigration } from './form-workflows.ts'
import { formsMigration } from './forms.ts'
import { formsPlaceRetiredMigration } from './forms-place-retired.ts'
import { formsTablesDroppedMigration } from './forms-tables-dropped.ts'
import { groupLibraryStartMigration } from './group-library-start.ts'
import { groupPermissionsMigration } from './group-permissions.ts'
import { groupSharedFieldsMigration } from './group-shared-fields.ts'
import { groupStartKeysMigration } from './group-start-keys.ts'
import { handlerRunsEmptiedMigration } from './handler-runs-emptied.ts'
import { identityMigration } from './identity.ts'
import { imageAltTextMigration } from './image-alt-text.ts'
import { jobPlacesMigration } from './job-places.ts'
import { jobsMigration } from './jobs.ts'
import { keptBasesMigration } from './kept-bases.ts'
import { keptPlacesMigration } from './kept-places.ts'
import { keysPerWorkspaceMigration } from './keys-per-workspace.ts'
import { linkedWorkspacesMigration } from './linked-workspaces.ts'
import { logViewerMigration } from './log-viewer.ts'
import { mainWorkspaceMigration } from './main-workspace.ts'
import { mediaAccessMigration } from './media-access.ts'
import { mediaCacheMigration } from './media-cache.ts'
import { mediaLanguagesMigration } from './media-languages.ts'
import { mediaMemberGrantsMigration } from './media-member-grants.ts'
import { mediaMemberUploadsMigration } from './media-member-uploads.ts'
import { mediaPermissionsMigration } from './media-permissions.ts'
import { mediaTreeOrderMigration } from './media-tree-order.ts'
import { memberManagerMigration } from './member-manager.ts'
import { memberPasswordResetMigration } from './member-password-reset.ts'
import { memberPropertyTypeMigration } from './member-property-type.ts'
import { membersMigration } from './members.ts'
import { mergeChoicesMigration } from './merge-choices.ts'
import { mergedCommentsMigration } from './merged-comments.ts'
import { movedFromMainMigration } from './moved-from-main.ts'
import { ownWorkspacesNamedMigration } from './own-workspaces-named.ts'
import { pageCommentsMigration } from './page-comments.ts'
import { pageRequestsRemovedMigration } from './page-requests-removed.ts'
import { pageTemplatesDroppedMigration } from './page-templates-dropped.ts'
import { personPicturesMigration } from './person-pictures.ts'
import { propertyAfterVersionMigration } from './property-after-version.ts'
import { propertySearchableMigration } from './property-searchable.ts'
import { prunedPermissionsMigration } from './pruned-permissions.ts'
import { publicAccessMigration } from './public-access.ts'
import { publicBlobsMigration } from './public-blobs.ts'
import { publishRequestsMigration } from './publish-requests.ts'
import { publishVersionNamesMigration } from './publish-version-names.ts'
import { publishedNamesMigration } from './published-names.ts'
import { pushDecisionCommentsMigration } from './push-decision-comments.ts'
import { recycleBinMigration } from './recycle-bin.ts'
import { redirectsMigration } from './redirects.ts'
import { rejectionThreadsMigration } from './rejection-threads.ts'
import { remoteMigration } from './remote.ts'
import { remoteExchangeMigration } from './remote-exchange.ts'
import { remoteTrustMigration } from './remote-trust.ts'
import { remoteTrustGroupsMigration } from './remote-trust-groups.ts'
import { restoredAsDraftsMigration } from './restored-as-drafts.ts'
import { richTextUiMigration } from './rich-text-ui.ts'
import { rolledBackToMigration } from './rolled-back-to.ts'
import { scheduledClashesMigration } from './scheduled-clashes.ts'
import { scratchRecordPeopleMigration } from './scratch-record-people.ts'
import { scratchRecordsMigration } from './scratch-records.ts'
import { searchIndexMigration } from './search-index.ts'
import { searchQueueOutsideMigration } from './search-queue-outside.ts'
import { searchRemovalsMigration } from './search-removals.ts'
import { searchSynonymsMigration } from './search-synonyms.ts'
import { sentBackChangesMigration } from './sent-back-changes.ts'
import { servedChangesMigration } from './served-changes.ts'
import { serverPlaceMigration } from './server-place.ts'
import { serverRoleMigration } from './server-role.ts'
import { serviceAccountSecretsMigration } from './service-account-secrets.ts'
import { sessionSignedInWithMigration } from './session-signed-in-with.ts'
import { sessionViewAsMigration } from './session-view-as.ts'
import { sharedLinksMigration } from './shared-links.ts'
import { sinceVersionMigration } from './since-version.ts'
import { singleUseTokenMigration } from './single-use-token.ts'
import { siteFilesMigration } from './site-files.ts'
import { siteSearchMigration } from './site-search.ts'
import { siteSearchFiltersMigration } from './site-search-filters.ts'
import { siteSearchPhrasesMigration } from './site-search-phrases.ts'
import { siteSettingsTypesMigration } from './site-settings-types.ts'
import { tableNamesMigration } from './table-names.ts'
import { templateKeysMigration } from './template-keys.ts'
import { transferAnswersMigration } from './transfer-answers.ts'
import { transferRunBundleTypeMigration } from './transfer-run-bundle-type.ts'
import { transferRunPackageMigration } from './transfer-run-package.ts'
import { transferRunsMigration } from './transfer-runs.ts'
import { translationJobsMigration } from './translation-jobs.ts'
import { translationServiceMigration } from './translation-service.ts'
import { trashedDateMigration } from './trashed-date.ts'
import { trustedSignersMigration } from './trusted-signers.ts'
import { twoFactorMigration } from './two-factor.ts'
import { unfinishedWorkMigration } from './unfinished-work.ts'
import { upgradeReportMigration } from './upgrade-report.ts'
import { userGroupOwnersMigration } from './user-group-owners.ts'
import { userHandlesMigration } from './user-handles.ts'
import { userStartNodesDroppedMigration } from './user-start-nodes-dropped.ts'
import { usersInSettingsMigration } from './users-in-settings.ts'
import { usersLocalisationMigration } from './users-localisation.ts'
import { valuesMigration } from './values.ts'
import { valuesAsTheyAreMigration } from './values-as-they-are.ts'
import { versionHistoryMigration } from './version-history.ts'
import { webhookEventNamesMigration } from './webhook-event-names.ts'
import { webhooksMigration } from './webhooks.ts'
import { webhooksInDatabaseMigration } from './webhooks-in-database.ts'
import { workflowsInMainMigration } from './workflows-in-main.ts'
import { workspaceAccessMigration } from './workspace-access.ts'
import { workspaceActionsMigration } from './workspace-actions.ts'
import { workspaceColourMigration } from './workspace-colour.ts'
import { workspaceConflictsMigration } from './workspace-conflicts.ts'
import { workspaceDescriptionMigration } from './workspace-description.ts'
import { workspaceErrorsMigration } from './workspace-errors.ts'
import { workspaceGoLiveMigration } from './workspace-go-live.ts'
import { workspaceGroupsMigration } from './workspace-groups.ts'
import { workspaceHandoversMigration } from './workspace-handovers.ts'
import { workspaceHoldsMigration } from './workspace-holds.ts'
import { workspaceLinksMigration } from './workspace-links.ts'
import { workspaceMarksMigration } from './workspace-marks.ts'
import { workspaceMergeMigration } from './workspace-merge.ts'
import { workspaceNowLiveMigration } from './workspace-now-live.ts'
import { workspacePlacesMigration } from './workspace-places.ts'
import { workspacePrivacyMigration } from './workspace-privacy.ts'
import { workspaceProcessesMigration } from './workspace-processes.ts'
import { workspaceReleasesMigration } from './workspace-releases.ts'
import { workspaceRequestsMigration } from './workspace-requests.ts'
import { workspaceSchedulesMigration } from './workspace-schedules.ts'
import { workspaceSchemaMigration } from './workspace-schema.ts'
import { workspaceUntilMigration } from './workspace-until.ts'
import { workspacesMigration } from './workspaces.ts'

export const cromboloPlan = new MigrationPlan([
  identityMigration,
  contentMigration,
  valuesMigration,
  sinceVersionMigration,
  upgradeReportMigration,
  recycleBinMigration,
  groupPermissionsMigration,
  memberPropertyTypeMigration,
  richTextUiMigration,
  contentEditingMigration,
  usersLocalisationMigration,
  logViewerMigration,
  membersMigration,
  publicAccessMigration,
  redirectsMigration,
  elementsMigration,
  assistantMigration,
  changeReportMigration,
  transferRunsMigration,
  clientIdPrefixMigration,
  serverRoleMigration,
  createdPackagesMigration,
  formsMigration,
  formWorkflowsMigration,
  formPermissionsMigration,
  formPermissionPrefixMigration,
  bundlesRenameMigration,
  bundleComponentsMigration,
  bundlePackageMigration,
  transferRunPackageMigration,
  searchIndexMigration,
  propertySearchableMigration,
  auditLogMigration,
  diagnosticsMigration,
  webhooksMigration,
  transferAnswersMigration,
  deliveryMemberTokensMigration,
  approvalsMigration,
  siteSearchMigration,
  twoFactorMigration,
  remoteMigration,
  trashedDateMigration,
  contentNotificationsMigration,
  approvalSchedulesMigration,
  mediaPermissionsMigration,
  contentEventsMigration,
  contentCheckpointMigration,
  dropAssistantMigration,
  contentAppliedMigration,
  mediaAccessMigration,
  mediaCacheMigration,
  mediaMemberUploadsMigration,
  mediaMemberGrantsMigration,
  bundleGrantsMigration,
  jobsMigration,
  bundlesDisabledMigration,
  siteSettingsTypesMigration,
  bundleSchemaPicksMigration,
  formLibraryMigration,
  bundlesInSettingsMigration,
  remoteTrustMigration,
  mediaTreeOrderMigration,
  searchRemovalsMigration,
  imageAltTextMigration,
  transferRunBundleTypeMigration,
  bundleGrantReachMigration,
  extensionSettingsMigration,
  bundleKindMigration,
  trustedSignersMigration,
  contentTypeSeoMigration,
  bundleGrantDelegateMigration,
  extensionActivityMigration,
  formWorkflowSecretsMigration,
  userGroupOwnersMigration,
  prunedPermissionsMigration,
  userStartNodesDroppedMigration,
  sessionViewAsMigration,
  cliTokensMigration,
  remoteExchangeMigration,
  exchangeActorMigration,
  singleUseTokenMigration,
  workspacesMigration,
  contentPlacesMigration,
  workspaceMergeMigration,
  workspaceSchemaMigration,
  changesMigration,
  workspaceLinksMigration,
  changeTransferMigration,
  environmentValuesMigration,
  workspacePrivacyMigration,
  servedChangesMigration,
  workspaceProcessesMigration,
  workspaceConflictsMigration,
  changeSourcesMigration,
  groupStartKeysMigration,
  workspaceErrorsMigration,
  workspaceSchedulesMigration,
  workspacePlacesMigration,
  workspaceDescriptionMigration,
  usersInSettingsMigration,
  keysPerWorkspaceMigration,
  serviceAccountSecretsMigration,
  memberPasswordResetMigration,
  webhookEventNamesMigration,
  memberManagerMigration,
  sharedLinksMigration,
  workspaceGroupsMigration,
  fileTypeWordingMigration,
  workspaceColourMigration,
  sentBackChangesMigration,
  extensionItemsMigration,
  workspaceAccessMigration,
  templateKeysMigration,
  pushDecisionCommentsMigration,
  publishVersionNamesMigration,
  siteFilesMigration,
  formHandlerNamesMigration,
  pageTemplatesDroppedMigration,
  formsPlaceRetiredMigration,
  commerceHandlesMigration,
  commerceCustomerSignInsMigration,
  versionHistoryMigration,
  changePublishedBeforeMigration,
  pageCommentsMigration,
  siteSearchFiltersMigration,
  translationJobsMigration,
  propertyAfterVersionMigration,
  commerceIdTokensMigration,
  siteSearchPhrasesMigration,
  defaultLanguagePagesMigration,
  dataTypeSettingsMigration,
  searchQueueOutsideMigration,
  searchSynonymsMigration,
  groupSharedFieldsMigration,
  groupLibraryStartMigration,
  translationServiceMigration,
  mainWorkspaceMigration,
  agentSignInMigration,
  remoteTrustGroupsMigration,
  areaNamesMigration,
  workspaceRequestsMigration,
  workspaceMarksMigration,
  mergedCommentsMigration,
  workspaceHandoversMigration,
  workflowsInMainMigration,
  approvalNoticesMigration,
  ownWorkspacesNamedMigration,
  rolledBackToMigration,
  analyticsFiguresMigration,
  mergeChoicesMigration,
  webhooksInDatabaseMigration,
  pageRequestsRemovedMigration,
  workspaceActionsMigration,
  jobPlacesMigration,
  scratchRecordsMigration,
  scratchRecordPeopleMigration,
  linkedWorkspacesMigration,
  formTypesMigration,
  entryAnswersMarkedMigration,
  handlerRunsEmptiedMigration,
  entryWorkMigration,
  formsTablesDroppedMigration,
  workspaceHoldsMigration,
  workspaceNowLiveMigration,
  publishedNamesMigration,
  workspaceGoLiveMigration,
  scheduledClashesMigration,
  workspaceReleasesMigration,
  developerReportsMigration,
  sessionSignedInWithMigration,
  extensionJobsMigration,
  mediaLanguagesMigration,
  tableNamesMigration,
  rejectionThreadsMigration,
  personPicturesMigration,
  userHandlesMigration,
  keptBasesMigration,
  restoredAsDraftsMigration,
  foldersInBinMigration,
  compositionOrderMigration,
  valuesAsTheyAreMigration,
  changesOnlyMigration,
  workspaceUntilMigration,
  movedFromMainMigration,
  publishRequestsMigration,
  unfinishedWorkMigration,
  serverPlaceMigration,
  publicBlobsMigration,
  changeJobsMigration,
  keptPlacesMigration,
])
