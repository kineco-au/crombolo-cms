/** The Inbox's reads (story 632): its list on each side, and one item in full. */
import { callerOf, saying } from './api.js'
import { commentsApi } from './comments-state.js'
import { entriesOverview, heldEntries } from './form-entries-client.js'
import { listQuery } from './inbox-model.js'
import { readJob } from './translation-client.js'

const read = callerOf('inbox', { strict: true })
const mark = callerOf('inbox', { headers: { accept: undefined } })

/** A notice to the reader, marked read. */
const markRead = async (kind, key) => {
  await mark(`/${kind}/${encodeURIComponent(key)}/read`, { method: 'POST' }).catch(
    saying('That did not work.'),
  )
}

/** A form entry as a row of the list. */
const entryItem = (entry) => ({
  kind: 'entry',
  key: entry.id,
  form: { key: entry.formKey, name: entry.formName },
  state: entry.state,
  reviewed: entry.reviewed,
  culture: entry.culture,
  spam: entry.spam,
  failed: entry.failed,
  says: entry.says ?? '',
  values: entry.values,
  at: entry.createDate,
})

/** The live site's entries. */
async function liveList(chosen) {
  const { kind: _kind, ...query } = listQuery({ ...chosen, kind: 'entry' })
  const overview = await entriesOverview('live')
  const page = await heldEntries(query, 'live')
  return {
    total: page.total,
    counts: { entry: page.count },
    languages: page.languages ?? [],
    pages: page.pages ?? [],
    columns: page.columns,
    items: page.items.map(entryItem),
    overview,
  }
}

/** A page of the list, with what each pill counts; rejects in words to show. */
export async function readItems(chosen, side) {
  if (side === 'live') return liveList(chosen)
  return read(`?${new URLSearchParams(listQuery(chosen))}`).catch(
    saying('The Inbox could not be read.'),
  )
}

/** A comment, with its thread, or a translation job. */
export async function readItem(kind, key) {
  if (kind === 'translation') return readJob(key)
  if (kind === 'comment') return commentsApi('GET', `/threads/${encodeURIComponent(key)}`)
  throw new Error('This item could not be found.')
}

/** Story 682: a workspace handed to the reader, marked read. */
export const markHandoverRead = (key) => markRead('handovers', key)

/** Story 672: a publish without approval told to the reader, marked read. */
export const markNotApprovedRead = (key) => markRead('not-approved', key)

/** Story 788: a scheduled workspace that can't be, or was not, published, marked read. */
export const markGoLiveRead = (key) => markRead('go-live', key)

/** Story 1138: how what the reader asked for was answered, marked read. */
export const markRequestRead = (key) => markRead('request', key)

/** Story 787: a workspace told to the reader as approved and ready, marked read. */
export const markReadyRead = (key) => markRead('ready', key)
