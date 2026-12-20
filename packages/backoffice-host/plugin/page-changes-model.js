/**
 * Story 675: what the Changes list on a page's Info tab says of each change: a workspace merged
 * into the page, or a save or publish made in Main. Pure.
 */
import { asText, compareGroups } from './history-model.js'

/** How many a page of the list holds. */
export const CHANGES_PAGE = 5

export const CHANGES_WORDS = {
  heading: 'Changes',
  saved: 'Saved in Main',
  published: 'Published in Main',
  seeChanges: 'See changes',
  resolved: 'Resolved',
  previous: 'Previous page',
  next: 'Next page',
  published_: 'Published',
  yes: 'Yes',
}

const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`

/** What a change is called: its workspace, or what was done in Main. */
export const changeTitle = (change) =>
  change.kind === 'merge'
    ? (change.name ?? '')
    : change.kind === 'published'
      ? CHANGES_WORDS.published
      : CHANGES_WORDS.saved

/** The line under it: "Merged <date> · sent by <name>", or "<date> · <name>". */
export const changeLine = (change, when) =>
  change.kind === 'merge'
    ? `Merged ${when(change.at)}${change.by ? ` · sent by ${change.by.name}` : ''}`
    : `${when(change.at)}${change.by ? ` · ${change.by.name}` : ''}`

/** "3 changes", and for a merge " · 2 comments". */
export const changeCounts = (change) =>
  `${plural(change.changes, 'change')}${change.kind === 'merge' ? ` · ${plural(change.comments, 'comment')}` : ''}`

/** Each field it changed, before and after, as text; its publish last. */
export const changeRows = (full, when) => [
  ...full.compared.rows
    .filter((row) => !row.same)
    .map((row) => ({
      id: `${row.property}|${row.culture ?? ''}`,
      what: row.culture ? `${row.name} (${row.culture})` : row.name,
      was: asText(row.from),
      now: asText(row.to),
    })),
  ...(full.live
    ? [
        {
          id: '@published',
          what: CHANGES_WORDS.published_,
          was: '',
          now: full.live.at ? `Goes live ${when(full.live.at)}` : CHANGES_WORDS.yes,
        },
      ]
    : []),
]

/** The full comparison's tables, a language each. */
export const changeGroups = (full, languages = []) => compareGroups(full.compared, languages)

/** The page numbers under the list, 1 to the last. */
export const pageNumbers = (total, size = CHANGES_PAGE) =>
  Array.from({ length: Math.max(1, Math.ceil(total / size)) }, (_, i) => i + 1)

/** "Changes (3)", "Comments (2)". */
export const tabLabel = (word, n) => `${word} (${n})`
