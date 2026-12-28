/** Story 993: what `publish-alone.js` registers: who sees *Publish*, and what it does. */
import { createExtensionApi } from '@umbraco-cms/backoffice/extension-api'
import {
  createExtensionApiByAlias,
  UmbConditionBase,
  umbExtensionsRegistry,
} from '@umbraco-cms/backoffice/extension-registry'
import { UMB_WORKSPACE_CONTEXT, UmbWorkspaceActionBase } from '@umbraco-cms/backoffice/workspace'

/** Permitted where the person holds Publish on the open item and not Update; `match` is its kind. */
export class CromboloPublishAloneCondition extends UmbConditionBase {
  #may = { Update: false, Publish: false }

  constructor(host, args) {
    super(host, args)
    const kind = this.config.match
    for (const verb of ['Update', 'Publish'])
      createExtensionApiByAlias(this, `Umb.Condition.UserPermission.${kind}`, [
        {
          config: { allOf: [`Umb.${kind}.${verb}`] },
          onChange: (permitted) => {
            this.#may[verb] = permitted
            this.permitted = this.#may.Publish && !this.#may.Update
          },
        },
      ])
  }
}

export class CromboloPublishAloneAction extends UmbWorkspaceActionBase {
  async execute() {
    const context = await this.getContext(UMB_WORKSPACE_CONTEXT)
    const unique = context?.getUnique?.()
    const manifest = umbExtensionsRegistry.getByAlias(this.args.meta.publishes)
    if (!unique || !manifest) return
    const publish = await createExtensionApi(this, manifest, [
      { unique, entityType: context.getEntityType(), meta: manifest.meta },
    ])
    await publish?.execute()
    await context.reload?.()
  }
}
