/**
 * A member type's sensitive fields, as someone outside the Sensitive data group sees them on
 * its Design tab (story 854): read only, saying who may change them. The fork's
 * `keptPropertyTypes` asks for them; the server refuses the change whatever this shows.
 */
import { keptFields } from './sensitive-fields-model.js'

export const onInit = async () => {
  const [
    { umbCromboloHooks },
    { UMB_CURRENT_USER_CONTEXT },
    { UMB_CONTENT_TYPE_WORKSPACE_CONTEXT },
  ] = await Promise.all([
    import('@umbraco-cms/backoffice/extension-registry'),
    import('@umbraco-cms/backoffice/current-user'),
    import('@umbraco-cms/backoffice/content-type'),
  ])
  umbCromboloHooks.keptPropertyTypes = (field, tell) => {
    let user
    let saved
    const say = () =>
      tell(keptFields(saved, user), 'Only the Sensitive data group can change this field')
    field.consumeContext(UMB_CURRENT_USER_CONTEXT, (context) => {
      field.observe(
        context?.currentUser,
        (now) => {
          user = now
          say()
        },
        'cromboloSensitiveUser',
      )
    })
    field.consumeContext(UMB_CONTENT_TYPE_WORKSPACE_CONTEXT, (workspace) => {
      field.observe(
        workspace?.persistedData,
        (now) => {
          saved = now
          say()
        },
        'cromboloSensitiveType',
      )
    })
  }
}
