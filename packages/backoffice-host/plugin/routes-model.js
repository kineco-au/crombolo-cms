/**
 * Story 767: the site's routes as the back office shows them: in the components tree, in the
 * list of every address the site answers, and on a module's screen. Pure.
 */
import { moduleChoices, moduleRow, underFolder } from './module-model.js'

/** Told on `window` once a route module or folder is saved, made, renamed or deleted. */
export const ROUTES_CHANGED = 'crombolo:routes-changed'

/** Where the Routes row and its screens open. */
export const ROUTES = moduleRow('routes')

export const routeChoices = (kind, path, editable, folders = true) =>
  moduleChoices('New route', kind, path, editable, folders)

export const routesUnder = (list, folder = '') =>
  underFolder(list, folder, (module) => ({ count: module.routes.length }))

/** "Answers /api/records, /api/records/:id.", for a module or every one in a folder; `''` for none. */
export function answersWords(list, path) {
  const addresses = (list?.modules ?? [])
    .filter((module) => module.path === path || module.path.startsWith(`${path}/`))
    .flatMap((module) => module.routes.map((route) => route.address))
  return addresses.length > 0 ? `Answers ${[...new Set(addresses)].join(', ')}.` : ''
}

/** "1 address", "6 addresses". */
export const addressesCount = (n) => `${n} ${n === 1 ? 'address' : 'addresses'}`

/** "1 route", "2 routes". */
export const routesCount = (n) => `${n} ${n === 1 ? 'route' : 'routes'}`

/** "Anyone may call it". */
export const mayCallWords = (route) => `${route.callers} may call it`

const NAMED = 3

/** The pages a row names as hidden, and how many more there are. */
export const hiddenPages = (route) => ({
  pages: route.hides.slice(0, NAMED),
  more: Math.max(0, route.hides.length - NAMED),
})

/** Where a published page opens. */
export const pageHref = (key) => `section/content/workspace/document/edit/${key}`

/** Why routes open read-only, in the screen's words; undefined when they may be saved. */
export const routesReadOnlyWords = (because) =>
  because === 'locked'
    ? "Routes are kept with the site's code, which can't be changed on this site."
    : undefined

const CHANGE_WORDS = { added: 'Added', removed: 'Taken away', changed: 'Changed' }

/** Story 769: what a merge does to an address, in a word. */
export const routeWord = (route) => CHANGE_WORDS[route.change] ?? route.change

const answeredAs = ({ methods, callers }) =>
  `${methods.join(', ')}, ${callers.charAt(0).toLowerCase()}${callers.slice(1)}`

/** "GET, members", and how it was where the merge changes that. */
export const routeQuiet = (route) =>
  `${answeredAs(route)}${route.was ? `, was ${answeredAs(route.was)}` : ''}`

/** The protections a merge turns off for an address, as its row says them. */
export const routeBadgeWords = (route) => route.off ?? []

/** The addresses of a merge that nothing will answer after it. */
export const lostRoutes = (routes) => (routes ?? []).filter((route) => route.accept)

export const fileName = (path) => path.split('/').pop()

/**
 * What the check before a save says to do: `save`, `ask` with what it asks, or `problem`. One
 * the person may not make is left to the save, which refuses it in its own words.
 */
export function afterCheck(answer) {
  if (!answer.ok)
    return answer.status === 403 || answer.status === 409
      ? { next: 'save' }
      : { next: 'problem', message: answer.message ?? 'It could not be saved.' }
  if (answer.problems.length > 0) return { next: 'problem', message: answer.problems.join('\n') }
  return answer.asks.length > 0 ? { next: 'ask', asks: answer.asks } : { next: 'save' }
}
