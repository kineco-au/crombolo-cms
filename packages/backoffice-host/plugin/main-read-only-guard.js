/**
 * Story 1114: an item open in Main, read only, on the pattern of `workspace-sent-guard.js`: put
 * back as each item loads and as the tab changes place. Its fields read as text. Registered by
 * `main-read-only.js`.
 */
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/workspace'
import { MAIN_READ_ONLY_RULE } from './main-read-only-model.js'
import { inAWorkspace } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const AS_TEXT = [
  '--uui-input-background-color-readonly',
  '--uui-input-border-color-readonly',
  '--uui-textarea-background-color-readonly',
  '--uui-textarea-border-color-readonly',
]

export class CromboloMainReadOnly extends UmbControllerBase {
  #workspace

  constructor(host) {
    super(host)
    this.consumeContext(UMB_WORKSPACE_CONTEXT, (workspace) => {
      this.#workspace = workspace
      this.#apply()
      // Loading an item clears the rules, so each item opened is held again.
      if (workspace?.unique) this.observe(workspace.unique, this.#apply, '_mainUnique')
    })
    window.addEventListener(WORKSPACE_CHOSEN, this.#apply)
  }

  #apply = () => {
    const guard = this.#workspace?.readOnlyGuard
    if (!guard) return
    const held = !inAWorkspace()
    if (held) guard.addRule({ unique: MAIN_READ_ONLY_RULE, permitted: true })
    else guard.removeRule(MAIN_READ_ONLY_RULE)
    const { style } = this.getHostElement() ?? {}
    for (const property of AS_TEXT)
      if (held) style?.setProperty(property, 'transparent')
      else style?.removeProperty(property)
  }

  destroy() {
    window.removeEventListener(WORKSPACE_CHOSEN, this.#apply)
    super.destroy()
  }
}

export { CromboloMainReadOnly as api }
