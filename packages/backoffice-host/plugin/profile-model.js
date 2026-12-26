/** What *Your profile* and its menu hold, and when leaving it asks (story 870). Pure. */

/** The client's own actions, each with a place of its own on the page. */
export const ACTIONS = {
  edit: 'Umb.CurrentUser.Button.Edit',
  password: 'Umb.CurrentUser.Button.ChangePassword',
  twoFactor: 'Umb.CurrentUser.App.MfaLoginProviders',
  services: 'Umb.CurrentUser.App.ExternalLoginProviders',
}

const OWN = new Set(Object.values(ACTIONS))

/**
 * Whether an action is an extension's, drawn as it draws itself.
 *
 * @param {{ alias: string }} manifest
 */
export const isExtensionAction = (manifest) => !OWN.has(manifest.alias)

const REPLACED = new Set([
  'Umb.UserProfileApp.CurrentUser.Theme',
  'Umb.UserProfileApp.CurrentUser.Profile',
])

/**
 * Whether a box is on the page. The client's two that ours overwrite are left out by name too, as
 * they can be registered first and drawn for a moment.
 *
 * @param {{ alias: string }} manifest
 */
export const isOnPage = (manifest) => !REPLACED.has(manifest.alias)

/**
 * The menu's items, in order.
 *
 * @param {{ isAdmin?: boolean } | undefined} person
 */
export const menuItems = (person) => [
  { id: 'profile', label: 'Your profile', path: 'section/profile' },
  ...(person?.isAdmin ? [{ id: 'view-as', label: 'View as' }] : []),
  { id: 'sign-out', label: 'Sign out', apart: true },
]

/**
 * The item a key moves to, or undefined for a key that moves nowhere.
 *
 * @param {string} key
 * @param {number} at
 * @param {number} count
 */
export const movedTo = (key, at, count) =>
  ({ ArrowDown: (at + 1) % count, ArrowUp: (at - 1 + count) % count, Home: 0, End: count - 1 })[key]

/**
 * A picture's addresses as the client's avatar takes them, one for each of its five sizes, the
 * largest given standing in for those that are not.
 *
 * @param {string[] | undefined} urls
 */
export const pictureUrls = (urls) =>
  urls?.length ? Array.from({ length: 5 }, (_, size) => urls[size] ?? urls.at(-1)) : []

const same = (a, b) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase()

/**
 * What saving would change: the picture, the language, or nothing.
 *
 * @param {{ file?: unknown, removed?: boolean, language?: string }} draft
 * @param {{ avatarUrls?: string[], languageIsoCode?: string } | undefined} person
 */
export const changes = (draft, person) => ({
  picture: draft.file
    ? 'set'
    : draft.removed && (person?.avatarUrls?.length ?? 0) > 0
      ? 'removed'
      : undefined,
  language:
    draft.language && !same(draft.language, person?.languageIsoCode) ? draft.language : undefined,
})

export const isUnsaved = (changed) => Boolean(changed.picture || changed.language)

/**
 * Whether an address is outside the page.
 *
 * @param {string | URL | null | undefined} url
 * @param {string} base the document's
 */
export const leavesProfile = (url, base) => {
  if (!url) return false
  const page = new URL('section/profile', base).pathname
  const to = new URL(url, base).pathname
  return to !== page && !to.startsWith(`${page}/`)
}

/**
 * The services a person may link by hand, each with whether it is linked.
 *
 * @param {Array<{ providerSchemeName: string, providerKey?: string | null, isLinkedOnUser?: boolean, hasManualLinkingEnabled?: boolean }>} known the site's
 * @param {Array<{ name?: string, forProviderName: string, meta?: { label?: string, linking?: { allowManualLinking?: boolean } } }>} manifests `authProvider`s
 */
export const services = (known, manifests) =>
  (manifests ?? [])
    .filter((manifest) => manifest.meta?.linking?.allowManualLinking)
    .map((manifest) => {
      const found = (known ?? []).find((p) => p.providerSchemeName === manifest.forProviderName)
      return {
        scheme: manifest.forProviderName,
        label: manifest.meta?.label ?? manifest.forProviderName,
        key: found?.providerKey ?? undefined,
        linked: found?.isLinkedOnUser === true,
        mayLink: found?.hasManualLinkingEnabled === true,
      }
    })
