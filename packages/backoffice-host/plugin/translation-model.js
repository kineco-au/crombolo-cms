/** What the translation screens say and offer (story 585). Pure, so tested on its own. */

const JOB_STATES = {
  sent: 'Waiting for its translation',
  review: 'In review',
  done: 'Done',
  cancelled: 'Cancelled',
}

export const jobState = (job) => {
  const said = JOB_STATES[job.state] ?? job.state
  if (!job.service) return said
  if (job.state === 'sent') return `Waiting for ${job.service.name}`
  return job.state === 'review' || job.state === 'done' ? `${said}, from ${job.service.name}` : said
}

/** Whether a job's state is the way into its workspace: while what came back is reviewed there. */
export const opensWorkspace = (job) => job.state === 'review' && Boolean(job.workspace)

/** Why a job sent to a service waits, and when it is next asked. */
export const serviceSays = (job, at = (iso) => iso) => {
  const service = job.service
  if (!service || job.state !== 'sent') return ''
  const next =
    !service.stopped && service.nextTry && service.tries > 0
      ? ` Next try ${at(service.nextTry)}.`
      : ''
  return `${service.says}${next}`
}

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

/** What can be done with a job as it stands; one waiting for a service still takes a file. */
export const jobActions = (job) => ({
  download: job.state !== 'cancelled' && !job.service,
  tryNow: job.state === 'sent' && Boolean(job.service),
  upload: job.state === 'sent',
  cancel: job.state === 'sent',
})

/** The previews offered of a job's page: as it was sent, and what came back, in its workspace. */
export const jobPreviews = (job, item) =>
  item.mayPreview
    ? [
        { label: 'Preview', document: item.key, culture: job.source },
        ...(job.state === 'review' && job.workspace
          ? [
              {
                label: 'Preview translation',
                document: item.key,
                culture: job.language,
                workspace: job.workspace.key,
              },
            ]
          : []),
      ]
    : []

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

/** @typedef {{ kind: string, key: string, name: string }} Share */

/**
 * The order to send, or undefined while there is nothing chosen to send or nowhere to send it.
 *
 * @param {{ pages: string[], dictionary: string[], allDictionary: boolean, descendants: boolean,
 *   to: string[], all: boolean, via?: string, share?: Share[] }} chosen
 */
export const orderFrom = ({
  pages,
  dictionary,
  allDictionary,
  descendants,
  to,
  all,
  via = 'file',
  share,
}) =>
  to.length === 0 || (pages.length === 0 && dictionary.length === 0 && !allDictionary)
    ? undefined
    : {
        pages,
        dictionary,
        allDictionary,
        descendants: descendants && pages.length > 0,
        to,
        all,
        ...(via === 'service' ? { via } : {}),
        ...(share
          ? {
              share: share.map((s) => (s.kind === 'group' ? { group: s.key } : { user: s.key })),
            }
          : {}),
      }

/**
 * Whom a new job starts shared with: whoever each language chosen was last shared with, once each.
 *
 * @param {Record<string, Share[]>} [sharing]
 * @param {string[]} [to]
 */
export const startingShares = (sharing = {}, to = []) => {
  const out = new Map()
  for (const iso of to)
    for (const share of sharing[iso] ?? []) out.set(`${share.kind}:${share.key}`, share)
  return [...out.values()]
}

/** Adds to whom a job is shared with, each once, people and groups by their own keys. */
export const withShares = (shares, added) => {
  const out = new Map(shares.map((s) => [`${s.kind}:${s.key}`, s]))
  for (const share of added) out.set(`${share.kind}:${share.key}`, share)
  return [...out.values()]
}

/** Whom a job is shared with, in words; empty when nobody. */
export const sharedWithWords = (shares = []) => {
  const names = shares.map((share) => share.name)
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** The Translations screen in a section, below the back office's root. */
export const translationsPath = (section = 'content') => `section/${section}/dashboard/translations`

/**
 * Where New translation job opens: started from pages, or a dictionary item, they are in its
 * address, so it opens the same again; from the list, nothing is.
 */
/** @param {{ pages?: string[], dictionary?: string[] }} [start] */
export const newJobPath = ({ pages = [], dictionary = [] } = {}, section = 'content') => {
  const base = `${translationsPath(section)}/new`
  if (pages.length > 0) return `${base}/pages/${pages.map(encodeURIComponent).join(',')}`
  if (dictionary.length > 0)
    return `${base}/dictionary/${dictionary.map(encodeURIComponent).join(',')}`
  return base
}

/** What an address of New translation job starts with. */
export const newJobStart = (kind, keys) => {
  const list = (keys ?? '').split(',').filter(Boolean).map(decodeURIComponent)
  return {
    pages: kind === 'pages' ? list : [],
    dictionary: kind === 'dictionary' ? list : [],
  }
}

/** A page's name in a language, else its first; the tree's items have one for each. */
export const pageName = (item, culture) =>
  (
    item.variants?.find((v) => v.culture && v.culture.toLowerCase() === culture?.toLowerCase()) ??
    item.variants?.find((v) => v.name)
  )?.name ??
  item.name ??
  ''

/** The pages ticked, with one ticked or not. */
export const tick = (chosen, key, on) =>
  on ? (chosen.includes(key) ? chosen : [...chosen, key]) : chosen.filter((k) => k !== key)

/** The languages a job can go into: with the service, only those it offers. */
export const languagesFor = (languages, service, via) =>
  via === 'service' && service
    ? languages.filter((language) => service.to.includes(language.isoCode))
    : languages

/** What was left out of what was sent, each once. */
export const skippedLines = (skipped) => [
  ...new Set(skipped.map(({ name, language, says }) => `${name} (${language}): ${says}`)),
]
