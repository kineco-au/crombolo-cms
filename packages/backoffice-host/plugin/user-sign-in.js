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

const PROFILE = 'umb-user-workspace-profile-settings'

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

/** Has the profile box keep its e-mail address and user name read only until `may` says yes. */
export function guardProfile(element, may = mayChangeSignIn) {
  const { updated } = element.prototype
  const known = new WeakMap()
  const apply = (profile) => {
    const allowed = known.get(profile)?.allowed === true
    for (const input of profile.renderRoot.querySelectorAll('[name="email"], [name="username"]'))
      input.readonly = !allowed
  }
  element.prototype.updated = function (changed) {
    updated?.call(this, changed)
    const unique = this._user?.unique
    if (unique && known.get(this)?.unique !== unique) {
      known.set(this, { unique, allowed: false })
      may(unique).then((allowed) => {
        if (known.get(this)?.unique !== unique) return
        known.set(this, { unique, allowed })
        apply(this)
      })
    }
    apply(this)
  }
}

export const onInit = (_host, extensionRegistry) => {
  extensionRegistry.register(SIGN_IN_CONDITION)
  for (const alias of SIGN_IN_ACTIONS)
    extensionRegistry.appendCondition(alias, { alias: SIGN_IN_CONDITION.alias })
  globalThis.customElements?.whenDefined(PROFILE).then(guardProfile)
}
