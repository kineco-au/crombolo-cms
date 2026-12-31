/** The back office's calls to a site's releases (story 790). */
import { callerOf } from './api.js'
import { aheadWith } from './scheduled-prompt-model.js'

const call = callerOf('releases')
const post = (path, body = {}) => call(path, { method: 'POST', body })

export const releasesApi = {
  /** `{ items, published, mayMake }`: those not published yet, the last that were, and whether the person may make one. */
  list: () => call(''),
  /** Story 791: what is scheduled and the releases that are not, in the order they are shown. */
  comingUp: () => call('/coming-up').then((body) => body.items),
  /** `{ total }` that can't be, or were not, published, of those the person may act on. */
  stuck: () => call('/stuck'),
  /** `{ total, items }` of what was published, newest first. */
  published: (skip, take) => call(`/published?skip=${skip}&take=${take}`),
  view: (key) => call(`/${key}`),
  /** The workspaces the person may put in one, those in one already among them. */
  workspaces: () => call('/workspaces').then((body) => body.items ?? []),
  /** What putting these together would meet, writing nothing: `{ conflicts, times }`. */
  check: (workspaces, into) =>
    post(into ? `/${into}/workspaces` : '/check', { workspaces, check: true }),
  create: (asked) => post('', asked),
  rename: (key, name) => call(`/${key}`, { method: 'PATCH', body: { name } }),
  delete: (key) => call(`/${key}`, { method: 'DELETE' }),
  add: (key, asked) => post(`/${key}/workspaces`, asked),
  takeOut: (key, workspace) => call(`/${key}/workspaces/${workspace}`, { method: 'DELETE' }),
  settle: (key, settle) => post(`/${key}/settle`, { settle }),
  /** Published now, or given the time `at`, an ISO one. */
  publish: (key, { at, accept = [], answers, ahead } = {}, headers = {}) =>
    call(`/${key}/publish`, {
      method: 'POST',
      headers,
      ...aheadWith({ at, accept, answers }, ahead),
    }),
  /** Publishing it tried out: `{ warnings }`, or `{ toAccept }` for what its workspaces do to each other. */
  tryOut: (key) => post(`/${key}/publish`, { rehearse: true }).catch((error) => error.body ?? {}),
  unschedule: (key) => post(`/${key}/unschedule`),
}
