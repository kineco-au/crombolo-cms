/** How the Inbox and its form entries are narrowed (story 632), read from an address. Pure. */
import type { FormEntryState } from '@crombolo/data'
import { parseEntryState } from './entries-csv.ts'

/** What waits on the reader, everything they may read, or what is decided or read. */
export const INBOX_SHOWS = ['you', 'everything', 'done'] as const
export type InboxShow = (typeof INBOX_SHOWS)[number]

export interface EntryFilters {
  show: InboxShow
  form?: string
  state?: FormEntryState
  language?: string
  /** A Library form's key, or `none`: what a back office before 0.109.0 asks by. */
  library?: string
  /** The key of the page they were sent from, or `none` (story 749). */
  sentFrom?: string
  search?: string
  includeSpam?: boolean
}

/** What narrows form entries alone. */
export const ENTRY_FILTERS = [
  'form',
  'state',
  'language',
  'library',
  'sentFrom',
  'search',
  'includeSpam',
] as const satisfies readonly (keyof EntryFilters)[]

/** How a list of entries is narrowed, from a query; undefined when it names no such state or choice. */
export function entryFiltersOf(query: URLSearchParams): EntryFilters | undefined {
  const text = (name: string) => query.get(name)?.trim() || undefined
  const show = (text('show') ?? 'you') as InboxShow
  const state = text('state')
  if (!INBOX_SHOWS.includes(show) || (state && !parseEntryState(state))) return undefined
  return {
    show,
    ...(text('form') ? { form: text('form') } : {}),
    ...(state ? { state: parseEntryState(state) } : {}),
    ...(text('language') ? { language: text('language') } : {}),
    ...(text('library') ? { library: text('library') } : {}),
    ...(text('sentFrom') ? { sentFrom: text('sentFrom') } : {}),
    ...(text('search') ? { search: text('search') } : {}),
    ...(query.get('includeSpam') === 'true' ? { includeSpam: true } : {}),
  }
}
