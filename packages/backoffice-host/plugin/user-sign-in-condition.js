/**
 * `Crombolo.Condition.User.MayChangeSignIn`: the person signed in may change how this one
 * signs in, or with `match: false` may not (story 857). Registered by `user-sign-in.js`.
 */
import { UMB_ENTITY_CONTEXT } from '@umbraco-cms/backoffice/entity'
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { mayChangeSignIn } from './user-sign-in.js'

export class CromboloMayChangeSignInCondition extends UmbConditionBase {
  #unique

  constructor(host, args) {
    super(host, args)
    this.permitted = false
    this.consumeContext(UMB_ENTITY_CONTEXT, (entity) => {
      this.observe(entity?.unique, async (unique) => {
        this.#unique = unique
        this.permitted = false
        if (!unique) return
        const allowed = await mayChangeSignIn(unique)
        if (this.#unique === unique) this.permitted = allowed === (this.config.match ?? true)
      })
    })
  }
}

export { CromboloMayChangeSignInCondition as api }
