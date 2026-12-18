/**
 * Going to and from New translation job (story 600): where it was opened from, for Cancel, and
 * what a send left out, for the list it goes to.
 */
import { newJobPath, translationsPath } from './translation-model.js'

const root = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

let cameFrom
let notSent = []

/** Opens New translation job, started from pages or a dictionary item, or from nothing. */
export function openNewJob(
  start = {},
  section = start.dictionary?.length ? 'translation' : 'content',
) {
  cameFrom = `${location.pathname}${location.search}`
  history.pushState(null, '', `${root()}/${newJobPath(start, section)}`)
}

/** Back to where New translation job was opened from; the list when that is not known. */
export function leaveNewJob(section) {
  const to = cameFrom ?? `${root()}/${translationsPath(section)}`
  cameFrom = undefined
  history.pushState(null, '', to)
}

/** To the list, with the job made open and what was left out of it said there. */
export function showSent(section, job, skipped) {
  cameFrom = undefined
  notSent = skipped ?? []
  history.pushState(
    null,
    '',
    `${root()}/${translationsPath(section)}${job ? `?job=${encodeURIComponent(job)}` : ''}`,
  )
}

/** What the last send left out, said once. */
export function takeNotSent() {
  const said = notSent
  notSent = []
  return said
}
