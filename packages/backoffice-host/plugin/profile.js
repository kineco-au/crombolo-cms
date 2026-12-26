/**
 * *Your profile* (story 870): a section of its own that everyone signed in may open, with no tab,
 * reached from the picture at the top right (`profile-menu.js`).
 * docs/backoffice-hosting.md, "Your profile".
 */
import { ONE_SIDE } from './sides.js'

export const PROFILE_SECTION = {
  type: 'section',
  alias: 'Crombolo.Section.Profile',
  name: 'Crombolo Your Profile',
  element: () => import('./profile-page.js'),
  weight: -1000,
  meta: {
    label: '#user_yourProfile',
    pathname: 'profile',
    cromboloSide: 'none',
    cromboloFollowsWorkspace: true,
  },
}

export const onInit = async (_host, extensionRegistry) => {
  const { umbCromboloHooks } = await import('@umbraco-cms/backoffice/extension-registry')
  // Before the section is registered, or the header would list it.
  umbCromboloHooks.sides ??= ONE_SIDE
  extensionRegistry.register(PROFILE_SECTION)
}
