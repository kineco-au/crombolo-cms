/**
 * What the dialog shown when a session ends needs from before it: how the person signed in,
 * learnt while their session lasts, and a say in the page being left.
 */
import { UMB_AUTH_CONTEXT } from '@umbraco-cms/backoffice/auth'
import { UmbContextConsumerController } from '@umbraco-cms/backoffice/context-api'
import { watchLeaving } from './leaving.js'
import { sessionChanged } from './signed-in-with.js'

export const onInit = (host) => {
  watchLeaving()
  new UmbContextConsumerController(host, UMB_AUTH_CONTEXT, (auth) => {
    auth?.isAuthorized.subscribe((authorized) => sessionChanged(authorized))
  })
}
