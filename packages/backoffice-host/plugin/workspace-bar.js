/**
 * Story 793: the bottom bar of a page or Library item open in a workspace
 * (`workspace-bar-model.js`): *Save* as the main button, last, and a menu holding *Unpublish* or
 * *Bring back*. Umbraco's own ways to publish one page show in Main alone. Registered by
 * `workspaces.js`.
 */
import { UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { UMB_ELEMENT_PUBLISHING_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/element'
import { createExtensionApi } from '@umbraco-cms/backoffice/extension-api'
import { UmbConditionBase, umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { UMB_DISCARD_CHANGES_MODAL, umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import {
  UMB_WORKSPACE_CONTEXT,
  UmbWorkspaceActionBase,
  UmbWorkspaceActionMenuItemBase,
} from '@umbraco-cms/backoffice/workspace'
import { CromboloCoveredActionElement } from './covered-save.js'
import {
  barShows,
  MAIN_ALONE,
  PUBLISHES_ONE,
  standingOf,
  workspaceBarManifests,
} from './workspace-bar-model.js'
import { tellWorkspacesChanged, workspacesApi } from './workspace-client.js'
import { LIVE_KINDS, liveOf, watchLive } from './workspace-live.js'

/** Permitted where the page, in the language open, has what `config.match` names (`barShows`). */
export class CromboloLiveCondition extends UmbConditionBase {
  #unique
  #culture = null
  #isNew = true
  #asked = 0
  #stop

  constructor(host, args) {
    super(host, args)
    this.permitted = false
    this.consumeContext(UMB_WORKSPACE_CONTEXT, (context) => {
      if (!LIVE_KINDS.includes(context?.getEntityType?.())) return
      this.observe(
        context.isNew,
        (isNew) => {
          this.#isNew = isNew
          this.#check()
        },
        'crombolo-live-new',
      )
      this.observe(
        context.unique,
        (unique) => {
          this.#unique = unique
          this.#check()
        },
        'crombolo-live-unique',
      )
      this.observe(
        context.splitView?.firstActiveVariantInfo,
        (variant) => {
          this.#culture = variant?.culture ?? null
          this.#check()
        },
        'crombolo-live-culture',
      )
    })
    this.#stop = watchLive(() => this.#check())
  }

  async #check() {
    this.#asked += 1
    const asked = this.#asked
    const answer = this.#unique && !this.#isNew ? await liveOf(this.#unique) : undefined
    // Answered after the page was left: there is nothing to permit.
    if (asked !== this.#asked || !this.config) return
    this.permitted = barShows(standingOf(answer, this.#culture), this.config.match)
  }

  destroy() {
    this.#asked += 1
    this.#stop?.()
    super.destroy()
  }
}

/** Umbraco's own Save, as the bar's main button. */
export class CromboloSaveInWorkspaceAction extends UmbWorkspaceActionBase {
  #inner
  constructor(host, args) {
    super(host, args)
    const manifest = umbExtensionsRegistry.getByAlias(args?.meta?.inner)
    this.#inner = manifest
      ? createExtensionApi(this, manifest, [{ ...args, meta: manifest.meta }]).then((inner) => {
          if (inner?.isDisabled)
            this.observe(inner.isDisabled, (disabled) =>
              disabled ? this.disable() : this.enable(),
            )
          return inner
        })
      : Promise.resolve(undefined)
  }

  async execute() {
    await (await this.#inner)?.execute()
  }
}

/** The menu's own click opens it; there is nothing else to run. */
export class CromboloMoreInWorkspaceAction extends UmbWorkspaceActionBase {}

/** Sets the page, in the language open, to go live with its workspace, and reads it again. */
async function bringBack(host) {
  const context = await host.getContext(UMB_WORKSPACE_CONTEXT)
  const page = context?.getUnique?.()
  if (!page) return
  if (context.getHasUnpersistedChanges?.()) {
    const left = await umbOpenModal(host, UMB_DISCARD_CHANGES_MODAL).then(
      () => true,
      () => false,
    )
    if (!left) return
  }
  const culture = context.splitView?.getActiveVariants?.()[0]?.culture
  const answer = await workspacesApi.bringBack(page, culture ? [culture] : undefined)
  if (answer.outcome !== 'done') {
    const notifications = await host.getContext(UMB_NOTIFICATION_CONTEXT)
    notifications?.peek('danger', { data: { message: (answer.reasons ?? []).join(' ') } })
    return
  }
  await context.reload?.()
  tellWorkspacesChanged()
}

export class CromboloWorkspaceBarItemAction extends UmbWorkspaceActionMenuItemBase {
  async execute() {
    const { does, element } = this.args?.meta ?? {}
    if (does === 'bring-back') return bringBack(this)
    const publishing = await this.getContext(
      element
        ? UMB_ELEMENT_PUBLISHING_WORKSPACE_CONTEXT
        : UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT,
    )
    await publishing?.unpublish()
  }
}

/** Registers the bar, and keeps to Main Umbraco's own publishing of one page and what no workspace takes. */
export function registerWorkspaceBar(extensionRegistry, inWorkspace) {
  extensionRegistry.registerMany(
    workspaceBarManifests({
      condition: CromboloLiveCondition,
      save: CromboloSaveInWorkspaceAction,
      more: CromboloMoreInWorkspaceAction,
      item: CromboloWorkspaceBarItemAction,
      element: CromboloCoveredActionElement,
    }),
  )
  for (const alias of [...PUBLISHES_ONE, ...MAIN_ALONE])
    extensionRegistry.appendCondition(alias, { alias: inWorkspace, match: false })
}
