/**
 * Story 703: *Publish to Main* in place of *Save and publish*, where Main takes changes only by a
 * merge and the page goes there in one step (`publish-to-main-model.js`). Built as Umbraco's own
 * Save and publish is: a workspace action, split by a menu of workspace action menu items, one
 * per option of the one merge choice declared. Registered by `workspaces.js`.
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
import { sharedCoveredPrompt } from './covered-prompt.js'
import { sayNotPublished } from './publish-to-main-line.js'
import { buttonOf, publishToMain, publishToMainManifests } from './publish-to-main-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import { currentWorkspace, workspacesApi } from './workspace-client.js'

/** The button the site's choices give this person, set as it is registered. */
let button

/** Each page's name in Main, as the server gave it, for the workspace named after it. */
const names = new Map()

const inMain = () => {
  const chosen = currentWorkspace()
  return !chosen?.key || chosen.key === 'main'
}

/** Permitted on a saved page in Main that the server says goes there in one step. */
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
        const answer = await workspacesApi.publishToMain(unique).catch(() => undefined)
        if (answer?.page) names.set(unique, answer.page)
        this.permitted = answer?.direct === true
      })
    })
  }
}

async function publish(host, option) {
  const context = await host.getContext(UMB_DOCUMENT_WORKSPACE_CONTEXT)
  const publishing = await host.getContext(UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT)
  if (!context || !publishing) return
  const unique = context.getUnique()
  const prompt = sharedCoveredPrompt()
  await publishToMain({
    page: names.get(unique) ?? context.getName?.() ?? '',
    option,
    button,
    open: (name) => workspacesApi.open(name),
    inWorkspace: (key) => prompt.inWorkspace(key, () => publishing.saveAndPublish()),
    merge: (key, more) => workspacesApi.merge(key, [], more),
    discard: (key) => workspacesApi.discard(key),
    stay: () => context.reload(),
    moveTo: async (key, said) => {
      if (said) sayNotPublished(unique, key, said)
      await switchWorkspace(key, { force: true })
    },
  })
}

export class CromboloPublishToMainAction extends UmbWorkspaceActionBase {
  async execute() {
    await publish(this, undefined)
  }
}

export class CromboloPublishToMainOptionAction extends UmbWorkspaceActionMenuItemBase {
  async execute() {
    await publish(this, this.args?.meta?.option)
  }
}

/** Registers the button, its menu and its condition, for the choices this person sees. */
export function registerPublishToMain(extensionRegistry, choices) {
  button = buttonOf(choices) ?? undefined
  extensionRegistry.registerMany(
    publishToMainManifests(choices, {
      condition: CromboloPublishToMainCondition,
      action: CromboloPublishToMainAction,
      option: CromboloPublishToMainOptionAction,
    }),
  )
}
