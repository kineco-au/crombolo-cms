/**
 * The live site, where a site names one (story 545): what is known of it, shared by the
 * switcher, the line under the header and the page in place of a live-side section; and
 * the two sides put to work through `umbCromboloHooks.sides`. Loading the back office reads
 * only what this site last learned, and sends the live site nothing, as does each read after
 * (story 829): a check goes as a live-side section opens, or as Try again is pressed.
 * docs/backoffice-hosting.md, "The two sides".
 */
import { callerOf } from './api.js'
import { INBOX_CHANGED } from './inbox-count.js'
import { liveSiteAsks } from './live-site-asks-model.js'
import { PUBLISHED } from './publishing-contract.js'
import {
  backOfficeBase,
  below,
  forwardedPath,
  opensFor,
  sectionPath,
  sidedSections,
  sideEntries,
  sideOf,
  sidesOf,
  withSide,
} from './sides.js'
import { LIVE_SITE_CHANGED } from './workspace-contract.js'

const ask = async (send, path = '', init = undefined) => {
  const answer = await callerOf('live-site', { send })(path, init).catch(() => null)
  return answer?.names ? answer : null
}

/** What this site last learned of the live site, or null where none is named. */
export const readLiveSite = (send) => ask(send)

let reading

/** The answer the back office loaded with, read once for everything that asks at start-up. */
export const liveSiteAtStart = () => {
  reading ??= readLiveSite()
  return reading
}

let current = null
const listeners = new Set()
/** Answers shown by anything but a read, and reads begun: a read shows only if neither moved on. */
let others = 0
let reads = 0

const show = (answer) => {
  current = answer
  for (const listener of [...listeners]) listener(answer)
}

/** The last answer, shared by everything that shows it. */
export const liveSiteState = {
  get: () => current,
  set(answer) {
    others += 1
    show(answer)
  },
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

/**
 * Reads again what this site last learned, and shows it. A read that fails, answers nothing or
 * is overtaken by a newer answer leaves what is shown.
 */
export async function readAgain(send) {
  const read = ++reads
  const before = others
  const answer = await readLiveSite(send)
  if (!answer || read !== reads || others !== before) return
  if (JSON.stringify(answer) !== JSON.stringify(current)) show(answer)
}

const sectionOf = (pathname) =>
  /^(?:live\/)?section\/[^/]+/.exec(below(pathname, backOfficeBase()))?.[0] ?? ''

/** The server event an open back office hears as anyone puts something live or takes it down. */
export const PUBLISHED_EVENT_SOURCE = 'Crombolo:Published'

/**
 * Story 829: reads again as the tab shows, after a publishing call, as the Inbox changes, as the
 * person moves to another section, and every five minutes, as `liveSiteAsks` allows; and sooner as
 * an extension says something changed (`LIVE_SITE_CHANGED`, story 859). Answers
 * `ask`, for the server's events, and `stop`.
 *
 * @param {EventTarget & { location: { pathname: string } }} [win]
 * @param {EventTarget & { hidden: boolean }} [doc]
 * @param {() => unknown} [read]
 * @param {Parameters<typeof liveSiteAsks>[2]} [clock]
 */
export function keepCurrent(win = window, doc = document, read = readAgain, clock = undefined) {
  const asks = liveSiteAsks(
    () => read(),
    () => doc.hidden === true,
    clock,
  )
  let section = sectionOf(win.location.pathname)
  const moved = () => {
    const now = sectionOf(win.location.pathname)
    if (now === section) return
    section = now
    asks.ask()
  }
  doc.addEventListener('visibilitychange', asks.shown)
  win.addEventListener(PUBLISHED, asks.ask)
  win.addEventListener(INBOX_CHANGED, asks.ask)
  win.addEventListener(LIVE_SITE_CHANGED, asks.soon)
  win.addEventListener('navigationend', moved)
  return {
    ask: asks.ask,
    stop() {
      doc.removeEventListener('visibilitychange', asks.shown)
      win.removeEventListener(PUBLISHED, asks.ask)
      win.removeEventListener(INBOX_CHANGED, asks.ask)
      win.removeEventListener(LIVE_SITE_CHANGED, asks.soon)
      win.removeEventListener('navigationend', moved)
      asks.stop()
    },
  }
}

/** How long one check is shared by what opens together. */
export const CHECK_SHARED_MS = 2000

let checking
let checkedAt = 0

/**
 * Asks this site to check the live site, sharing one recent answer. A check that gets no
 * answer from this site counts as the live site not answering.
 */
export function checkLiveSite(options = {}) {
  const now = Date.now()
  if (!options.fresh && checking && now - checkedAt < CHECK_SHARED_MS) return checking
  checkedAt = now
  checking = ask(options.fetcher, '/check', { method: 'POST' }).then((answer) => {
    const next = answer ?? (current ? { ...current, state: 'not-answering' } : null)
    liveSiteState.set(next)
    return next
  })
  return checking
}

/** Tells the back office to open again a live-side section the not-answering page stood in for. */
export const reopenSection = () => window.dispatchEvent(new Event('crombolo:reopen-section'))

/**
 * The two sides as the fork asks for them (`umbCromboloHooks.sides`).
 *
 * @param {() => Array<{ type?: string }>} extensions every extension registered, sections and
 *   the `cromboloSectionSide` entries that give a section registered in code its side
 * @param {() => string} backOffice the back office's own path, e.g. `/crombolo/`
 * @param {() => Promise<HTMLElement>} awayPage the page in place of a live-side section
 * @param {(options?: object) => Promise<{ state?: string } | null>} [check]
 */
export const sidesHooks = (extensions, backOffice, awayPage, check = checkLiveSite) => ({
  sideOf: (pathname) => sideOf(below(pathname, backOffice())),
  sidesOf: (section) => sidesOf(withSide(section, sideEntries(extensions()))),
  pathOf: sectionPath,
  forward(pathname, search) {
    const path = below(pathname, backOffice())
    const type = MEMBER_TYPE_EDITOR.exec(path ?? '')
    const to = type
      ? `section/settings${type[1]}`
      : forwardedPath(path, sidedSections(extensions()))
    return to ? `${backOffice()}${to}${search ?? ''}` : undefined
  },
  async away(_section) {
    return opensFor(await check()) ? undefined : awayPage()
  },
})

const layout = (section) => ({
  type: 'sectionLayout',
  alias: section.alias.replace('.Section.', '.SectionLayout.'),
  name: `${section.name} Layout`,
  forSection: section.alias,
  element: () => import('./live-content-section.js'),
})

/**
 * Live Content and Live Media (story 546): the live site's pages and media, on the live side
 * only, each with the grant of its own on this side. Registered only where a live site is
 * named, as without one they would be sections of this side.
 */
export const LIVE_SECTIONS = [
  {
    type: 'section',
    alias: 'Crombolo.Section.LiveContent',
    name: 'Crombolo Live Content Section',
    weight: 1000,
    meta: {
      label: 'Content',
      pathname: 'content',
      cromboloSide: 'live',
      allowedWith: 'Umb.Section.Content',
    },
  },
  {
    type: 'section',
    alias: 'Crombolo.Section.LiveMedia',
    name: 'Crombolo Live Media Section',
    weight: 900,
    meta: {
      label: 'Media',
      pathname: 'content/media',
      cromboloSide: 'live',
      allowedWith: 'Umb.Section.Media',
    },
  },
]

/**
 * Approvals' layout where a live site is named (story 547): the live side's in the frame every
 * live section shares, this side's as Umbraco draws it.
 */
export const APPROVALS_LAYOUT = {
  type: 'sectionLayout',
  alias: 'Crombolo.SectionLayout.Workflow',
  name: 'Crombolo Approvals Layout',
  forSection: 'Crombolo.Section.Approvals',
  element: () => import('./approvals-section.js'),
}

/**
 * Member types where a live site is named (story 633): Members is then that site's, and the
 * types are this one's, so they are a screen of Settings.
 */
export const MEMBER_TYPES_SCREEN = {
  type: 'dashboard',
  alias: 'Crombolo.Dashboard.MemberTypes',
  name: 'Crombolo Member Types',
  element: () => import('./definition-type-tree.js'),
  meta: {
    label: 'Member types',
    pathname: 'member-types',
    of: 'member',
    open: true,
    editor: 'section/settings/workspace',
  },
  conditions: [
    { alias: 'Umb.Condition.SectionAlias', match: 'Umb.Section.Settings' },
    { alias: 'Umb.Condition.SectionUserPermission', match: 'Umb.Section.Members' },
  ],
}

const MEMBER_TYPE_EDITOR = /^section\/member-management(\/workspace\/member-type.*)$/

/** The sections and their layouts, as registered, with Approvals' layout first. */
export const liveSectionManifests = () => [
  APPROVALS_LAYOUT,
  ...LIVE_SECTIONS.flatMap((s) => [s, layout(s)]),
]

export const onInit = async (host, extensionRegistry) => {
  const answer = await liveSiteAtStart()
  if (!answer) return
  liveSiteState.set(answer)
  const { ask } = keepCurrent()
  import('@umbraco-cms/backoffice/management-api').then(
    ({ UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT }) =>
      host.consumeContext(UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT, (context) => {
        if (!context) return
        host.observe(
          context.byEventSourcesAndEventTypes([PUBLISHED_EVENT_SOURCE], ['Changed']),
          (event) => event && ask(),
        )
      }),
  )
  for (const manifest of [...liveSectionManifests(), MEMBER_TYPES_SCREEN])
    if (!extensionRegistry.isRegistered(manifest.alias)) extensionRegistry.register(manifest)
  const [{ umbCromboloHooks }] = await Promise.all([
    import('@umbraco-cms/backoffice/extension-registry'),
    import('./side-switcher.js'),
  ])
  umbCromboloHooks.sides = sidesHooks(
    () => extensionRegistry.getAllExtensions(),
    backOfficeBase,
    async () => (await import('./live-site-away.js')).awayPage(),
  )
}
