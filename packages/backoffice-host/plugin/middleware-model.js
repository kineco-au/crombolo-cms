/**
 * Story 770: the site's middleware as the back office shows it: in the components tree, in the
 * list of what runs in the order it runs, and on a module's screen. Pure.
 */
import { moduleChoices, moduleRow, underFolder } from './module-model.js'

/** Told on `window` once a middleware is saved, made, renamed, deleted, moved or turned off or on. */
export const MIDDLEWARE_CHANGED = 'crombolo:middleware-changed'

/** Where the Middleware row and its screens open. */
export const MIDDLEWARE = moduleRow('middleware')

export const middlewareChoices = (kind, path, editable, folders = true) =>
  moduleChoices('New middleware', kind, path, editable, folders)

export const middlewareUnder = (list, folder = '') =>
  underFolder(list, folder, (module) => ({ count: module.middleware.length }))

/** "Runs Old shop, Region.", for a module or every one in a folder; `''` for none. */
export function runsWords(list, path) {
  const names = (list?.modules ?? [])
    .filter((module) => module.path === path || module.path.startsWith(`${path}/`))
    .flatMap((module) => module.middleware.map(({ name }) => name))
  return names.length > 0 ? `Runs ${names.join(', ')}.` : ''
}

const STAGES = [
  { stage: 'request', label: 'Request' },
  { stage: 'route', label: 'Route' },
  { stage: 'page', label: 'Page' },
]

export const stageLabel = (stage) => STAGES.find((one) => one.stage === stage)?.label ?? stage

/**
 * The list by stage, those with nothing left out. Each of the site's files says whether it can
 * go up or down: among the files of its stage alone, as what the config lists stays put.
 */
export function byStage(list) {
  return STAGES.map(({ stage, label }) => {
    const all = (list?.middleware ?? []).filter((one) => one.stage === stage)
    const files = all.filter(({ from }) => from.kind === 'site')
    return {
      label,
      items: all.map((one) => ({
        ...one,
        up: files.includes(one) && files[0] !== one,
        down: files.includes(one) && files.at(-1) !== one,
      })),
    }
  }).filter(({ items }) => items.length > 0)
}

/** Whether a row says it is not run: its switch says so of one turned off by itself. */
export const saysNotRun = ({ on, notRun }) => on && notRun !== null

/** "6 in order". */
export const inOrder = (n) => `${n} in order`

/** The way a request goes, Crombolo's own steps fixed. */
export const STEPS = [
  { label: 'Request middleware' },
  { label: 'Public files', fixed: true },
  { label: 'Routes', fixed: true },
  { label: 'Redirects', fixed: true },
  { label: 'Finding the page', fixed: true },
  { label: 'Route middleware' },
  { label: 'Public access', fixed: true },
  { label: 'Page middleware' },
  { label: 'The page', fixed: true },
]

/** Why middleware opens read-only, in the screen's words; undefined when it may be saved. */
export const middlewareReadOnlyWords = (because) =>
  because === 'locked'
    ? "Middleware is kept with the site's code, which can't be changed on this site."
    : undefined

const CHANGE_WORDS = { added: 'Added', removed: 'Taken away', changed: 'Changed', order: 'Order' }

/** How a merge's row begins: "Added", "Taken away", "Changed", or "Order" for a stage's. */
export const middlewareWord = ({ change }) => CHANGE_WORDS[change] ?? change
