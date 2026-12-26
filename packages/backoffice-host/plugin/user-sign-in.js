/**
 * How a person signs in is changed only by someone who has everything they have (story 857):
 * Users offers *Change password*, *Two-factor* and *Resend invitation* for no one else, and
 * keeps their e-mail address and user name read only. The server refuses each too.
 */
import { callerOf } from './api.js'

export const SIGN_IN_CONDITION = {
  type: 'condition',
  alias: 'Crombolo.Condition.User.MayChangeSignIn',
  name: 'Crombolo User Sign-in May Be Changed',
  api: () => import('./user-sign-in-condition.js'),
}

/** The actions that change how a person signs in. */
export const SIGN_IN_ACTIONS = [
  'Umb.EntityAction.User.ChangePassword',
  'Umb.EntityAction.User.ConfigureMfa',
  'Umb.EntityAction.User.ResendInvite',
]

/** Asks about people, those asked for together in one call; no answer is a no. */
export function signInAsker(send) {
  const ask = callerOf('users-managed', { send })
  let waiting
  return (key) => {
    if (!waiting) {
      const keys = new Set()
      const answer = Promise.resolve()
        .then(() => {
          waiting = undefined
          return ask(`?${[...keys].map((k) => `signIn=${encodeURIComponent(k)}`).join('&')}`)
        })
        .then((body) => new Set(body?.signIn ?? []))
        .catch(() => new Set())
      waiting = { keys, answer }
    }
    waiting.keys.add(key)
    return waiting.answer.then((allowed) => allowed.has(key))
  }
}

/** Whether the person signed in may change how this one signs in. */
export const mayChangeSignIn = signInAsker()

const DETAILS = 'Umb.WorkspaceView.User.Details'

const details = {
  element: () => import('./user-details.js'),
  weight: 90,
  meta: { label: '#general_details', pathname: 'details', icon: 'edit' },
}

const onUser = { alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.User' }

/** A person's details, Umbraco's with their handle beside them (story 869). */
export const OWN_DETAILS = {
  ...details,
  type: 'workspaceView',
  alias: 'Crombolo.WorkspaceView.User.DetailsWithHandle',
  name: 'Crombolo User Details',
  overwrites: DETAILS,
  conditions: [onUser, { alias: SIGN_IN_CONDITION.alias }],
}

/** The same with their e-mail address and user name to read, in place of Umbraco's. */
export const READ_ONLY_DETAILS = {
  ...details,
  type: 'workspaceView',
  alias: 'Crombolo.WorkspaceView.User.Details',
  name: 'Crombolo User Details, Sign-in Read Only',
  meta: { ...details.meta, readOnly: true },
  conditions: [onUser, { alias: SIGN_IN_CONDITION.alias, match: false }],
}

export const onInit = (_host, extensionRegistry) => {
  extensionRegistry.register(SIGN_IN_CONDITION)
  extensionRegistry.register(OWN_DETAILS)
  extensionRegistry.register(READ_ONLY_DETAILS)
  for (const alias of [...SIGN_IN_ACTIONS, DETAILS])
    extensionRegistry.appendCondition(alias, { alias: SIGN_IN_CONDITION.alias })
}
