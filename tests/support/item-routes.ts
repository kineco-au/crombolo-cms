/** The routes beside the contract that take an item's id or a version's, and how each is asked. */
import { randomUUID } from 'node:crypto'

export type Kind = 'page' | 'media' | 'element' | 'blueprint'
/** The item someone may not open, or the last of its versions. */
type Taken = 'item' | 'version'
export interface Way {
  /** The route as `listRoutes` names it, or without a table, its path. */
  route: string
  kinds: Kind[]
  taken?: Taken
  /** Asked of an item in the recycle bin. */
  binned?: true
  method?: string
  path: (id: string) => string
  body?: (id: string) => unknown
}

export const API = 'api'
const REMOTE = 'remote/environments/production'
/** Each publishing action, asked of one page and of a list; `:key` is the workspace it is asked in. */
const PUBLISHING: ReadonlyArray<readonly [string, (page: string) => Record<string, unknown>]> = [
  ['publish', (page) => ({ page })],
  ['publish', (page) => ({ page, below: true })],
  ['publish', (page) => ({ pages: [page] })],
  ['unpublish', (page) => ({ page })],
  ['save-draft', (page) => ({ page, values: { values: [], variants: [] } })],
  ['save-draft', (page) => ({ page, values: { values: [], variants: [] }, into: { key: ':key' } })],
  ['bring-back', (page) => ({ page })],
  ...['publish', 'save-draft'].map(
    (action) =>
      [
        action,
        (page: string) => ({
          values: {
            documentType: { id: '7b0f6c1e-55c1-4f0e-9d62-0e6d5a1c9a10' },
            parent: { id: page },
            values: [],
            variants: [{ culture: null, segment: null, name: 'Beneath' }],
          },
        }),
      ] as const,
  ),
]
/** The history routes, which the back office and the command line both have. */
const history = (at: string): Way[] => [
  ...['history', 'compare', 'changes'].map(
    (what): Way => ({
      route: `${at}/content/:key/${what}`,
      kinds: what === 'changes' ? ['page'] : ['page', 'element'],
      path: (id) => `${at}/content/${id}/${what}?from=none`,
    }),
  ),
  {
    route: `${at}/content/:key/changes/:id`,
    kinds: ['page'],
    path: (id) => `${at}/content/${id}/changes/version-1`,
  },
  {
    route: `${at}/content/:key/changes/:id/comments`,
    kinds: ['page'],
    path: (id) => `${at}/content/${id}/changes/workspace-${randomUUID()}/comments`,
  },
  {
    route: `${at}/content/versions/:id`,
    kinds: ['page', 'element'],
    taken: 'version',
    path: (id) => `${at}/content/versions/${id}?diff=true`,
  },
  {
    route: `${at}/content/versions/:id/rolls-back`,
    kinds: ['page', 'element'],
    taken: 'version',
    path: (id) => `${at}/content/versions/${id}/rolls-back`,
  },
  {
    route: `${at}/content/versions/:id/plan`,
    kinds: ['page', 'element'],
    taken: 'version',
    method: 'POST',
    path: (id) => `${at}/content/versions/${id}/plan`,
    body: () => ({}),
  },
  {
    route: `${at}/content/versions/:id/:action`,
    kinds: ['page', 'element'],
    taken: 'version',
    method: 'POST',
    path: (id) => `${at}/content/versions/${id}/rollback`,
    body: () => ({}),
  },
]
const mediaHistory = (at: string, key: string): Way[] => [
  ...['history', 'compare'].map(
    (what): Way => ({
      route: `${at}/${key}/${what}`,
      kinds: ['media'],
      path: (id) => `${at}/${id}/${what}?from=none`,
    }),
  ),
  ...['', '/plan', '/rollback'].map(
    (what): Way => ({
      route: `${at}/${key}/versions/:id${what}`,
      kinds: ['media'],
      method: what ? 'POST' : 'GET',
      path: (id) => `${at}/${id}/versions/1${what}`,
      ...(what ? { body: () => ({}) } : {}),
    }),
  ),
]

export const WAYS: Way[] = [
  ...history(`${API}/history`),
  ...history(REMOTE),
  {
    route: `${REMOTE}/content/versions/:id/:action`,
    kinds: ['page', 'element'],
    taken: 'version',
    method: 'PUT',
    path: (id) => `${REMOTE}/content/versions/${id}/keep`,
    body: () => ({ keep: true }),
  },
  ...mediaHistory(`${API}/media-history`, ':key'),
  ...mediaHistory(`${REMOTE}/media-items`, ':ref'),
  {
    route: `${REMOTE}/recycle-bin/:key/restore`,
    kinds: ['page', 'media', 'element'],
    method: 'POST',
    path: (id) => `${REMOTE}/recycle-bin/${id}/restore`,
    body: () => ({}),
  },
  ...['', '/restore', '/restore?to=top'].map(
    (what): Way => ({
      route: `${API}/recycle-bin/items/:key${what.replace(/[?].*/, '')}`,
      kinds: ['page', 'media', 'element'],
      binned: true,
      path: (id) => `${API}/recycle-bin/items/${id}${what}`,
    }),
  ),
  // Where one of their own in the bin, `:binned`, would be restored to.
  {
    route: `${API}/recycle-bin/items/:key/restore`,
    kinds: ['page', 'media', 'element'],
    path: (id) => `${API}/recycle-bin/items/:binned/restore?to=${id}`,
  },
  // It takes no id: it lists what they may open, and `Theirs` isn't in it.
  ...(
    [
      ['page', 'content'],
      ['media', 'media'],
      ['element', 'library'],
    ] as const
  ).map(
    ([kind, bin]): Way => ({
      route: `${API}/recycle-bin/:kind`,
      kinds: [kind],
      binned: true,
      path: () => `${API}/recycle-bin/${bin}`,
    }),
  ),
  ...['', '/body'].map(
    (part): Way => ({
      route: `${API}/file-item/*rest`,
      kinds: ['page'],
      path: (id) => `${API}/file-item/${id}${part}`,
    }),
  ),
  {
    route: `${API}/page-sharing/*rest`,
    kinds: ['page'],
    path: (id) => `${API}/page-sharing/${id}`,
  },
  ...['GET', 'DELETE'].map(
    (method): Way => ({
      route: `${API}/media-access/:key`,
      kinds: ['media'],
      method,
      path: (id) => `${API}/media-access/${id}`,
    }),
  ),
  ...['GET', 'PUT'].map(
    (method): Way => ({
      route: `${API}/environment-values/:key`,
      kinds: ['page'],
      method,
      path: (id) => `${API}/environment-values/${id}`,
      ...(method === 'PUT'
        ? { body: () => ({ alias: 'title', environment: 'production', value: 'Mine' }) }
        : {}),
    }),
  ),
  {
    route: `${API}/seo/preview`,
    kinds: ['page'],
    path: (id) => `${API}/seo/preview?document=${id}`,
  },
  {
    route: `${API}/analytics/*rest`,
    kinds: ['page'],
    path: (id) => `${API}/analytics/page?page=${id}`,
  },
  {
    route: `${REMOTE}/analytics/*rest`,
    kinds: ['page'],
    path: (id) => `${REMOTE}/analytics/page?page=${id}`,
  },
  {
    route: `${API}/approvals/*rest`,
    kinds: ['page'],
    path: (id) => `${API}/approvals/covering/${id}`,
  },
  {
    route: `${API}/preview-link`,
    kinds: ['page'],
    method: 'POST',
    path: () => `${API}/preview-link`,
    body: (document) => ({ document }),
  },
  {
    route: `${API}/content-query`,
    kinds: ['page'],
    method: 'POST',
    path: () => `${API}/content-query`,
    body: (under) => ({ under }),
  },
  ...[API, REMOTE].flatMap((at): Way[] => [
    ...['comments', 'comments/published', 'comments/people'].map(
      (what): Way => ({
        route: `${at}/${what}`,
        kinds: ['page'],
        path: (id) => `${at}/${what}?page=${id}`,
      }),
    ),
    {
      route: `${at}/comments`,
      kinds: ['page'],
      method: 'POST',
      path: () => `${at}/comments`,
      body: (page) => ({ page, text: 'Hello' }),
    },
    {
      route: `${at}/translation/page`,
      kinds: ['page'],
      path: (id) => `${at}/translation/page?page=${id}`,
    },
    {
      route: `${at}/translation/job`,
      kinds: ['page'],
      path: (id) => `${at}/translation/job?page=${id}&language=en-US`,
    },
    {
      route: `${at}/translation/page/mark`,
      kinds: ['page'],
      method: 'POST',
      path: () => `${at}/translation/page/mark`,
      body: (page) => ({ page, language: 'en-US' }),
    },
    {
      route: `${at}/translation/jobs`,
      kinds: ['page'],
      method: 'POST',
      path: () => `${at}/translation/jobs`,
      body: (page) => ({ pages: [page], to: ['en-US'] }),
    },
    ...PUBLISHING.flatMap(([action, given]) =>
      [{}, { workspace: ':key' }].flatMap((place) =>
        [{}, { dryRun: true }].map(
          (dry): Way => ({
            route: `${at}/publishing/:action`,
            kinds: action === 'bring-back' ? ['page', 'element'] : ['page'],
            method: 'POST',
            path: () => `${at}/publishing/${action}`,
            body: (page) => ({ ...given(page), ...place, ...dry }),
          }),
        ),
      ),
    ),
  ]),
  ...[
    'publish-to-main/*page',
    'save-choices',
    'touched/*page',
    ':key/changes/diff',
    ':key/live/*page',
    ':key/beneath/*member',
  ].map(
    (route): Way => ({
      route: `${API}/workspaces/${route}`,
      kinds: ['page', 'element', 'media'],
      path: (id) =>
        `${API}/workspaces/${
          /[*]/.test(route)
            ? route.replace(/[*]\w+/, id)
            : `${route}?page=${id}${route === 'save-choices' ? '&workspaces=true' : ''}`
        }`,
    }),
  ),
  ...[
    ['POST', 'changes/copy'],
    ['POST', 'changes/update'],
    ['DELETE', 'changes/*member'],
    ['POST', 'conflicts/*member'],
  ].map(
    ([method, what]): Way => ({
      route: `${API}/workspaces/:key/${what}`,
      kinds: ['page', 'element', 'media'],
      method: method as string,
      path: () => `${API}/workspaces/:key/${what?.replace('/*member', '')}`,
      body: (page) => ({ page, to: randomUUID(), answers: {} }),
    }),
  ),
  ...['GET', 'DELETE'].map(
    (method): Way => ({
      route: `${REMOTE}/content/:key/access`,
      kinds: ['page'],
      method,
      path: (id) => `${REMOTE}/content/${id}/access`,
    }),
  ),
  {
    route: `${REMOTE}/content-items/:ref`,
    kinds: ['page'],
    path: (id) => `${REMOTE}/content-items/${id}`,
  },
  {
    route: `${REMOTE}/published/content/:key`,
    kinds: ['page'],
    path: (id) => `${REMOTE}/published/content/${id}`,
  },
  ...['content', 'media'].flatMap((tree): Way[] => {
    const kinds: Kind[] = [tree === 'media' ? 'media' : 'page']
    const at = `${REMOTE}/published/${tree}`
    return [
      { route: at, kinds, path: (id) => `${at}?parent=${id}` },
      { route: `${at}/items`, kinds, path: (id) => `${at}/items?keys=${id}` },
    ]
  }),
  ...['', '/file'].map(
    (part): Way => ({
      route: `${REMOTE}/published/media/:key${part}`,
      kinds: ['media'],
      path: (id) => `${REMOTE}/published/media/${id}${part}`,
    }),
  ),
  ...['', '/file', '/access'].map(
    (part): Way => ({
      route: `${REMOTE}/media-items/:ref${part}`,
      kinds: ['media'],
      path: (id) => `${REMOTE}/media-items/${id}${part}`,
    }),
  ),
  {
    route: `${REMOTE}/media-files/:ref`,
    kinds: ['media'],
    path: (id) => `${REMOTE}/media-files/${id}`,
  },
]
