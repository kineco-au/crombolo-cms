/** What the translation screens say and offer (story 585). Pure, so tested on its own. */

const JOB_STATES = {
  sent: 'Waiting for its translation',
  review: 'In review',
  done: 'Done',
  cancelled: 'Cancelled',
}

export const jobState = (job) => JOB_STATES[job.state] ?? job.state

/** What a job holds, in a few words. */
export const jobHolds = ({ items }) => {
  const count = (kind, one, many) => {
    const n = items.filter((item) => item.kind === kind).length
    return n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]
  }
  return [
    ...count('page', 'page', 'pages'),
    ...count('dictionary', 'dictionary item', 'dictionary items'),
  ].join(', ')
}

/** What can be done with a job as it stands. */
export const jobActions = (job) => ({
  download: job.state !== 'cancelled',
  upload: job.state === 'sent',
  cancel: job.state === 'sent',
  review: job.state === 'review' && Boolean(job.workspace),
})

/** A page's language, in the Info tab's words. */
export const languageSays = (language) => {
  if (language.state === 'current') return 'Up to date'
  if (language.state === 'none') return language.exists ? 'Not tracked' : 'Not translated'
  return `Behind: ${language.behind.map((b) => b.label).join(', ')}`
}

/** Whether a language of a page can be marked up to date. */
export const mayMark = (status, language) =>
  status.mayMark && language.mayEdit && language.exists && language.state !== 'current'

/** Whether the page can be sent into any language. */
export const maySend = (status) =>
  status.maySend && status.languages.some((language) => language.mayEdit && !language.job)

/** The order to send, or undefined while there is nothing chosen to send or nowhere to send it. */
export const orderFrom = ({ pages, dictionary, allDictionary, descendants, to, all }) =>
  to.length === 0 || (pages.length === 0 && dictionary.length === 0 && !allDictionary)
    ? undefined
    : { pages, dictionary, allDictionary, descendants: descendants && pages.length > 0, to, all }

/** What was left out of what was sent, each once. */
export const skippedLines = (skipped) => [
  ...new Set(skipped.map(({ name, language, says }) => `${name} (${language}): ${says}`)),
]
