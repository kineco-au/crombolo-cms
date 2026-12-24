/**
 * Story 668: an item in a workspace waiting for approval, read only: the state the
 * workspace uses for a trashed item, as a site that takes its content by change uses it
 * (`content-locked-guard.js`). Kept as the workspace is sent, withdrawn or decided.
 * Registered by `workspaces.js`.
 */
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/workspace'
import { marksNow, watchMarks } from './workspace-marks.js'
import { readOnlyLine } from './workspace-request-model.js'

const READ_ONLY_RULE = 'CROMBOLO_WORKSPACE_SENT'

export class CromboloWorkspaceSent extends UmbControllerBase {
  #workspace
  #stop
  #said

  constructor(host) {
    super(host)
    this.consumeContext(UMB_WORKSPACE_CONTEXT, (workspace) => {
      this.#workspace = workspace
      this.#apply()
      // Loading an item clears the rules, so each item opened is held again.
      if (workspace?.unique) this.observe(workspace.unique, () => this.#apply(), '_sentUnique')
    })
    this.#stop = watchMarks(() => this.#apply())
  }

  #apply() {
    const guard = this.#workspace?.readOnlyGuard
    if (!guard) return
    const { workspace, marks } = marksNow()
    // Story 675: an approver looking round one sent back changes nothing in it either.
    const held = workspace && (marks?.sent === true || workspace.reviewing === true)
    const message = held ? readOnlyLine(marks) : undefined
    // A rule already there is not said again, so approved while it was open it is put anew.
    if (!held || message !== this.#said) guard.removeRule(READ_ONLY_RULE)
    if (held) guard.addRule({ unique: READ_ONLY_RULE, permitted: true, message })
    this.#said = message
  }

  destroy() {
    this.#stop?.()
    super.destroy()
  }
}

export { CromboloWorkspaceSent as api }
