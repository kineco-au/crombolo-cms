/**
 * Story 785: *Publish to Main*, its menu and *Save as new workspace* as one publishing request
 * each. What a person is asked and told is Umbraco's own: its dialogs, its checks of the page
 * and what it says once done; only the writing is the request's, with what is typed taken from
 * the editor (`publishing-editor-model.js`). docs/workspaces.md, "Publishing to Main in one step".
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import {
  UMB_CONTENT_PUBLISH_MODAL,
  UmbContentReferencedEntitiesManager,
  UmbContentUnpublishEntityAction,
} from '@umbraco-cms/backoffice/content'
import {
  UMB_DOCUMENT_ITEM_REPOSITORY_ALIAS,
  UMB_DOCUMENT_PUBLISH_WITH_DESCENDANTS_MODAL,
  UMB_DOCUMENT_REFERENCE_REPOSITORY_ALIAS,
  UMB_DOCUMENT_SAVE_MODAL,
  UMB_DOCUMENT_SCHEDULE_MODAL,
  UmbDocumentPublishingRepository,
} from '@umbraco-cms/backoffice/document'
import {
  UmbRequestReloadChildrenOfEntityEvent,
  UmbRequestReloadStructureForEntityEvent,
} from '@umbraco-cms/backoffice/entity-action'
import { UmbLocalizationController } from '@umbraco-cms/backoffice/localization-api'
import { UMB_DISCARD_CHANGES_MODAL, umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { UmbPreviewController } from '@umbraco-cms/backoffice/preview'
import { tryExecute } from '@umbraco-cms/backoffice/resources'
import {
  UmbVariantId,
  umbExpandVariantIdsWithSegmentOptions,
} from '@umbraco-cms/backoffice/variant'
import { sharedCoveredPrompt } from './covered-prompt.js'
import { sayNotPublished } from './publish-to-main-line.js'
import {
  afterAnswer,
  culturesOf,
  keptRequest,
  publishRequest,
  SERVER_SAID,
  schedulesOf,
} from './publish-to-main-model.js'
import { typedIn } from './publishing-editor-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import { workspacesApi } from './workspace-client.js'

/** What Umbraco's notifications say, by its own words. */
async function teller(host) {
  const notifications = await host.getContext(UMB_NOTIFICATION_CONTEXT).catch(() => undefined)
  const localize = new UmbLocalizationController(host)
  const peek = (color, data) => notifications?.peek(color, { data })
  return {
    peek,
    term: (color, key, ...args) => peek(color, { message: localize.term(key, ...args) }),
    /** As the server's own notices on the Management API's answers read. */
    server: (color, message) => peek(color, { headline: SERVER_SAID.headline, message }),
    warnings: (answer) => {
      for (const message of answer?.warnings ?? [])
        peek('warning', { headline: SERVER_SAID.headline, message })
    },
  }
}

/**
 * The request's answer, or undefined where none came: said as Umbraco says a save's lost
 * connection, since it may have been written all the same.
 */
async function answerTo(host, { action, body }) {
  const { data } = await tryExecute(
    host,
    workspacesApi.publishing(action, body).then((answer) => ({ data: answer })),
  )
  return data
}

/** The editor's page as the request takes it: what is typed in the languages being written. */
const valuesOf = (context, saveData) =>
  typedIn({
    data: saveData,
    isNew: context.getIsNew?.() === true,
    changed: true,
    parent: context._internal_getCreateUnderParent?.(),
  })?.values

/** The languages a publish may offer, and those it starts with, as Umbraco's publishing picks them. */
async function variantChoices(context) {
  const options = (await context.getVariantOptions()).filter((o) => o.segment === null)
  const active = context.splitView.getActiveVariants().map((v) => UmbVariantId.Create(v))
  const touched = [...active, ...context.getChangedVariants()]
  const parents = touched.filter((v) => v.segment !== null).map((v) => v.toSegmentInvariant())
  const selected = [...new Set([...touched, ...parents].map((v) => v.toString()))]
    .filter((x) => options.some((o) => o.unique === x))
    .filter((x) => context.getIsWritableVariant(new UmbVariantId(x)))
  return { options, selected }
}

const writable = (context) => (option) => context.getIsWritableVariant(UmbVariantId.Create(option))

async function needingAttention(host, context) {
  const values = context.getData?.()?.values ?? []
  if (values.length === 0) return []
  return new UmbContentReferencedEntitiesManager(host).getEntitiesNeedingAttention(values)
}

/** *Publish to Main*'s own click: the languages asked where Umbraco asks them. */
async function askPublish(host, context, publishing) {
  const { options, selected } = await variantChoices(context)
  if (options.length === 0) throw new Error('No variants are available')
  const pickable = writable(context)
  const attention = await needingAttention(host, context)
  const asks =
    options.length > 1 ||
    !pickable(options[0]) ||
    attention.length > 0 ||
    (!context.getIsNew() &&
      (await publishing.referenceCount.getTotalAsync().then(
        (n) => n > 0,
        () => true,
      )))
  if (!asks) return { variantIds: [UmbVariantId.Create(options[0])] }
  const result = await umbOpenModal(host, UMB_CONTENT_PUBLISH_MODAL, {
    data: {
      headline: new UmbLocalizationController(host).term('content_saveAndPublishModalTitle'),
      options,
      pickableFilter: pickable,
      unique: context.getUnique(),
      itemRepositoryAlias: UMB_DOCUMENT_ITEM_REPOSITORY_ALIAS,
      referenceRepositoryAlias: UMB_DOCUMENT_REFERENCE_REPOSITORY_ALIAS,
      entitiesNeedingAttention: attention,
    },
    value: { selection: selected },
  }).catch(() => undefined)
  if (!result?.selection.length) return undefined
  return { variantIds: result.selection.map((x) => UmbVariantId.FromString(x)) }
}

/** *Schedule publish*: Umbraco's schedule dialog, which asks only the times. */
async function askSchedule(host, context) {
  const { options, selected } = await variantChoices(context)
  const pickable = writable(context)
  const active = context.splitView
    .getActiveVariants()
    .map((v) => UmbVariantId.Create(v).toSegmentInvariant().toString())
  const result = await umbOpenModal(host, UMB_DOCUMENT_SCHEDULE_MODAL, {
    data: {
      options,
      activeVariants: selected,
      currentVariant: active.find((unique) => {
        const option = options.find((o) => o.unique === unique)
        return Boolean(option) && pickable(option)
      }),
      pickableFilter: pickable,
      prevalues: options.map((option) => ({
        unique: option.unique,
        schedule: {
          publishTime: option.variant?.scheduledPublishDate,
          unpublishTime: option.variant?.scheduledUnpublishDate,
        },
      })),
      unique: context.getUnique(),
      itemRepositoryAlias: UMB_DOCUMENT_ITEM_REPOSITORY_ALIAS,
      referenceRepositoryAlias: UMB_DOCUMENT_REFERENCE_REPOSITORY_ALIAS,
      entitiesNeedingAttention: await needingAttention(host, context),
    },
  }).catch(() => undefined)
  if (!result?.selection.length) return undefined
  return {
    variantIds: result.selection.map((x) => UmbVariantId.FromString(x.unique)),
    schedules: schedulesOf(
      result.selection.map((x) => ({
        culture: UmbVariantId.FromString(x.unique).culture,
        schedule: x.schedule,
      })),
    ),
  }
}

/** *Publish with descendants*: Umbraco's dialog, with whether the unpublished go too. */
async function askDescendants(host, context) {
  const { options, selected } = await variantChoices(context)
  const result = await umbOpenModal(host, UMB_DOCUMENT_PUBLISH_WITH_DESCENDANTS_MODAL, {
    data: { options, pickableFilter: writable(context) },
    value: { selection: selected },
  }).catch(() => undefined)
  if (!result?.selection.length) return undefined
  return {
    variantIds: result.selection.map((x) => UmbVariantId.FromString(x)),
    includeUnpublished: result.includeUnpublishedDescendants ?? false,
  }
}

/** The tree's rows as Main has them now. */
async function reloadTree(host, context, does) {
  const events = await host.getContext(UMB_ACTION_EVENT_CONTEXT).catch(() => undefined)
  const item = { entityType: context.getEntityType(), unique: context.getUnique() }
  events?.dispatchEvent(new UmbRequestReloadStructureForEntityEvent(item))
  if (does === 'descendants') events?.dispatchEvent(new UmbRequestReloadChildrenOfEntityEvent(item))
}

/** The page as Main has it now, its published copy too, for what is pending against it. */
async function reopenInMain(host, context, publishing) {
  await context.reload()
  const unique = context.getUnique()
  const { data } = await new UmbDocumentPublishingRepository(host)
    .published(unique)
    .catch(() => ({}))
  const persistedData = context.getPersistedData?.()
  if (data && persistedData)
    publishing.publishedPendingChanges?.process({ persistedData, publishedData: data })
  publishing.referenceCount?.clear?.()
}

/** What Umbraco says once the work is done, as its own publish would. */
function sayDone(tell, does, context, answer, variantIds) {
  if (does === 'schedule') {
    tell.server('positive', SERVER_SAID.saved)
    tell.warnings(answer)
    tell.server('positive', SERVER_SAID.scheduled)
    tell.term('positive', 'speechBubbles_editContentScheduledSavedText')
    return
  }
  if (does === 'descendants') {
    tell.server('positive', SERVER_SAID.saved)
    tell.warnings(answer)
    tell.server(
      'positive',
      SERVER_SAID.branch((answer.pages ?? []).filter((p) => p.changed).length),
    )
    tell.term('positive', 'publish_nodePublishAll', context.getName(variantIds[0]) ?? '')
    return
  }
  tell.warnings(answer)
  tell.term('positive', 'speechBubbles_editContentPublishedHeader')
}

/** After the request: the tab stays in Main, or moves to the workspace that keeps the change. */
async function follow(host, { context, publishing, does, answer, done }) {
  const tell = await teller(host)
  const step = afterAnswer(answer)
  if (step.next === 'nothing') {
    if (step.told) tell.peek('danger', { message: step.told })
    return
  }
  // The work itself was done, in Main or in the workspace that keeps it, as Umbraco says.
  if (step.next === 'stay' || step.said) done?.(tell)
  if (step.next === 'stay') {
    await reopenInMain(host, context, publishing).catch(() => {})
    await reloadTree(host, context, does)
    return
  }
  if (step.told) tell.peek('danger', { message: step.told })
  await context.reload().catch(() => {})
  if (step.said) sayNotPublished(context.getUnique(), step.to, step.said)
  await switchWorkspace(step.to, { force: true })
}

/** Where *Unpublish* waits for the request it sends, by the action that opened its dialog. */
let unpublishing

/** Umbraco's unpublish asks the languages and says it is done; this takes the page down. */
export class CromboloPublishToMainUnpublishing extends UmbControllerBase {
  async unpublish(unique, variantIds) {
    const asked = publishRequest('unpublish', { page: unique, cultures: culturesOf(variantIds) })
    const answer = await answerTo(this, asked)
    if (!answer) return { error: new Error() }
    if (unpublishing) unpublishing.answer = answer
    const step = afterAnswer(answer)
    return step.next === 'stay' || step.said ? {} : { error: new Error(step.told ?? '') }
  }
}

export const PUBLISH_TO_MAIN_REPOSITORY = {
  type: 'repository',
  alias: 'Crombolo.Repository.Document.PublishToMain',
  name: 'Crombolo Publish To Main Unpublishing',
  api: CromboloPublishToMainUnpublishing,
}

async function takeDown(host, { context, publishing }) {
  if (context.getHasUnpersistedChanges?.()) {
    const discard = await umbOpenModal(host, UMB_DISCARD_CHANGES_MODAL).then(
      () => true,
      () => false,
    )
    if (!discard) return
  }
  unpublishing = { answer: undefined }
  const held = unpublishing
  try {
    const action = new UmbContentUnpublishEntityAction(host, {
      unique: context.getUnique(),
      entityType: context.getEntityType(),
      meta: {
        icon: 'icon-globe',
        label: '#actions_unpublish',
        additionalOptions: true,
        detailRepositoryAlias: 'Umb.Repository.Document.Detail',
        publishingRepositoryAlias: PUBLISH_TO_MAIN_REPOSITORY.alias,
        itemRepositoryAlias: UMB_DOCUMENT_ITEM_REPOSITORY_ALIAS,
        referenceRepositoryAlias: UMB_DOCUMENT_REFERENCE_REPOSITORY_ALIAS,
        configurationRepositoryAlias: 'Umb.Repository.Document.Configuration',
        unpublishedNotificationMessage: '#speechBubbles_editContentUnpublishedHeader',
      },
    })
    await action.executeWithResult().catch(() => false)
  } finally {
    unpublishing = undefined
  }
  if (held.answer)
    await follow(host, { context, publishing, does: 'unpublish', answer: held.answer })
}

/**
 * *Publish to Main* (`does` none) and its menu's items: asked and checked as Umbraco's own
 * publish is, then one request. One its checks stop is saved, as typed, in a workspace named
 * `name`, and the tab moves there, as Umbraco saves a page whose publish it stops.
 */
export async function publishInOneStep(host, { context, publishing, does, name }) {
  if (does === 'unpublish') return takeDown(host, { context, publishing })
  try {
    const ask =
      does === 'schedule' ? askSchedule : does === 'descendants' ? askDescendants : askPublish
    const asked = await ask(host, context, publishing)
    if (!asked) return
    let { variantIds } = asked
    if (context.getVariesBySegment())
      variantIds = umbExpandVariantIdsWithSegmentOptions(
        variantIds,
        await context.getVariantOptions(),
      )
    const saveData = await context.constructSaveData(variantIds)
    await context.runMandatoryValidationForSaveData(saveData, variantIds)
    await context.askServerToValidate(saveData, variantIds)
    const page = context.getUnique()
    const values = valuesOf(context, saveData)
    await context.validateVariantsAndSubmit(
      variantIds,
      async () => {
        const request = publishRequest(does, {
          page,
          values,
          cultures: culturesOf(variantIds),
          ...asked,
        })
        const waiting =
          does === 'descendants'
            ? (await teller(host)).peek('warning', {
                headline: new UmbLocalizationController(host).term(
                  'publish_publishAll',
                  context.getName(variantIds[0]) ?? '',
                ),
                message: new UmbLocalizationController(host).term('publish_inProgress'),
              })
            : undefined
        let answer
        try {
          answer = await answerTo(host, request)
        } finally {
          waiting?.close?.()
        }
        if (!answer) return
        await follow(host, {
          context,
          publishing,
          does,
          answer,
          done: (tell) => sayDone(tell, does, context, answer, variantIds),
        })
      },
      async () => {
        const tell = await teller(host)
        if (does === 'schedule') {
          tell.term('danger', 'speechBubbles_editContentScheduledNotSavedText')
          return
        }
        const kept = keptRequest({ page, values, name })
        const answer = await answerTo(host, kept)
        if (!answer) return
        if (answer.outcome !== 'done' || !answer.workspace?.key) {
          await follow(host, { context, publishing, does, answer })
          return
        }
        tell.server('positive', SERVER_SAID.saved)
        tell.warnings(answer)
        tell.term('danger', 'speechBubbles_editContentPublishedFailedByValidation')
        await context.reload().catch(() => {})
        await switchWorkspace(answer.workspace.key, { force: true })
      },
    )
  } catch {
    // One of Umbraco's checks stopped it, and said why.
  }
}

/** The languages *Save* writes, as Umbraco's own save picks them; undefined when cancelled. */
async function saveChoice(host, context, preview) {
  const { options, selected } = await context._determineVariantOptions()
  if (preview) return selected.length > 0 ? [UmbVariantId.FromString(selected[0])] : []
  if (options.length === 0) throw new Error('No variants are available')
  if (
    context.getVariesByCulture() &&
    options.some(context._saveableVariantsFilter) === false &&
    context.getIsNew() === false &&
    context.getIsWritableVariant(UmbVariantId.CreateInvariant())
  )
    return [UmbVariantId.CreateInvariant()]
  if (options.length === 1) return [UmbVariantId.Create(options[0])]
  const result = await umbOpenModal(host, UMB_DOCUMENT_SAVE_MODAL, {
    data: { options, pickableFilter: context._saveableVariantsFilter },
    value: { selection: selected },
  }).catch(() => undefined)
  if (!result?.selection.length) return undefined
  return result.selection.map((x) => UmbVariantId.FromString(x))
}

/** Umbraco marks what a save leaves unchecked as a warning, not an error. */
function warnRatherThanRefuse(context) {
  const style = context.getHostElement?.()?.style
  if (!style) return
  for (const part of ['', '-emphasis', '-standalone', '-contrast'])
    style.setProperty(`--uui-color-invalid${part}`, `var(--uui-color-warning${part})`)
}

/**
 * *Save as new workspace* (story 716): what is typed saved in a new workspace named `name` by
 * one request, and the tab moved there; with `preview`, previewed there first. Where the
 * request refuses it, the page keeps what was typed. Answers `moved` or `nothing`.
 */
export async function saveAsNewInOneStep(host, { context, name, preview }) {
  try {
    let variantIds = await saveChoice(host, context, preview)
    if (!variantIds) return 'nothing'
    const unique = context.getUnique()
    if (variantIds.length === 0) {
      await new UmbPreviewController(host).preview({
        unique,
        urlProviderAlias: 'umbDocumentUrlProvider',
        culture: null,
        segment: null,
      })
      return 'nothing'
    }
    if (context.getVariesBySegment())
      variantIds = umbExpandVariantIdsWithSegmentOptions(
        variantIds,
        await context.getVariantOptions(),
      )
    warnRatherThanRefuse(context)
    const saveData = await context.constructSaveData(variantIds)
    await context.runMandatoryValidationForSaveData(saveData, variantIds)
    await context.askServerToValidate(saveData, variantIds)
    if (!preview) await context._validateVariantsAndLog(variantIds).catch(() => {})
    const isNew = context.getIsNew() === true
    const answer = await answerTo(host, {
      action: 'save-draft',
      body: {
        ...(isNew ? {} : { page: String(unique) }),
        values: valuesOf(context, saveData),
        into: { name },
      },
    })
    if (!answer) return 'nothing'
    const tell = await teller(host)
    const into = answer.outcome === 'done' ? answer.workspace?.key : undefined
    if (!into) {
      const told = afterAnswer(answer).told
      tell.peek('danger', {
        headline: new UmbLocalizationController(host).term('speechBubbles_contentNotSavedHeader'),
        message:
          told ?? new UmbLocalizationController(host).term('speechBubbles_contentNotSavedText'),
      })
      return 'nothing'
    }
    tell.server('positive', isNew ? SERVER_SAID.created : SERVER_SAID.saved)
    tell.warnings(answer)
    const made = answer.pages?.[0]?.key ?? unique
    // Saved by now: nothing after it stops the tab moving there.
    await context
      .performCreateOrUpdate(variantIds, saveData, {
        create: async () => ({ ...saveData, unique: made }),
        update: async () => saveData,
      })
      .catch(() => {})
    if (preview)
      await sharedCoveredPrompt()
        .inWorkspace(into, () =>
          new UmbPreviewController(host).preview({
            unique: made,
            urlProviderAlias: 'umbDocumentUrlProvider',
            culture: variantIds[0]?.culture ?? null,
            segment: variantIds[0]?.segment ?? null,
          }),
        )
        .catch(() => {})
    await switchWorkspace(into, { force: true })
    return 'moved'
  } catch {
    // One of Umbraco's checks stopped it, and said why.
    return 'nothing'
  }
}
