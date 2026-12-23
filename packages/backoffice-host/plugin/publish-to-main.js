/**
 * Story 703: *Publish to Main* in place of *Save and publish*, where Main takes changes only by a
 * merge and the page goes there in one step (`publish-to-main-model.js`). Built as Umbraco's own
 * Save and publish is: a workspace action, split by a menu of workspace action menu items, one
 * per option of the one merge choice declared, then (story 778) *Schedule publish*, *Publish with
 * descendants* and *Unpublish*. Registered by `workspaces.js`.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import {
  UMB_DOCUMENT_PUBLISHING_WORKSPACE_CONTEXT,
  UMB_DOCUMENT_WORKSPACE_CONTEXT,
} from '@umbraco-cms/backoffice/document'
import {
  UmbRequestReloadChildrenOfEntityEvent,
  UmbRequestReloadStructureForEntityEvent,
} from '@umbraco-cms/backoffice/entity-action'
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import {
  UmbWorkspaceActionBase,
  UmbWorkspaceActionMenuItemBase,
} from '@umbraco-cms/backoffice/workspace'
import { sharedCoveredPrompt } from './covered-prompt.js'
import { CromboloCoveredActionElement, PUBLISHING } from './covered-save.js'
import { sayNotPublished } from './publish-to-main-line.js'
import {
  acceptedBy,
  buttonOf,
  publishToMain,
  publishToMainManifests,
  questionOf,
} from './publish-to-main-model.js'
import { askInSchedule } from './schedule-question.js'
import { switchWorkspace } from './workspace-choosing.js'
import { currentWorkspace, workspacesApi } from './workspace-client.js'

/** The button the site's choices give this person, set as it is registered. */
let button

/** Story 778: the merge choice *Schedule publish* asks in its dialog. */
let question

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

/** The tree's rows as Main has them now, the merge being done. */
async function reloadTree(host, context, does) {
  const events = await host.getContext(UMB_ACTION_EVENT_CONTEXT).catch(() => undefined)
  const item = { entityType: context.getEntityType(), unique: context.getUnique() }
  events?.dispatchEvent(new UmbRequestReloadStructureForEntityEvent(item))
  if (does === 'descendants') events?.dispatchEvent(new UmbRequestReloadChildrenOfEntityEvent(item))
}

async function publish(host, { option, does } = {}) {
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
    inWorkspace: async (key) => {
      const answered = does === 'schedule' && question ? askInSchedule(question) : undefined
      let stopped = false
      const done = await prompt.inWorkspace(key, async () => {
        try {
          await (does ? PUBLISHING[does].run(publishing) : publishing.saveAndPublish())
        } catch {
          stopped = true
        }
      })
      return { ...done, stopped, option: answered?.() }
    },
    merge: (key, more) => workspacesApi.merge(key, acceptedBy(does), more),
    discard: (key) => workspacesApi.discard(key),
    stay: async () => {
      await context.reload()
      await reloadTree(host, context, does)
    },
    moveTo: async (key, said) => {
      if (said) sayNotPublished(unique, key, said)
      await switchWorkspace(key, { force: true })
    },
  })
}

export class CromboloPublishToMainAction extends UmbWorkspaceActionBase {
  async execute() {
    await publish(this)
  }
}

export class CromboloPublishToMainOptionAction extends UmbWorkspaceActionMenuItemBase {
  async execute() {
    await publish(this, this.args?.meta)
  }
}

/** Registers the button, its menu and its condition, for the choices this person sees. */
export function registerPublishToMain(extensionRegistry, choices) {
  button = buttonOf(choices) ?? undefined
  question = questionOf(choices)
  extensionRegistry.registerMany(
    publishToMainManifests(choices, {
      condition: CromboloPublishToMainCondition,
      action: CromboloPublishToMainAction,
      option: CromboloPublishToMainOptionAction,
      element: CromboloCoveredActionElement,
    }),
  )
}
