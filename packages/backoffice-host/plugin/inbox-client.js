/** The Inbox's reads (story 632): its list on each side, and one item in full. */
import { commentsApi } from './comments-state.js'
import {
  entriesOverview,
  entriesToReview,
  formEntries,
  heldEntries,
} from './form-entries-client.js'
import { listQuery } from './inbox-model.js'
import { readJob } from './translation-client.js'
import { requestInFull } from './workflow-client.js'

const inbox = () =>
  `${(document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')}/crombolo/api/inbox`

/** A form entry as a row of the list. */
const entryItem = (entry, reviewed) => ({
  kind: 'entry',
  key: entry.id,
  form: { key: entry.formKey, name: entry.formName },
  state: entry.state,
  reviewed,
  culture: entry.culture,
  spam: entry.spam,
  says: entry.says ?? '',
  at: entry.createDate,
})

/**
 * The live site's entries. One on an older release cannot list every form's at once, so it
 * shows those to review, or the form chosen, as it did.
 */
async function liveList(chosen) {
  const { kind: _kind, ...query } = listQuery({ ...chosen, kind: 'entry' })
  const overview = await entriesOverview('live')
  const reviewed = new Map(overview.forms.map((form) => [form.key, form.reviewed]))
  const answer = (page, count) => ({
    total: page.total,
    counts: { entry: count ?? page.total },
    languages: page.languages ?? [],
    items: page.items.map((entry) => entryItem(entry, reviewed.get(entry.formKey))),
    overview,
  })
  try {
    const page = await heldEntries(query, 'live')
    return answer(page, page.count)
  } catch (error) {
    if (error.problem?.kind !== 'missing') throw error
  }
  const { show, form, ...rest } = query
  if (show === 'you' && !form) return answer(await entriesToReview(rest, 'live'), overview.toReview)
  const key = form ?? overview.forms[0]?.key
  if (!key) return { ...answer({ total: 0, items: [] }), form: key }
  return { ...answer(await formEntries(key, rest, 'live')), form: key }
}

/** A page of the list, with what each pill counts; rejects in words to show. */
export async function readItems(chosen, side) {
  if (side === 'live') return liveList(chosen)
  const response = await fetch(`${inbox()}?${new URLSearchParams(listQuery(chosen))}`, {
    credentials: 'include',
    headers: { accept: 'application/json' },
  }).catch(() => undefined)
  if (!response?.ok) throw new Error('The Inbox could not be read.')
  return response.json()
}

/** An approval, with what it changes, a comment, with its thread, or a translation job. */
export async function readItem(kind, key) {
  if (kind === 'translation') return readJob(key)
  if (kind === 'comment') return commentsApi('GET', `/threads/${encodeURIComponent(key)}`)
  const answer = await requestInFull(key)
  if (!answer.ok) throw new Error(answer.message ?? 'This request could not be read.')
  return answer
}

/** Story 682: a workspace handed to the reader, marked read. */
export async function markHandoverRead(key) {
  const response = await fetch(`${inbox()}/handovers/${encodeURIComponent(key)}/read`, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => undefined)
  if (!response?.ok) throw new Error('That did not work.')
}

/** Story 672: a publish without approval told to the reader, marked read. */
export async function markNotApprovedRead(key) {
  const response = await fetch(`${inbox()}/not-approved/${encodeURIComponent(key)}/read`, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => undefined)
  if (!response?.ok) throw new Error('That did not work.')
}
