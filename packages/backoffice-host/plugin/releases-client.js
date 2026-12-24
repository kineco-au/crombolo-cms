/** The back office's calls to a site's releases (story 790). */
import { callerOf } from './workspace-client.js'

const call = callerOf('releases')
const post = (path, body = {}) => call(path, { method: 'POST', body })

export const releasesApi = {
  /** `{ items, published }`: those not published yet, and the last that were. */
  list: () => call(''),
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
  publish: (key, accept = []) => post(`/${key}/publish`, { accept }),
  schedule: (key, at, accept = []) => post(`/${key}/publish`, { at, accept }),
  unschedule: (key) => post(`/${key}/unschedule`),
}
