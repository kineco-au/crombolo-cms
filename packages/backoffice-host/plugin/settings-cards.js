/**
 * The Settings landing page's cards and which tree an editor sits beside
 * (story 234). Pure, so the unit tests read it outside a browser.
 */

export const STRUCTURE_MENU = 'Umb.Menu.StructureSettings'
export const CODE_MENU = 'Umb.Menu.Templating'
export const ADVANCED_MENU = 'Umb.Menu.AdvancedSettings'

/** The sidebar app that draws each tree, in its own place under Content (story 385). */
export const SIDEBAR_APPS = {
  structure: 'Crombolo.SectionSidebarMenu.Structure',
  code: 'Crombolo.SectionSidebarMenu.Code',
}

export const GROUPS = ['Access', 'Site', 'Health', 'History', 'Developers', 'Extensions', 'Other']

/** Our words for each tool, by the alias of its dashboard or menu item. */
export const CARDS = {
  'Crombolo.Dashboard.ContentSettings': {
    group: 'Site',
    title: 'Content settings',
    description: 'Page URL settings, redirects, and content relations',
  },
  'Crombolo.Dashboard.Search': {
    group: 'Site',
    title: 'Search',
    description: 'Site and page search index settings',
  },
  'Crombolo.Dashboard.Seo': {
    group: 'Site',
    title: 'SEO & sharing',
    description: 'What search engines and shared links show',
  },
  'Umb.MenuItem.Webhook': {
    group: 'Site',
    title: 'Webhooks',
    description: 'Tell other systems when content changes',
  },
  // Story 674: set in Main, read with Settings and changed with Code as well.
  'Crombolo.Dashboard.Workflows': {
    group: 'Site',
    title: 'Workflows',
    description: 'Who approves changes, stage by stage',
  },
  'Crombolo.Dashboard.Email': {
    group: 'Site',
    title: 'E-mail',
    description: 'The site email provider settings',
  },
  // Story 602: the tool that counts visits.
  'Crombolo.Dashboard.Analytics': {
    group: 'Site',
    title: 'Analytics',
    description: 'The tool that counts visits to this site',
  },
  'Umb.MenuItem.LogViewer': {
    group: 'Site',
    title: 'Logs',
    description: 'Search and read what the server has logged',
  },
  'Crombolo.Dashboard.BackgroundJobs': {
    group: 'Site',
    title: 'Background jobs',
    description: 'View scheduled and queued tasks',
  },
  // Story 429: a section of its own, opened from here.
  'Umb.Section.Users': {
    group: 'Access',
    title: 'Users and groups',
    description: "Manage the site's users and user groups",
  },
  // Here only where a live site is named; in Members otherwise (story 633).
  'Crombolo.Dashboard.MemberTypes': {
    group: 'Access',
    title: 'Member types',
    description: 'The kinds of member and what is kept for each',
  },
  'Crombolo.Dashboard.ServiceAccounts': {
    group: 'Access',
    title: 'Service accounts',
    description: 'Custom credentials for connecting external systems and services',
  },
  'Umb.Dashboard.HealthCheck': {
    group: 'Health',
    title: 'Service status',
    description: 'Run site service health checks',
  },
  'Umb.Dashboard.PublishedStatus': {
    group: 'Health',
    title: 'Caching',
    description: 'View or rebuild the content caches',
  },
  // Story 574: on every site, the one part of commerce that is.
  'Crombolo.Dashboard.Commerce': {
    group: 'Health',
    title: 'Commerce',
    description: 'Whether the shop is connected and answering',
  },
  'Crombolo.Dashboard.Changes': {
    group: 'History',
    title: 'Upgrades and imports',
    description: 'View or approve system changes',
  },
  'Crombolo.Dashboard.AuditLog': {
    group: 'History',
    title: 'Audit log',
    description: 'Who did what, when and from where',
  },
  // Story 238: a developer's view of what is loaded, apart from installing bundles.
  'Umb.MenuItem.Extensions': {
    group: 'Developers',
    title: 'Extension insights',
    description: 'What the back office has loaded, and from which extension',
  },
  'Crombolo.Dashboard.CiAccess': {
    group: 'Developers',
    title: 'Deployment pipelines',
    description: 'The deployment pipelines trusted to deploy to this site',
  },
  'Crombolo.Dashboard.TrustedSigners': {
    group: 'Developers',
    title: 'Trusted signers',
    description: 'The identities trusted to apply site bundles',
  },
  'Crombolo.Dashboard.Schema': {
    group: 'Developers',
    title: 'Schema',
    description: 'Import or export the model data types',
  },
  'Crombolo.Dashboard.Bundles': {
    group: 'Extensions',
    title: 'Extensions',
    description: 'Find, install and build extensions',
  },
}

/** Tools shown as tabs of the Content settings card, not as cards of their own. */
export const IN_CONTENT_SETTINGS = new Set([
  'Crombolo.Dashboard.Addresses',
  'Umb.Dashboard.RedirectManagement',
  'Umb.MenuItem.Relations',
])

/**
 * The landing page's groups, in order, each with its cards in the order above.
 * `dashboards` are `{ alias, label, description?, bundle?, path }`; `advanced`
 * are `{ alias, label, description?, bundle?, entityType }`. A card this file
 * has no words for takes its manifest's description, and a bundle's card goes
 * under the bundle's name, its group linking to the bundle. `structure` and `code` say whether the user may
 * open an item of that tree. Paths are relative to the section.
 *
 * @param {{
 *   dashboards?: { alias: string, label?: string, description?: string, bundle?: { name: string, packageName: string }, path: string }[],
 *   users?: boolean,
 *   advanced?: { alias: string, label?: string, description?: string, bundle?: { name: string, packageName: string }, entityType: string }[],
 * }} from
 * @returns {{ group: string, bundle?: { name: string, packageName: string, path: string }, cards: any[] }[]}
 */
export function settingsCards({ dashboards = [], advanced = [], users = false }) {
  const found = users ? [{ alias: 'Umb.Section.Users', path: 'users/workspace/user-root' }] : []
  for (const d of dashboards.filter((d) => !IN_CONTENT_SETTINGS.has(d.alias)))
    found.push({
      alias: d.alias,
      label: d.label,
      description: d.description,
      bundle: d.bundle,
      path: d.path,
    })
  for (const item of advanced.filter((item) => !IN_CONTENT_SETTINGS.has(item.alias)))
    found.push({
      alias: item.alias,
      label: item.label,
      description: item.description,
      bundle: item.bundle,
      path: `workspace/${item.entityType}`,
    })

  const order = Object.keys(CARDS)
  const cards = found
    .map((card) => {
      const words = CARDS[card.alias]
      return words
        ? { alias: card.alias, path: card.path, ...words }
        : {
            alias: card.alias,
            path: card.path,
            group: card.bundle?.name ?? 'Other',
            bundle: card.bundle,
            title: card.label ?? card.alias,
            description: card.description?.replace(/\.$/, ''),
          }
    })
    .sort((a, b) => rank(order, a.alias) - rank(order, b.alias))

  const builtIn = GROUPS.map((group) => ({
    group,
    cards: cards.filter((c) => !c.bundle && c.group === group),
  }))
  // A bundle's cards are a group of their own, after ours, by the bundle's name.
  const bundles = [
    ...new Map(cards.flatMap((c) => (c.bundle ? [[c.bundle.packageName, c.bundle]] : []))).values(),
  ]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((bundle) => ({
      group: bundle.name,
      bundle: { ...bundle, path: bundlePath(bundle.packageName) },
      cards: cards.filter((c) => c.bundle?.packageName === bundle.packageName),
    }))
  return [...builtIn, ...bundles].filter((g) => g.cards.length > 0)
}

/** Where the Bundles section shows an installed bundle, relative to the back office. */
export const bundlePath = (packageName) =>
  `section/settings/dashboard/extensions/installed?extension=${encodeURIComponent(packageName)}`

const rank = (order, alias) => {
  const at = order.indexOf(alias)
  return at === -1 ? order.length : at
}

const STRUCTURE_TYPES = [
  'document-type',
  'document-blueprint',
  'media-type',
  'data-type',
  'language',
]
const CODE_TYPES = ['partial-view', 'template', 'stylesheet', 'script']

/** The tree an editor for `entityType` sits beside, or undefined for none. */
export function treeFor(entityType) {
  if (typeof entityType !== 'string') return undefined
  if (STRUCTURE_TYPES.some((type) => entityType.startsWith(type))) return 'structure'
  if (CODE_TYPES.some((type) => entityType.startsWith(type))) return 'code'
  return undefined
}

/**
 * The trail above a Settings page: Settings, then the tree or tool it is in.
 * Paths are relative to the section; the last crumb is the page itself, and `home`
 * marks the crumb for the root of the back office, which is outside the section.
 *
 * @param {{ tree?: 'structure' | 'code', title?: string }} at
 */
export function crumbsFor({ tree, title } = {}) {
  const home = { label: 'Home', home: true }
  const settings = { label: 'Settings', path: '' }
  // A tree is reached from the menu under Content, which says where it is (story 289).
  if (tree) return []
  if (title) return [home, settings, { label: title }]
  return [home, { label: 'Settings' }]
}

/**
 * The card title of the Advanced tool an editor belongs to, by the entity type
 * the editor opened, e.g. `webhook` for a webhook under `webhook-root`.
 *
 * @param {{ alias: string, label?: string, entityType?: string }[]} advanced
 * @param {string | undefined} entityType
 */
/** An advanced tool's title section, from its card's words, or undefined. Pure. */
export function advancedTool(advanced, entityType) {
  if (typeof entityType !== 'string') return undefined
  const item = advanced.find((m) => typeof m.entityType === 'string' && entityType === m.entityType)
  const card = item && CARDS[item.alias]
  return card ? { heading: card.title, description: card.description } : undefined
}

export function advancedToolTitle(advanced, entityType) {
  if (typeof entityType !== 'string') return undefined
  const item = advanced.find(
    (m) =>
      typeof m.entityType === 'string' &&
      (entityType === m.entityType || entityType.startsWith(m.entityType.replace(/-root$/, ''))),
  )
  return item ? (CARDS[item.alias]?.title ?? item.label) : undefined
}
