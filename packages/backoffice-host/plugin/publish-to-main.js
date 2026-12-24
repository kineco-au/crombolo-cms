/**
 * Story 703: *Publish to Main* in place of *Save and publish*, where Main takes changes only by a
 * merge and the page goes there in one step (`publish-to-main-model.js`). Built as Umbraco's own
 * Save and publish is: a workspace action, split by a menu of workspace action menu items:
 * (story 778) *Schedule publish*, *Publish with descendants* and *Unpublish*. Registered by
 * `workspaces.js`. Story 785: each asks what Umbraco's own asks, checks the page as it does, then
 * makes the one publishing request with what is typed (`publishing-steps.js`).
 */
import {
  UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT,
  UMB_DOCUMENT_WORKSPACE_CONTEXT,
} from '@umbraco-cms/backoffice/document'
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import {
  UmbWorkspaceActionBase,
  UmbWorkspaceActionMenuItemBase,
} from '@umbraco-cms/backoffice/workspace'
import { CromboloCoveredActionElement } from './covered-save.js'
import { publishToMainManifests } from './publish-to-main-model.js'
import { PUBLISH_TO_MAIN_REPOSITORY, publishInOneStep } from './publishing-steps.js'
import { currentWorkspace, workspacesApi } from './workspace-client.js'

/** Each page's name in Main, as the server gave it, for the workspace named after it. */
const names = new Map()

const inMain = () => {
  const chosen = currentWorkspace()
  return !chosen?.key || chosen.key === 'main'
}

/** The server's answer for each page open, asked once for the button and its menu. */
const answers = new WeakMap()

function answerFor(context, unique) {
  const held = answers.get(context)
  if (held?.unique === unique) return held.answer
  const answer = workspacesApi.publishToMain(unique).catch(() => undefined)
  answers.set(context, { unique, answer })
  return answer
}

/**
 * Permitted on a saved page in Main that the server says goes there in one step; with `match`
 * `unpublish`, where the person may take it down too.
 */
export class CromboloPublishToMainCondition extends UmbConditionBase {
  constructor(host, args) {
    super(host, args)
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
      this.observe(context?.isNew, async (isNew) => {
        const unique = context?.getUnique()
        if (isNew !== false || !unique || !inMain()) {
          this.permitted = false
          return
        }
        const answer = await answerFor(context, unique)
        if (answer?.page) names.set(unique, answer.page)
        this.permitted =
          answer?.direct === true &&
          (this.config.match !== 'unpublish' || answer.unpublish === true)
      })
    })
  }
}

async function publish(host, { does } = {}) {
  const context = await host.getContext(UMB_DOCUMENT_WORKSPACE_CONTEXT)
  const publishing = await host.getContext(UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT)
  if (!context || !publishing) return
  const unique = context.getUnique()
  await publishInOneStep(host, {
    context,
    publishing,
    does,
    name: names.get(unique) ?? context.getName?.() ?? '',
  })
}

export class CromboloPublishToMainAction extends UmbWorkspaceActionBase {
  async execute() {
    await publish(this)
  }
}

export class CromboloPublishToMainItemAction extends UmbWorkspaceActionMenuItemBase {
  async execute() {
    await publish(this, this.args?.meta)
  }
}

/** Registers the button, its menu, its condition and what its *Unpublish* takes a page down with. */
export function registerPublishToMain(extensionRegistry) {
  extensionRegistry.registerMany([
    ...publishToMainManifests({
      condition: CromboloPublishToMainCondition,
      action: CromboloPublishToMainAction,
      item: CromboloPublishToMainItemAction,
      element: CromboloCoveredActionElement,
    }),
    PUBLISH_TO_MAIN_REPOSITORY,
  ])
}
