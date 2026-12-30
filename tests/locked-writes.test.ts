/**
 * Story 543: every write a site has is classified, `content` or `allowed`, and a locked site
 * refuses the content ones. The route tables the remote and the back office dispatch through,
 * the Management API's write operations, and an extension installed only at the version the
 * site content is edited at has.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REMOTE_API_PATH } from '@crombolo/server'
import {
  extensionLockFor,
  fileRefused,
  installAnswer,
  noAccount,
  notAnswering,
  notShared,
  otherVersion,
  stillThere,
  uninstallAnswer,
} from '../packages/server/src/extension-lock.ts'
import {
  GROUP_DEFINITIONS,
  lockedWrite,
  MANAGEMENT_WRITES,
  managementWriteLock,
} from '../packages/server/src/locked-writes.ts'
import {
  type MembersClient,
  MembersSourceDown,
  MembersSourceError,
} from '../packages/server/src/members-remote.ts'
import {
  any,
  listRoutes,
  lockGate,
  matchPath,
  mount,
  read,
  routeTable,
  write,
} from '../packages/server/src/route-table.ts'
import { onlyStaged } from '../packages/server/src/workspaces.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'

const EDITOR_GROUP = '44dc260e-b4d4-4dd9-9081-eec5598f1641'
const request = (method: string) => new Request('https://site.test/x', { method })
const said = (text: string) => () => new Response(text)
const refusal = () => new Response('locked', { status: 409 })

describe('a route table', () => {
  test('matches literal segments, named ones decoded, and the rest', () => {
    expect(matchPath('forms/:key/csv', 'forms/a%20b/csv')).toEqual({ key: 'a b' })
    expect(matchPath('forms/:key', 'forms/a/csv')).toBeUndefined()
    expect(matchPath('installed/*name', 'installed/@scope/pkg')).toEqual({ name: '@scope/pkg' })
    expect(matchPath('installed/*name', 'installed')).toEqual({ name: '' })
    expect(matchPath('', '')).toEqual({})
    expect(matchPath('forms/:key', 'forms/%E0%A4%A')).toBeUndefined()
  })

  test('answers in order, a route answering nothing passing to the next; HEAD reads', async () => {
    const table = routeTable<undefined>([
      read('a', () => undefined),
      read('a', said('second')),
      write('POST', 'a', 'allowed', said('posted')),
    ])
    expect(await (await table.handle(request('GET'), 'a', undefined))?.text()).toBe('second')
    expect(await (await table.handle(request('HEAD'), 'a', undefined))?.text()).toBe('second')
    expect(await (await table.handle(request('POST'), 'a', undefined))?.text()).toBe('posted')
    expect(await table.handle(request('PUT'), 'a', undefined)).toBeUndefined()
    expect(await table.handle(request('GET'), 'b', undefined)).toBeUndefined()
  })

  test('the gate refuses a content write while locked, and never a read or an allowed write', async () => {
    let locked = true
    const gate = lockGate(() => locked, refusal)
    const inner = routeTable<undefined>([write('DELETE', ':id', 'content', said('deleted'))])
    const table = routeTable<undefined>([
      read('page', said('read')),
      write('PUT', 'page', 'content', said('saved')),
      write('POST', 'member', 'allowed', said('joined')),
      any('anything', 'content', said('any')),
      mount('pages', inner),
    ])
    const status = async (method: string, path: string) =>
      (await table.handle(request(method), path, undefined, gate))?.status
    expect(await status('GET', 'page')).toBe(200)
    expect(await status('PUT', 'page')).toBe(409)
    expect(await status('POST', 'member')).toBe(200)
    expect(await status('GET', 'anything')).toBe(200)
    expect(await status('POST', 'anything')).toBe(409)
    expect(await status('DELETE', 'pages/1')).toBe(409)
    locked = false
    expect(await status('PUT', 'page')).toBe(200)
    expect(await status('DELETE', 'pages/1')).toBe(200)
  })

  test('lists every route with its full path and class, mounts followed', () => {
    const inner = routeTable<undefined>([write('DELETE', ':id', 'content', said(''))])
    const table = routeTable<undefined>([read('a', said('')), mount('pages', inner)])
    expect(listRoutes(table, 'api')).toEqual([
      { method: 'GET', path: 'api/a', lock: undefined },
      { method: 'DELETE', path: 'api/pages/:id', lock: 'content' },
    ])
  })
})

describe('a workspace a locked site throws away (story 557)', () => {
  const change = [{ key: 'c', name: null }] as never
  test('only one opened by staging, still only looked at and never merged', () => {
    expect(onlyStaged({ state: 'open', stagedChanges: change, stagedReadOnly: true })).toBe(true)
    expect(onlyStaged({ state: 'open', stagedChanges: change, stagedReadOnly: false })).toBe(false)
    expect(onlyStaged({ state: 'merged', stagedChanges: change, stagedReadOnly: true })).toBe(false)
    expect(onlyStaged({ state: 'open', stagedChanges: null, stagedReadOnly: false })).toBe(false)
  })
})

describe('the Management API on a locked site', () => {
  const contract = JSON.parse(
    readFileSync(join(import.meta.dir, '../packages/contracts/OpenApi.json'), 'utf8'),
  ) as { paths: Record<string, Record<string, { operationId: string }>> }
  const writes = Object.values(contract.paths).flatMap((methods) =>
    Object.entries(methods)
      .filter(([method]) => ['post', 'put', 'patch', 'delete'].includes(method))
      .map(([, operation]) => operation.operationId),
  )

  test('every write operation in the contract is classified once, and nothing else is', () => {
    expect(Object.keys(MANAGEMENT_WRITES).sort()).toEqual([...writes].sort())
  })

  test('content is refused and what the site keeps itself is let through', () => {
    for (const id of [
      'PutDocumentById',
      'PostMedia',
      'PutDocumentTypeById',
      'PostPartialView',
      'PostDictionary',
      'PostUserGroup',
      'PutRecycleBinDocumentByIdRestore',
    ])
      expect(managementWriteLock(id), id).toBe('content')
    for (const id of [
      'PostMember',
      'PutMemberGroupById',
      'PostUser',
      'PostUserGroupByIdUsers',
      'DeleteRecycleBinDocument',
      'PostDocumentValidate',
      'PutSearchRebuild',
    ])
      expect(managementWriteLock(id), id).toBe('allowed')
    expect(managementWriteLock('SomethingNew')).toBe('content')
  })
  test('a group defined outside the site is its clients’ to write, and refused to anyone else as theirs (story 552)', () => {
    const directory = { viaClient: 'crombolo-back-office-directory' }
    const other = { viaClient: 'crombolo-back-office-importer' }
    const managedBy = [directory.viaClient]
    for (const id of GROUP_DEFINITIONS) {
      expect(managementWriteLock(id), id).toBe('content')
      expect(lockedWrite(id, directory, managedBy), id).toBe('allowed')
      expect(lockedWrite(id, other, managedBy), id).toBe('managed-outside')
      expect(lockedWrite(id, {}, managedBy), id).toBe('managed-outside')
      expect(lockedWrite(id, undefined, managedBy), id).toBe('managed-outside')
      expect(lockedWrite(id, directory, []), id).toBe('content')
    }
    expect([...GROUP_DEFINITIONS].sort()).toEqual([
      'DeleteUserGroup',
      'DeleteUserGroupById',
      'PostUserGroup',
      'PutUserGroupById',
    ])
    expect(lockedWrite('PutDocumentById', directory, managedBy)).toBe('content')
    expect(lockedWrite('PostUserGroupByIdUsers', other, managedBy)).toBe('allowed')
  })
})

describe('an extension on a locked site', () => {
  const SOURCE = 'https://edit.example.test'
  const listed = [{ packageName: '@acme/gallery', id: 'acme-gallery', version: '2.1.0' }]

  test('installs only at the version the content site has, which it takes when none is named', () => {
    expect(installAnswer(SOURCE, listed, '@acme/gallery', undefined)).toEqual({
      ok: true,
      version: '2.1.0',
    })
    expect(installAnswer(SOURCE, listed, '@acme/gallery', '2.1.0')).toEqual({
      ok: true,
      version: '2.1.0',
    })
    expect(installAnswer(SOURCE, listed, '@acme/gallery', '2.2.0')).toEqual({
      ok: false,
      message: otherVersion(SOURCE, '@acme/gallery', '2.1.0'),
    })
    expect(installAnswer(SOURCE, listed, '@acme/maps', undefined).ok).toBe(false)
  })

  test('is removed only once the content site no longer has it', () => {
    expect(uninstallAnswer(SOURCE, listed, '@acme/gallery')).toEqual({
      ok: false,
      message: stillThere(SOURCE, '@acme/gallery'),
    })
    expect(uninstallAnswer(SOURCE, listed, 'acme-gallery').ok).toBe(false)
    expect(uninstallAnswer(SOURCE, listed, '@acme/maps')).toEqual({ ok: true })
  })

  const LOCKED = {
    contentEditing: 'locked' as const,
    contentEditedAt: `${SOURCE}/crombolo`,
  }
  const client = (answer: () => Promise<Response>): MembersClient & { asked: string[] } => {
    const asked: string[] = []
    return {
      asked,
      source: SOURCE,
      reachability: () => ({}),
      outcome: () => ({ state: 'unknown' }),
      status: async () => ({ state: 'unknown' }),
      heardToReview: () => {},
      offers: async () => true,
      speaking() {
        return this
      },
      async remote(capability, method, path) {
        asked.push(`${capability} ${method} ${path}`)
        return answer()
      },
    }
  }

  test('reads the content site’s installed list over its remote protocol', async () => {
    const remote = client(async () => Response.json({ items: listed }))
    const lock = extensionLockFor(LOCKED, { client: remote })
    expect(await lock?.install({ name: '@acme/gallery' })).toEqual({ ok: true, version: '2.1.0' })
    expect(await lock?.uninstall('@acme/maps')).toEqual({ ok: true })
    expect(remote.asked).toEqual(['bundle-manage GET installed', 'bundle-manage GET installed'])
  })

  test('says when the content site isn’t answering, doesn’t share its list, or no account is named', async () => {
    const down = client(async () => {
      throw new MembersSourceDown(SOURCE)
    })
    expect(await extensionLockFor(LOCKED, { client: down })?.install({ name: 'x' })).toEqual({
      ok: false,
      message: notAnswering(SOURCE),
    })
    const old = client(async () => {
      throw new MembersSourceError('refused', 'runs an earlier release of crombolo', 502)
    })
    expect(await extensionLockFor(LOCKED, { client: old })?.install({ name: 'x' })).toEqual({
      ok: false,
      message: notShared(SOURCE),
    })
    const refused = client(async () => new Response(null, { status: 403 }))
    expect(await extensionLockFor(LOCKED, { client: refused })?.uninstall('x')).toEqual({
      ok: false,
      message: notShared(SOURCE),
    })
    expect(await extensionLockFor(LOCKED)?.install({ name: 'x' })).toEqual({
      ok: false,
      message: noAccount(SOURCE),
    })
    expect(
      await extensionLockFor(LOCKED, { client: refused })?.install({ name: 'x.tgz', file: true }),
    ).toEqual({ ok: false, message: fileRefused(SOURCE) })
  })

  test('there is no check where content isn’t locked', () => {
    expect(extensionLockFor({ contentEditing: 'editable' })).toBeUndefined()
  })
})

describe(`every route a locked site serves (${dialectUnderTest})`, () => {
  const open: Harness[] = []
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
  })
  const LOCKED = { contentEditing: 'locked', contentEditedAt: 'https://edit.example.test/crombolo' }
  const server = async (extra: Record<string, unknown> = {}) => {
    const h = await signedInServer({
      eachPublished: true,
      config: {
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          access: 'all',
        },
        ...extra,
      } as never,
    })
    open.push(h)
    return h
  }
  const send = (h: Harness, method: string, path: string, body?: unknown) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const refusedSaying = async (response: Response, name: string) => {
    expect(response.status, name).toBe(409)
    expect(((await response.json()) as { editedAt?: string }).editedAt, name).toBe(
      LOCKED.contentEditedAt,
    )
  }

  test('each route that may write in the back office’s API and the remote names its class', async () => {
    const h = await server()
    const routes = [
      ...listRoutes(h.server.pluginApiRoutes, 'api'),
      ...listRoutes(h.server.remoteRoutes, 'remote'),
    ]
    expect(routes.length).toBeGreaterThan(100)
    const unclassified = routes.filter((route) => route.method !== 'GET' && !route.lock)
    expect(unclassified).toEqual([])
  })

  test('languages, the dictionary and a schema edit are refused, naming where content is edited', async () => {
    const h = await server(LOCKED)
    await refusedSaying(
      await send(h, 'POST', `${V1}/language`, {
        name: 'Danish',
        isoCode: 'da-DK',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
      'language',
    )
    await refusedSaying(
      await send(h, 'POST', `${V1}/dictionary`, {
        name: 'Greeting',
        parent: null,
        translations: [],
      }),
      'dictionary',
    )
    await refusedSaying(
      await send(h, 'PUT', `${BACKOFFICE}/crombolo/api/url-options`, { hideTopLevel: true }),
      'page addresses',
    )
    await refusedSaying(
      await h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/schema/edits`, {
          method: 'POST',
          headers: { cookie: h.cookie(), 'content-type': 'application/json' },
          body: JSON.stringify({ edits: {} }),
        }),
      ),
      'schema edit',
    )
  })

  test('without groups defined outside the site, a user group is content (story 552)', async () => {
    const h = await server(LOCKED)
    await refusedSaying(
      await send(h, 'POST', `${V1}/user-group`, {
        name: 'Desk',
        alias: 'desk',
        sections: ['Umb.Section.Content'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: true,
        documentStartNode: null,
        mediaRootAccess: false,
        mediaStartNode: null,
        elementRootAccess: false,
        elementStartNode: null,
        fallbackPermissions: [],
        permissions: [],
      }),
      'user group',
    )
    await refusedSaying(await send(h, 'PUT', `${V1}/user-group/${EDITOR_GROUP}`, {}), 'change')
    await refusedSaying(await send(h, 'DELETE', `${V1}/user-group/${EDITOR_GROUP}`), 'delete')
  })

  test('emptying the recycle bin and a user are written as before; unlocked, a language is', async () => {
    const h = await server(LOCKED)
    expect((await send(h, 'DELETE', `${V1}/recycle-bin/document`)).status).toBe(200)
    const user = await send(h, 'POST', `${V1}/user`, {
      email: 'editor@example.test',
      userName: 'editor@example.test',
      name: 'Editor',
      userGroupIds: [{ id: EDITOR_GROUP }],
    })
    expect(user.status, await user.clone().text()).toBe(201)

    const free = await server()
    const language = await send(free, 'POST', `${V1}/language`, {
      name: 'Danish',
      isoCode: 'da-DK',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    expect(language.status, await language.clone().text()).toBe(201)
  })
})
