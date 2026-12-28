/**
 * Story 989: a route that takes an item's id, or a version's, asks what opening the item in the back
 * office asks: its area, the start folder and Read. One that may not be opened is answered as one
 * that isn't there. Every route is here, walked or with why it isn't, so a new one fails until it is.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
} from '@crombolo/core'
import { DocumentRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { listRoutes } from '../packages/server/src/route-table.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { ask, type Items, itemsCalled, kindOf, taking, withAt } from './support/items-by-id.ts'

setDefaultTimeout(600_000)

type Kind = 'page' | 'media' | 'element' | 'blueprint'
/** The item someone may not open, or the last of its versions. */
type Taken = 'item' | 'version'
interface Way {
  /** The route as `listRoutes` names it, or without a table, its path. */
  route: string
  kinds: Kind[]
  taken?: Taken
  method?: string
  path: (id: string) => string
  body?: (id: string) => unknown
}

const API = 'api'
const REMOTE = 'remote/environments/production'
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

const WAYS: Way[] = [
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
    {
      route: `${at}/publishing/:action`,
      kinds: ['page'],
      method: 'POST',
      path: () => `${at}/publishing/publish`,
      body: (page) => ({ pages: [page] }),
    },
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

/** The routes that are not walked, by how they begin, and why. */
const NOT_WALKED: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /^api\/(git|site|data|live\/data|dictionary|types|routes|middleware|languages|synonyms|site-searches|webhooks)\//,
    'names code, a type, a file or a setting',
  ],
  [
    /^api\/(bundle|bundles|extensions|commerce|remote-trust|transfers|jobs)\//,
    'names an extension, a site or a job',
  ],
  [
    /^api\/(members|member-groups|users|service-accounts|cli-tokens)\//,
    'names a person or a group',
  ],
  [
    /^api\/(form-entries|live\/form-entries|site-forms|forms)\//,
    'names a form or an entry, which has rights of its own',
  ],
  [
    /^api\/(live\/\*|live\/received|audit|preview\/report)/,
    'asks the live site, which has its own walk, or names a record',
  ],
  [
    /^api\/(changes|releases|inbox|media-jobs)\//,
    'names a change, a release or a notice, which says what its reader may open (story 908)',
  ],
  [/^api\/history\/(recycle-bin)/, "walked as the remote protocol's, which answers it"],
  [
    /^api\/workspaces\/:key(\/|$)/,
    'names a workspace, whose members see the names of what is in it (story 893)',
  ],
  [/^api\/workspaces\/(:shared|pending|:key)/, 'names a workspace or a person'],
  [
    /^(api|remote\/environments\/production)\/comments\/(threads\/)?:id/,
    'names a comment, which asks for its page',
  ],
  [
    /^(api|remote\/environments\/production)\/translation\/jobs\/:id/,
    'names a job, which says who may open it (story 600)',
  ],
  [/^remote\/(trust|jobs)\//, 'names a site or a job'],
  [/^remote\/environments\/:environment/, 'every other address, which is not found'],
  [
    /^remote\/environments\/production\/(site-searches|synonyms|languages|webhooks|seo-settings|menus|inspect|tables|workflows|workflows-switch|media)\//,
    'names a setting, a menu by its alias, a table or a file',
  ],
  [/^remote\/environments\/production\/:file\//, 'names a kind of file to give or take'],
  [
    /^remote\/environments\/production\/(members-held|members|member-groups|users|sign-ins|user-groups|api-clients)\//,
    'names a person or a group',
  ],
  [
    /^remote\/environments\/production\/(form-entries|form-entries-held|received)\//,
    'names a form or an entry, which has rights of its own',
  ],
  [
    /^remote\/environments\/production\/(background-jobs|extension-jobs|installed|runs|recycle-bin\/jobs)\//,
    'names a job or an extension',
  ],
  [
    /^remote\/environments\/production\/(changes|releases|workspaces|approvals)\//,
    'names a change, a release or a workspace',
  ],
  [
    /^remote\/environments\/production\/media-items\/:ref\/\*rest/,
    'every other address below an item, which is not found',
  ],
  [
    /^remote\/environments\/production\/content-blueprints\/:key/,
    'names a blueprint, for who has Settings',
  ],
]

/** The contract's routes whose ids name something else, by where they are. */
const NOT_ITEMS =
  /\/(data-type|document-type|media-type|member-type|member|member-group|user|user-data|user-group|language|dictionary|template|webhook|relation|relation-type|static-file|temporary-file|package|redirect-management|dynamic-root|partial-view|script|stylesheet|tag|log-viewer)(\/|$)/

/** Those that name an item by design, and why. */
const NAMED_BY_DESIGN: ReadonlyArray<readonly [RegExp, string]> = [
  [/\/item\//, 'a picker names what was picked'],
  [/\/tree\//, "a tree names what is in the start folders, whatever a page's own permissions"],
  [/\/recycle-bin\/[a-z/-]+\/(children|siblings)$/, 'the bin is a tree, for who starts at the top'],
  [/\/(document|media)\/urls$/, 'a picker shows the address of what was picked'],
  [/\/user\/current\/permissions/, 'says what the person themselves may do'],
  [/\/are-referenced$/, 'answers for keys as given (story 894)'],
  [/\/publish-with-descendants\/result\//, 'names a task'],
]
const why = (list: ReadonlyArray<readonly [RegExp, string]>, path: string) =>
  list.find(([at]) => at.test(path))?.[1]

/** Those that ask less of somebody without Pages, until story 1003. */
const UNTIL_1003 = [
  'api/file-item/*rest',
  'api/page-sharing/*rest',
  'api/seo/preview',
  'api/analytics/*rest',
  'remote/environments/production/analytics/*rest',
  'api/preview-link',
]

describe(`an item's id asks what opening it asks (${dialectUnderTest})`, () => {
  let site: HostedContent
  let theirs: Items
  let ours: Items
  let space: string
  const versions = new Map<string, string>()
  /** People kept from what is `theirs`: each by name, with the kinds they are kept from. */
  const people: Array<{ name: string; kinds: Kind[]; who: Harness; token: string }> = []

  const person = async (
    name: string,
    kinds: Kind[],
    over: Parameters<HostedContent['person']>[1],
  ) => {
    const token = await site.person(name, over)
    people.push({
      name,
      kinds,
      token,
      who: await signInAsGroup(site.h, name, `${name}-2@example.com`),
    })
  }

  beforeAll(async () => {
    site = await hostedContent()
    const { h, db } = site
    theirs = await itemsCalled(site, 'Theirs')
    ours = await itemsCalled(site, 'Ours')
    for (const kind of ['page', 'element'] as const) {
      const at = `${V1}/${kind === 'page' ? 'document' : 'element'}/${theirs[kind]}`
      const held = (await (await h.call(at)).json()) as Record<string, unknown>
      for (const name of ['Theirs, again', 'Theirs']) {
        const saved = await h.put(at, {
          ...held,
          variants: [{ culture: null, segment: null, name }],
        })
        expect(saved.status, await saved.text()).toBe(200)
      }
    }
    const live = await h.put(`${V1}/element/${theirs.element}/publish`, {
      publishSchedules: [{ culture: null, schedule: null }],
    })
    expect(live.status, await live.text()).toBe(200)
    for (const kind of ['page', 'element', 'media'] as const) {
      const repo = new DocumentRepository(db, {
        kind: kind === 'page' ? 'document' : kind,
        nodeState: { version: '1.0.0', revision: '1' },
      })
      versions.set(kind, (await repo.versions(theirs[kind])).at(-1)?.id ?? '1')
    }

    const all = ['site', 'pages', 'media', 'library', 'code', 'translation', 'insights']
    const without = (...areas: string[]) => ({ sections: all.filter((a) => !areas.includes(a)) })
    await person('no-pages', ['page'], without('pages'))
    await person('no-media', ['media'], without('media'))
    await person('no-library', ['element', 'blueprint'], without('library', 'code'))
    await person('elsewhere', ['page', 'media', 'element', 'blueprint'], {
      sections: all,
      start: {
        document: ours.page,
        media: ours.media,
        element: ours.shelf,
        blueprint: ours.blueprints,
      },
    })
    const admins = await new UserGroupRepository(db).byAlias('admin')
    const kept = new Set<string>([...Object.values(E), ...Object.values(M)])
    await person('no-read', ['page', 'media', 'element'], {
      sections: all,
      permissions: (admins?.permissions ?? []).filter((p) => !kept.has(p)),
      granular: [{ key: theirs.page, permission: D.Permissions, context: 'Document' }],
    })
    const opened = await ask(h, 'POST', `${BACKOFFICE}/crombolo/api/workspaces`, {
      name: 'Shared',
      visibility: 'members',
    })
    expect(opened.status, opened.said).toBe(201)
    space = (JSON.parse(opened.said) as { key: string }).key
    for (const { name } of people) {
      const shared = await ask(
        h,
        'POST',
        `${BACKOFFICE}/crombolo/api/workspaces/${space}/members`,
        {
          email: `${name}-2@example.com`,
        },
      )
      expect(shared.status, shared.said).toBe(200)
    }
  })
  afterAll(() => site?.close())

  /** What an answer says, without the id asked with, or what is made afresh each time. */
  const plainly = (said: string, id: string) =>
    (id.length > 20 ? said.replaceAll(id, 'ID') : said)
      .replace(/"(id|requestId)":"[^"]*"/g, '"$1":""')
      .replace(/"traceId":"[^"]*"/g, '')
  /** What is told of something hidden: whatever differs from what is said of an id that is nowhere. */
  const tells = (
    hidden: { status: number; said: string },
    id: string,
    none: { status: number; said: string },
    nowhere: string,
  ) =>
    hidden.status !== none.status ||
    plainly(hidden.said, id) !== plainly(none.said, nowhere) ||
    hidden.said.includes('Theirs')
      ? `${hidden.status} ${hidden.said.slice(0, 120)} | ${none.status} ${none.said.slice(0, 80)}`
      : undefined

  const send = async (
    { who, token }: { who: Harness; token: string },
    way: Way,
    id: string,
  ): Promise<{ status: number; said: string }> => {
    const path = way.path(id).replace(':key', space)
    const method = way.method ?? 'GET'
    if (path.startsWith(API))
      return ask(who, method, `${BACKOFFICE}/crombolo/${path}`, way.body?.(id))
    const answer = await site.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/${path.slice('remote/'.length)}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(way.body ? { body: JSON.stringify(way.body(id)) } : {}),
      }),
    )
    return { status: answer.status, said: await answer.text() }
  }

  test('every route that takes one is walked here, or says why not', () => {
    const { pluginApiRoutes, pluginApiTables, remoteRoutes } = site.h.server
    const nested = Object.entries(pluginApiTables)
    const routes = [
      ...listRoutes(pluginApiRoutes, 'api').filter(
        ({ path }) => !nested.some(([prefix]) => path === `api/${prefix}/*rest`),
      ),
      ...nested.flatMap(([prefix, table]) =>
        listRoutes(table).map(({ path, ...route }) => ({
          ...route,
          path: path.startsWith(prefix) ? `api/${path}` : `api/${prefix}/${path}`,
        })),
      ),
      ...listRoutes(remoteRoutes, 'remote'),
    ]
      .map(({ path }) => path.replace(/\/$/, ''))
      .filter((path) => /[:*]\w/.test(path))
    expect(routes.length).toBeGreaterThan(150)
    const walked = new Set(WAYS.map(({ route }) => route))
    expect(
      [...new Set(routes)].filter((path) => !walked.has(path) && !why(NOT_WALKED, path)),
    ).toEqual([])
    // A reason nothing needs any more would hide the next route like it.
    expect(
      NOT_WALKED.filter(([at]) => !routes.some((path) => at.test(path) && !walked.has(path))).map(
        ([at]) => String(at),
      ),
    ).toEqual([])
  })

  test('beside the contract, one that may not be opened is as one that is not there', async () => {
    const told = new Set<string>()
    for (const way of WAYS)
      for (const kind of way.kinds) {
        const version = way.taken === 'version'
        const id = version ? (versions.get(kind) as string) : theirs[kind]
        const nowhere = version ? '987654321' : randomUUID()
        for (const person of people.filter((p) => p.kinds.includes(kind))) {
          if (person.name === 'no-pages' && UNTIL_1003.includes(way.route)) continue
          const none = await send(person, way, nowhere)
          const said = tells(await send(person, way, id), id, none, nowhere)
          if (said)
            told.add(`${person.name}: ${way.method ?? 'GET'} ${way.route} (${kind}): ${said}`)
        }
      }
    expect([...told]).toEqual([])
  })

  test('of the contract too', async () => {
    const told = new Set<string>()
    const asked = taking.filter(({ path }) => !NOT_ITEMS.test(path) && !why(NAMED_BY_DESIGN, path))
    const order = [...asked].sort((a, b) => Number(a.method !== 'GET') - Number(b.method !== 'GET'))
    expect(order.length).toBeGreaterThan(100)
    for (const { operationId, method, path, inPath, queries, body } of order) {
      const kind = kindOf(path)
      const of: Kind = kind === 'shelf' ? 'element' : kind === 'blueprints' ? 'blueprint' : kind
      const version = /-version\/\{id\}/.test(path)
      const address = (key: string) => path.replace(/\{\w+\}/g, encodeURIComponent(key))
      const bodyOf = (over?: readonly string[], key?: string) => {
        if (method === 'GET' || method === 'DELETE') return undefined
        let sent: unknown = {}
        for (const at of body) sent = withAt(sent, at, ours[kind])
        return over && key ? withAt(sent, over, key) : sent
      }
      const places: Array<{ at: string; with(key: string): [string, unknown] }> = []
      if (inPath || version) places.push({ at: 'path', with: (key) => [address(key), bodyOf()] })
      for (const name of queries)
        places.push({
          at: `?${name}`,
          with: (key) => [
            `${address(ours[kind])}?${name}=${encodeURIComponent(key)}&skip=0&take=10`,
            bodyOf(),
          ],
        })
      for (const at of body) {
        // The id a new item is to have, and its type's, name no item there is.
        if (at.join('.') === 'id' || /Type|template/.test(at[0] ?? '')) continue
        places.push({ at: at.join('.'), with: (key) => [address(ours[kind]), bodyOf(at, key)] })
      }
      for (const { name, who } of people.filter((p) => p.kinds.includes(of))) {
        // A page in the bin is for whoever starts at the top, whatever is set on it.
        if (name === 'no-read' && /recycle-bin/.test(path)) continue
        // A page is started from any blueprint by whoever makes pages.
        if (name === 'no-library' && operationId === 'GetDocumentBlueprintByIdScaffold') continue
        for (const place of places) {
          const byVersion = version && place.at === 'path'
          const id = byVersion ? (versions.get(of) ?? '1') : theirs[kind]
          const nowhere = byVersion ? '987654321' : randomUUID()
          const none = await ask(who, method, ...place.with(nowhere))
          const said = tells(await ask(who, method, ...place.with(id)), id, none, nowhere)
          if (said) told.add(`${name}: ${operationId} ${place.at}: ${said}`)
        }
      }
    }
    expect([...told]).toEqual([])
  })

  test('an item asked for as one of another kind is not there', async () => {
    const told: string[] = []
    const reads = taking.filter(
      ({ method, path, inPath }) =>
        method === 'GET' && inPath && !NOT_ITEMS.test(path) && !why(NAMED_BY_DESIGN, path),
    )
    for (const { operationId, path } of reads)
      for (const kind of ['page', 'media', 'element', 'blueprint'] as const) {
        if (kindOf(path) === kind) continue
        const at = (key: string) => path.replace('{id}', key)
        const nowhere = randomUUID()
        const none = await ask(site.h, 'GET', at(nowhere))
        const said = tells(await ask(site.h, 'GET', at(theirs[kind])), theirs[kind], none, nowhere)
        if (said) told.push(`${operationId} (${kind}): ${said}`)
      }
    expect(told).toEqual([])
  })
})
