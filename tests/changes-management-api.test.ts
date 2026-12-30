/**
 * Story 394: a change moved through the Management API. A recorded change or an open
 * workspace is exported as the remote gives it, and a change is checked, staged or
 * applied by `PUT changes`, for a sign-in token in `Authorization` alone, with the
 * remote's rights and limits and the remote switched off. Under
 * `applyChangesBy: 'exchange'` only a sign-in exchanged for applying one may.
 *
 * Two sites cannot share one Postgres schema in a test, so each test runs the
 * source first, takes its change as bytes, and then the target.
 */

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions, RemotePermissions, typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  ExternalLoginRepository,
  externalLoginProvider,
  RemoteTrustRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  type CromboloConfig,
  exchangeAudienceClashes,
  exchangingProviders,
  JWT_TOKEN_TYPE,
  loadConfig,
  oidc,
  REMOTE_API_PATH,
  TOKEN_EXCHANGE_GRANT,
} from '@crombolo/server'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { packChange, unpackChange } from '../packages/server/src/remote-changes.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'

import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000394'
const AUDIENCE = 'api://crombolo-remote'
const APPLY_AUDIENCE = 'api://crombolo-apply'

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

let issuer = ''
let idp: ReturnType<typeof Bun.serve>
let privateKey: CryptoKey

beforeAll(async () => {
  const pair = await generateKeyPair('RS256')
  privateKey = pair.privateKey
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256', use: 'sig' }
  idp = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/.well-known/openid-configuration')
        return Response.json({ issuer, jwks_uri: `${issuer}/jwks` })
      if (pathname === '/jwks') return Response.json({ keys: [jwk] })
      return new Response('Not Found', { status: 404 })
    },
  })
  issuer = `http://localhost:${idp.port}`
})
afterAll(() => idp.stop(true))

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

interface Bytes {
  bytes: Uint8Array
  sha: string
}

/** The signed-in session's own access token, as a tool would send it. */

const providerToken = async (audience: string | string[]) => {
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({ oid: 'oid-1', sub: 'pairwise' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + 600)
    .setJti(randomUUID())
    .sign(privateKey)
}

/** One copy of the site, with the remote off, holding Home as both copies began. */
async function site(config: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'changes-api-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      remote: {
        enabled: false,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
      },
      ...config,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const send = (method: string, path: string, body?: unknown, headers = {}) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const at = (workspace?: string): Record<string, string> =>
    workspace ? { 'crombolo-workspace': workspace } : {}
  const read = async (key: string, workspace?: string) =>
    (await (await h.call(`${V1}/document/${key}`, { headers: at(workspace) })).json()) as Record<
      string,
      unknown
    > & { values: Array<{ alias: string; value: unknown }> }
  const title = async (key: string) =>
    (await read(key)).values.find((v) => v.alias === 'title')?.value
  const publish = async (key: string) =>
    expect(
      (
        await send('PUT', `${V1}/document/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        })
      ).status,
    ).toBe(200)
  const created = await send('POST', `${V1}/document`, {
    id: HOME,
    documentType: { id: typeKey },
    template: { id: componentKey },
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  await publish(HOME)

  /** Home's title set in a new workspace, which is left open. */
  const retitled = async (value: string) => {
    const made = await send('POST', WORKSPACES, { name: 'Spring sale' })
    expect(made.status).toBe(201)
    const { key } = (await made.json()) as { key: string }
    const document = await read(HOME, key)
    const saved = await send(
      'PUT',
      `${V1}/document/${HOME}`,
      {
        ...document,
        values: document.values.map((v) => (v.alias === 'title' ? { ...v, value } : v)),
      },
      at(key),
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    return key
  }
  /** The change a workspace's merge recorded. */
  const merged = async (workspace: string) => {
    const response = await send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })
    expect(response.status, await response.clone().text()).toBe(200)
    const list = (await (await h.call(CHANGES)).json()) as { items: Array<{ id: string }> }
    return list.items[0]?.id as string
  }
  const bearer = (token: string, path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${path}`, {
        ...init,
        headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` },
      }),
    )
  const take = async (token: string, path: string): Promise<Bytes> => {
    const response = await bearer(token, path)
    expect(response.status, await response.clone().text()).toBe(200)
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      sha: response.headers.get('crombolo-sha256') as string,
    }
  }
  const put = (token: string, change: Bytes, query = '', headers: Record<string, string> = {}) =>
    bearer(token, `${CHANGES}${query}`, {
      method: 'PUT',
      body: change.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': change.sha, 'content-type': 'application/gzip', ...headers },
    })
  const close = async () => {
    open.splice(open.indexOf(h), 1)
    await h.db.close()
  }
  return { h, send, title, retitled, merged, bearer, take, put, close }
}

/** A change made on a source site by a workspace's merge, taken through the Management API. */
async function madeThere(): Promise<Bytes> {
  const source = await site()
  const change = await source.merged(await source.retitled('Spring sale'))
  const bytes = await source.take(await source.h.bearer(), `${CHANGES}/${change}/bundle`)
  await source.close()
  return bytes
}

describe(`a change through the Management API (${dialectUnderTest})`, () => {
  test('a recorded change and an open workspace export as the remote gives them', async () => {
    const source = await site({
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    })
    const token = await source.h.bearer()
    const remote = (path: string) =>
      source.take(token, `${REMOTE_API_PATH}/environments/production/${path}`)
    const change = await source.merged(await source.retitled('Spring sale'))
    const here = await source.take(token, `${CHANGES}/${change}/bundle`)
    const there = await remote(`changes/${change}/bundle`)
    expect(here.sha).toBe(there.sha)
    expect(here.sha).toBe(new Bun.CryptoHasher('sha256').update(here.bytes).digest('hex'))

    const workspace = await source.retitled('Summer sale')
    const asChange = async (bytes: Bytes) => {
      const file = join(dirs[0] as string, `${bytes.sha}.tgz`)
      writeFileSync(file, bytes.bytes)
      const { change } = await unpackChange(file)
      return change.pages.map((p) => ({ key: p.key, action: p.action }))
    }
    expect(await asChange(await source.take(token, `${WORKSPACES}/${workspace}/change`))).toEqual(
      await asChange(await remote(`workspaces/${workspace}/change`)),
    )
  }, 30_000)

  test('with the remote off, a change is checked, staged and applied', async () => {
    const bundle = await madeThere()
    const target = await site()
    const token = await target.h.bearer()

    const checked = await target.put(token, bundle, '?check=true')
    expect(checked.status, await checked.clone().text()).toBe(200)
    const check = (await checked.json()) as { pages: Array<{ key: string }> }
    expect(check.pages.map((p) => p.key)).toEqual([HOME])
    expect(await target.title(HOME)).toBe('Welcome')

    const staged = await target.put(token, bundle, '?stage=true&editable=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    const held = await new WorkspaceRepository(target.h.server.db).byKey(workspace)
    expect(held?.ownerKey).toBe(((await target.h.json(`${V1}/user/current`)) as { id: string }).id)
    expect(held?.stagedReadOnly).toBe(false)
    expect(await target.title(HOME)).toBe('Welcome')
    await new WorkspaceRepository(target.h.server.db).discard(held?.id as number)

    const applied = await target.put(token, bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await target.title(HOME)).toBe('Spring sale')
  }, 30_000)

  test('a cookie is not enough, nor the back office with its token redacted', async () => {
    const target = await site()
    const bundle = { bytes: new Uint8Array([1]), sha: '0'.repeat(64) }
    const cookieOnly = await target.h.call(CHANGES, {
      method: 'PUT',
      body: bundle.bytes,
      headers: { 'crombolo-sha256': bundle.sha },
    })
    expect(cookieOnly.status).toBe(401)
    const redacted = await target.h.call(`${CHANGES}/${randomUUID()}/bundle`, {
      headers: { authorization: 'Bearer [redacted]' },
    })
    expect(redacted.status).toBe(401)
    expect((await target.h.call(CHANGES)).status).toBe(200)
  })

  test('the hash and the size limit are checked as the remote checks them', async () => {
    const bundle = await madeThere()
    const target = await site({
      remote: {
        enabled: false,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 64,
      },
    })
    const token = await target.h.bearer()
    const missing = await target.bearer(token, CHANGES, {
      method: 'PUT',
      body: bundle.bytes as Uint8Array<ArrayBuffer>,
    })
    expect(missing.status).toBe(400)
    expect(((await missing.json()) as { message: string }).message).toBe(
      'Crombolo-Sha256 is required',
    )
    const tooLarge = await target.put(token, bundle)
    expect(tooLarge.status).toBe(413)
  }, 30_000)

  test('a wrong hash is refused', async () => {
    const bundle = await madeThere()
    const target = await site()
    const wrong = await target.put(await target.h.bearer(), { ...bundle, sha: 'a'.repeat(64) })
    expect(wrong.status).toBe(400)
    expect(await target.title(HOME)).toBe('Welcome')
  }, 30_000)

  test('each right is the remote own: Pull, Apply changes, and Install code for code', async () => {
    const bundle = await madeThere()
    const target = await site()
    const writer = await signInAsGroup(target.h, 'writer')
    const token = await writer.bearer()
    expect((await target.bearer(token, `${CHANGES}/${randomUUID()}/bundle`)).status).toBe(403)
    const refused = await target.put(token, bundle)
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { message: string }).message).toBe(
      'You may not apply changes here',
    )

    const groups = new UserGroupRepository(target.h.server.db)
    const group = await groups.byAlias('writer')
    await groups.save({
      ...(group as NonNullable<typeof group>),
      // Story 655: the change publishes Home, which applying it asks of them as merging would.
      permissions: [
        ...(group?.permissions ?? []),
        RemotePermissions.ApplyChanges,
        DocumentPermissions.Publish,
      ],
    })
    const file = join(dirs[0] as string, 'code.tgz')
    writeFileSync(file, bundle.bytes)
    const { change, media } = await unpackChange(file)
    const code = packChange(
      {
        ...change,
        files: [
          ...change.files,
          {
            path: 'components/banner.tsx',
            kind: 'component',
            class: 'code',
            before: null,
            after: 'export default () => <aside />\n',
            lastChange: null,
          },
        ],
      },
      media,
    )
    const withCode = {
      bytes: code,
      sha: new Bun.CryptoHasher('sha256').update(code).digest('hex'),
    }
    const noCode = await target.put(token, withCode, '?check=true')
    expect(noCode.status).toBe(403)
    expect(((await noCode.json()) as { detail: string }).detail).toContain('Install code')
    const applied = await target.put(token, bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await target.title(HOME)).toBe('Spring sale')
  }, 30_000)

  test('under applyChangesBy exchange, only a sign-in exchanged for applying may apply', async () => {
    const bundle = await madeThere()
    const target = await site({
      applyChangesBy: 'exchange',
      backofficeIdentityProviders: [
        oidc({
          id: 'corp',
          name: 'Corp',
          issuer,
          clientId: 'back-office-app',
          claims: { identity: 'oid' },
          remoteExchange: { audience: AUDIENCE, applyAudience: APPLY_AUDIENCE },
        }),
      ],
    })
    const admin = await target.put(await target.h.bearer(), bundle, '?check=true')
    expect(admin.status).toBe(403)

    const groups = new UserGroupRepository(target.h.server.db)
    const writer = await groups.byAlias('writer')
    await groups.save({
      ...(writer as NonNullable<typeof writer>),
      // Story 655: the change publishes Home, which applying it asks of them as merging would.
      permissions: [
        ...(writer?.permissions ?? []),
        RemotePermissions.ApplyChanges,
        DocumentPermissions.Publish,
      ],
    })
    const created = await target.h.post(`${V1}/user`, {
      kind: 'Default',
      email: 'pat@example.com',
      userName: 'pat@example.com',
      name: 'Pat',
      userGroupIds: [{ id: writer?.key }],
    })
    await new ExternalLoginRepository(target.h.server.db).link(
      created.headers.get('umb-generated-resource') as string,
      externalLoginProvider('user', 'corp'),
      'sign-in-sub',
      { value: 'oid-1', issuer },
    )
    const exchange = async (audience: string | string[]) =>
      target.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: TOKEN_EXCHANGE_GRANT,
            subject_token: await providerToken(audience),
            subject_token_type: JWT_TOKEN_TYPE,
          }),
        }),
      )
    const exchanged = async (audience: string) => {
      const response = await exchange(audience)
      expect(response.status, await response.clone().text()).toBe(200)
      return ((await response.json()) as { access_token: string }).access_token
    }
    expect((await target.put(await exchanged(AUDIENCE), bundle, '?check=true')).status).toBe(403)
    expect((await exchange([AUDIENCE, APPLY_AUDIENCE])).status).toBe(400)
    const applied = await target.put(await exchanged(APPLY_AUDIENCE), bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await target.title(HOME)).toBe('Spring sale')
  }, 30_000)
  test('under applyChangesBy exchange, a staged change is merged, opened and sent back only by such a sign-in (story 661)', async () => {
    const bundle = await madeThere()
    const target = await site({
      applyChangesBy: 'exchange',
      backofficeIdentityProviders: [
        oidc({
          id: 'corp',
          name: 'Corp',
          issuer,
          clientId: 'back-office-app',
          claims: { identity: 'oid' },
          remoteExchange: { audience: AUDIENCE, applyAudience: APPLY_AUDIENCE },
        }),
      ],
    })
    const groups = new UserGroupRepository(target.h.server.db)
    const writer = await groups.byAlias('editor')
    await groups.save({
      ...(writer as NonNullable<typeof writer>),
      permissions: [
        ...(writer?.permissions ?? []),
        RemotePermissions.ApplyChanges,
        RemotePermissions.Pull,
      ],
    })
    const created = await target.h.post(`${V1}/user`, {
      kind: 'Default',
      email: 'pat@example.com',
      userName: 'pat@example.com',
      name: 'Pat',
      userGroupIds: [{ id: writer?.key }],
    })
    await new ExternalLoginRepository(target.h.server.db).link(
      created.headers.get('umb-generated-resource') as string,
      externalLoginProvider('user', 'corp'),
      'sign-in-sub',
      { value: 'oid-1', issuer },
    )
    const exchanged = async (audience: string) => {
      const response = await target.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: TOKEN_EXCHANGE_GRANT,
            subject_token: await providerToken(audience),
            subject_token_type: JWT_TOKEN_TYPE,
          }),
        }),
      )
      expect(response.status, await response.clone().text()).toBe(200)
      return ((await response.json()) as { access_token: string }).access_token
    }
    const applying = await exchanged(APPLY_AUDIENCE)
    const staged = await target.put(applying, bundle, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }

    // The administrator's own sign-in, and Pat's not exchanged for applying, are refused.
    const admin = await target.send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })
    expect(admin.status).toBe(403)
    expect(await admin.text()).toContain('Apply changes from another copy of the site')
    const viewed = (await (await target.h.call(`${WORKSPACES}/${workspace}`)).json()) as {
      mayPublish: boolean
    }
    expect(viewed.mayPublish).toBe(false)
    const own = await exchanged(AUDIENCE)
    const at = (token: string, path: string, body: unknown = {}) =>
      target.bearer(token, `${WORKSPACES}/${workspace}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    for (const path of ['/publish', '/editable', '/send-back']) {
      const refused = await at(own, path)
      expect(refused.status, path).toBe(403)
      expect(await refused.text(), path).toContain('Apply changes from another copy of the site')
    }

    const merged = await at(applying, '/publish', { accept: [] })
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await target.title(HOME)).toBe('Spring sale')
  }, 30_000)
})

describe('the setting and the audience for applying', () => {
  test('applyChangesBy is any or exchange', () => {
    expect(loadConfig({}).applyChangesBy).toBe('any')
    expect(loadConfig({ applyChangesBy: 'exchange' }).applyChangesBy).toBe('exchange')
    expect(() => loadConfig({ applyChangesBy: 'anyone' as never })).toThrow(/any or exchange/)
  })

  test('an apply audience that is a sign-in client id, or the ordinary one, stops the boot', () => {
    const provider = (applyAudience: string) =>
      oidc({
        id: 'corp',
        name: 'Corp',
        issuer: 'https://id.example.com',
        clientId: 'back-office-app',
        remoteExchange: { audience: AUDIENCE, applyAudience },
      })
    const clashes = (applyAudience: string) => {
      const providers = [provider(applyAudience)]
      return exchangeAudienceClashes(exchangingProviders(providers, []), providers)
    }
    expect(clashes(APPLY_AUDIENCE)).toEqual([])
    expect(clashes('back-office-app')[0]).toContain('applyAudience is the client id')
    expect(clashes(AUDIENCE)[0]).toContain('applyAudience is its audience')
  })

  test('under exchange, the remote refuses a sign-in not exchanged for applying', async () => {
    const target = await site({
      applyChangesBy: 'exchange',
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    })
    const refused = await target.bearer(
      await target.h.bearer(),
      `${REMOTE_API_PATH}/environments/production/changes`,
      { method: 'PUT', body: new Uint8Array([1]), headers: { 'crombolo-sha256': '0'.repeat(64) } },
    )
    expect(refused.status).toBe(403)
  })
})

// Story 422: wherever workspaces are on, a change is taken past the usual body limit, at
// its two routes alone, and no one without Apply changes gets a byte of it read.
describe(`a large change, remote access off (${dialectUnderTest})`, () => {
  const ON_THE_WIRE = { requestIP: () => null, timeout: () => {} }
  const SMALL = 1024
  const serve = (h: Harness) =>
    h.server.serveOptions.fetch as unknown as (
      request: Request,
      server: typeof ON_THE_WIRE,
    ) => Promise<Response>
  const hashOf = (bytes: Uint8Array) => new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
  const sent = (h: Harness, token: string, path: string, body: BodyInit, headers = {}) =>
    serve(h)(
      new Request(`${ORIGIN}${path}`, {
        method: 'PUT',
        body,
        headers: {
          'content-type': 'application/gzip',
          authorization: `Bearer ${token}`,
          ...headers,
        },
      }),
      ON_THE_WIRE,
    )

  test('the site listens with the larger limit, and with the usual one when workspaces are off', async () => {
    aboutMain('1119')
    const on = await site({ maxRequestBodyBytes: SMALL })
    expect(on.h.server.serveOptions.maxRequestBodySize).toBe(16 * 1024 ** 2)
    const off = await site({ maxRequestBodyBytes: SMALL, workspaces: false })
    expect(off.h.server.serveOptions.maxRequestBodySize).toBe(SMALL)
  }, 30_000)

  test('a change larger than the usual limit is staged, its media held with it', async () => {
    const made = await madeThere()
    const file = join(dirs[0] as string, `${made.sha}.tgz`)
    writeFileSync(file, made.bytes)
    const { change, media } = await unpackChange(file)
    const url = '/media/large-change/photo.bin'
    media.set(url, crypto.getRandomValues(new Uint8Array(8 * SMALL)))
    // Story 659: a change brings only the files its own items name.
    const pages = change.pages.map((page) =>
      page.after
        ? {
            ...page,
            after: JSON.parse(
              JSON.stringify(page.after).replace('Spring sale', `Spring sale ${url}`),
            ) as typeof page.after,
          }
        : page,
    )
    const bytes = packChange({ ...change, pages, media: [url] }, media)
    expect(bytes.length).toBeGreaterThan(SMALL)

    const target = await site({ maxRequestBodyBytes: SMALL })
    const staged = await sent(
      target.h,
      await target.h.bearer(),
      `${CHANGES}?stage=true`,
      bytes as BodyInit,
      {
        'crombolo-sha256': hashOf(bytes),
      },
    )
    expect(staged.status, await staged.clone().text()).toBe(200)
    const workspace = ((await staged.json()) as { workspace: string | null }).workspace
    expect(workspace).toBeString()
    // Story 659: held under the workspace's own key until its merge, and not live.
    const root = target.h.server.config.mediaDir
    expect(
      readFileSync(join(root, '.staged', String(workspace), 'large-change', 'photo.bin')).length,
    ).toBe(8 * SMALL)
    expect(existsSync(join(root, 'large-change', 'photo.bin'))).toBe(false)
  }, 60_000)

  test('a site staged as a change is let past the usual limit too, remote access on or off', async () => {
    const body = new Uint8Array(4 * SMALL).fill(1)
    const headers = { 'crombolo-sha256': hashOf(body) }
    for (const enabled of [false, true]) {
      const target = await site({
        maxRequestBodyBytes: SMALL,
        remote: {
          enabled,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 16 * 1024 ** 2,
          access: 'all',
        },
      })
      const token = await target.h.bearer()
      const paths = [`${CHANGES}/from-site?source=elsewhere&into=Promoted`]
      if (enabled)
        paths.push(
          `${REMOTE_API_PATH}/environments/production/changes/from-site?source=elsewhere&into=Promoted`,
        )
      for (const path of paths) {
        // Read whole and found not to be a site: past the limit, and to the route.
        const answered = await sent(target.h, token, path, body, headers)
        expect(answered.status, `${path} ${await answered.clone().text()}`).toBe(400)
      }
    }
  }, 60_000)

  test('every other route keeps the usual limit: 413 over it, 411 with no length', async () => {
    const target = await site({ maxRequestBodyBytes: SMALL })
    const big = new Uint8Array(4 * SMALL)
    const elsewhere = await serve(target.h)(
      new Request(`${ORIGIN}${V1}/document`, {
        method: 'POST',
        headers: { 'content-length': String(big.length) },
        body: big,
      }),
      ON_THE_WIRE,
    )
    expect(elsewhere.status).toBe(413)
    const chunked = await serve(target.h)(
      new Request(`${ORIGIN}${WORKSPACES}`, {
        method: 'POST',
        headers: { 'transfer-encoding': 'chunked' },
        body: big,
      }),
      ON_THE_WIRE,
    )
    expect(chunked.status).toBe(411)
  }, 30_000)

  test('without Apply changes, both routes refuse before reading the body', async () => {
    const target = await site({ maxRequestBodyBytes: SMALL })
    const writer = await signInAsGroup(target.h, 'writer')
    for (const path of [`${CHANGES}?stage=true`, `${CHANGES}/from-site?source=s&into=w`]) {
      let read = false
      // A high-water mark of none: nothing is pulled until someone reads.
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            read = true
            controller.enqueue(new Uint8Array(SMALL))
            controller.close()
          },
        },
        { highWaterMark: 0 },
      )
      const refused = await sent(target.h, await writer.bearer(), path, body, {
        'crombolo-sha256': 'a'.repeat(64),
      })
      expect(refused.status, path).toBe(403)
      expect(read, path).toBe(false)
    }
  }, 30_000)
})

describe(`what a change may carry, and from whom (${dialectUnderTest})`, () => {
  const added = (path: string, after: string) => ({
    path,
    kind: 'file',
    class: 'additive',
    before: null,
    after,
    lastChange: null,
  })
  /** The change with files added to it, packed again. */
  const carrying = async (bundle: Bytes, files: Array<ReturnType<typeof added>>) => {
    const file = join(dirs[0] as string, `repacked-${randomUUID()}.tgz`)
    writeFileSync(file, bundle.bytes)
    const { change, media } = await unpackChange(file)
    const bytes = packChange({ ...change, files: [...change.files, ...files] }, media)
    return { bytes, sha: new Bun.CryptoHasher('sha256').update(bytes).digest('hex') }
  }
  /** A person who is not an administrator, given Apply changes. */
  const applier = async (h: Harness) => {
    const writer = await signInAsGroup(h, 'writer')
    const groups = new UserGroupRepository(h.server.db)
    const group = await groups.byAlias('writer')
    await groups.save({
      ...(group as NonNullable<typeof group>),
      permissions: [...(group?.permissions ?? []), RemotePermissions.ApplyChanges],
    })
    return await writer.bearer()
  }
  const GROUP = `import { userGroup } from '@crombolo/crombolo/schema'

export const writer = userGroup({
  name: 'Writers',
  sections: ['site', 'pages', 'users', 'settings'],
  permissions: ['Umb.Document.Read', '${RemotePermissions.InstallCode}'],
  languages: [],
})
`

  test('story 481: a file outside its place refuses the whole change, and nothing is written', async () => {
    const bundle = await madeThere()
    const target = await site()
    const root = dirs.at(-1) as string
    for (const path of [
      'stylesheets/../components/evil.tsx',
      'components//evil.tsx',
      'components/./evil.tsx',
      'components\\evil.tsx',
      '/components/evil.tsx',
      'scripts/evil.ts',
      'components/evil.sh',
      'schema/migrations/evil.ts',
      'site/.env',
      'elsewhere/evil.tsx',
    ]) {
      const sent = await carrying(bundle, [added(path, 'export default () => <aside />\n')])
      for (const query of ['?check=true', '']) {
        const refused = await target.put(await target.h.bearer(), sent, query)
        expect(refused.status, path).toBe(400)
        expect(((await refused.json()) as { detail: string }).detail, path).toContain(
          JSON.stringify(path).slice(1, -1),
        )
      }
    }
    expect(existsSync(join(root, 'components', 'evil.tsx'))).toBe(false)
    expect(await target.title(HOME)).toBe('Welcome')
  }, 60_000)

  test('story 481: a stylesheet that loads a module is code, and one that does not is not', async () => {
    const bundle = await madeThere()
    const target = await site()
    const token = await applier(target.h)
    const loads = await carrying(bundle, [
      added('stylesheets/site.css', '@import "tailwindcss";\n@plugin "../scripts/plug.js";\n'),
      added('scripts/plug.js', 'export default () => {}\n'),
    ])
    const refused = await target.put(token, loads, '?check=true')
    expect(refused.status).toBe(403)
    const body = (await refused.json()) as { detail: string; refusals: string[] }
    expect(body.detail).toContain('Install code')
    expect(body.refusals).toEqual(['stylesheets/site.css', 'scripts/plug.js'])

    const plain = await carrying(bundle, [
      added('stylesheets/site.css', 'main { color: teal }\n'),
      added('scripts/menu.js', 'document.title = "x"\n'),
    ])
    const taken = await target.put(token, plain, '?check=true')
    expect(taken.status, await taken.clone().text()).toBe(200)
  }, 60_000)

  test('story 482: a new or altered user group is taken only from an administrator, signed in', async () => {
    const bundle = await madeThere()
    const target = await site()
    const root = dirs.at(-1) as string
    const token = await applier(target.h)
    const sent = await carrying(bundle, [added('schema/user-groups/writer.ts', GROUP)])
    for (const query of ['?check=true', '']) {
      const refused = await target.put(token, sent, query)
      expect(refused.status, query).toBe(409)
      const body = (await refused.json()) as { conflicts: Array<{ item: string; says: string }> }
      expect(body.conflicts.map((c) => c.item)).toEqual(['schema/user-groups/writer.ts'])
      expect(body.conflicts[0]?.says).toContain('Only an administrator, signed in')
    }
    expect(await target.title(HOME)).toBe('Welcome')
    const group = await new UserGroupRepository(target.h.server.db).byAlias('writer')
    expect(group?.permissions).not.toContain(RemotePermissions.InstallCode)

    // An administrator's own sign-in is taken.
    const checked = await target.put(await target.h.bearer(), sent, '?check=true')
    expect(checked.status, await checked.clone().text()).toBe(200)

    // The same file as the site already has is no change to a group, whoever sends it.
    mkdirSync(join(root, 'schema', 'user-groups'), { recursive: true })
    writeFileSync(join(root, 'schema', 'user-groups', 'writer.ts'), GROUP)
    const same = await target.put(token, sent, '?check=true')
    const answer = (await same.json()) as { refused?: boolean; conflicts: Array<{ says: string }> }
    expect(answer.conflicts.filter((c) => c.says.includes('administrator'))).toEqual([])
  }, 60_000)

  test('story 552: a group defined outside the site travels in no change, and a locked copy takes the next one', async () => {
    const DIRECTORY = { id: 'crombolo-back-office-directory', secret: 'a-directory-secret-1' }
    const managed = { apiClient: DIRECTORY, groups: { managedBy: [DIRECTORY.id] } }
    const source = await site(managed)
    const sourceRoot = dirs.at(-1) as string
    const granted = await source.h.server.fetch(
      new Request(`${ORIGIN}${V1}/security/back-office/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: DIRECTORY.id,
          client_secret: DIRECTORY.secret,
        }).toString(),
      }),
    )
    const { access_token } = (await granted.json()) as { access_token: string }
    const group = (alias: string) => ({
      name: alias,
      alias,
      sections: ['Umb.Section.Content'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: { id: HOME },
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Umb.Document.Read'],
      permissions: [],
    })
    const asDirectory = (method: string, path: string, body: unknown) =>
      source.bearer(access_token, path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const changes = async () =>
      ((await (await source.h.call(CHANGES)).json()) as { items: unknown[] }).items
    const before = await changes()
    const made = await asDirectory('POST', `${V1}/user-group`, group('campaigners'))
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const saved = await asDirectory('PUT', `${V1}/user-group/${key}`, {
      ...group('campaigners'),
      name: 'Campaigners',
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(existsSync(join(sourceRoot, 'schema', 'user-groups'))).toBe(false)
    const workspaces = (await (await source.h.call(WORKSPACES)).json()) as {
      items: Array<{ main?: boolean; state?: string }>
    }
    expect(workspaces.items.filter((w) => !w.main && w.state !== 'published')).toEqual([])
    expect(await changes()).toEqual(before)

    const change = await source.merged(await source.retitled('Spring sale'))
    const bundle = await source.take(await source.h.bearer(), `${CHANGES}/${change}/bundle`)
    const file = join(dirs[0] as string, `managed-${randomUUID()}.tgz`)
    writeFileSync(file, bundle.bytes)
    const { change: carried } = await unpackChange(file)
    expect(carried.files.filter((f) => f.path.includes('user-groups'))).toEqual([])
    await source.close()

    // Locked once it holds Home as both copies began, which a locked site could not make.
    const target = await site({
      ...managed,
      contentEditedAt: 'https://edit.example.test/crombolo',
    } as Partial<CromboloConfig>)
    Object.assign(target.h.server.config, { contentEditing: 'locked' })
    expect((await target.send('POST', `${V1}/language`, { isoCode: 'da-DK' })).status).toBe(409)
    const token = await target.h.bearer()
    const withGroup = await carrying(bundle, [added('schema/user-groups/writer.ts', GROUP)])
    const refused = await target.put(token, withGroup, '?check=true')
    expect(refused.status).toBe(409)
    const body = (await refused.json()) as { conflicts: Array<{ says: string }> }
    expect(body.conflicts[0]?.says).toContain("this site's user groups are defined outside it")

    const applied = await target.put(token, bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await target.title(HOME)).toBe('Spring sale')
  }, 90_000)
})

describe(`applying a change asks what merging it asks (${dialectUnderTest}, story 655)`, () => {
  /** The change with a data type and a settings file added, packed again. */
  const widened = async (bundle: Bytes) => {
    const file = join(dirs[0] as string, `widened-${randomUUID()}.tgz`)
    writeFileSync(file, bundle.bytes)
    const { change, media } = await unpackChange(file)
    const add = (path: string, after: string) => ({
      path,
      kind: 'file',
      class: 'additive',
      before: null,
      after,
      lastChange: null,
    })
    const bytes = packChange(
      {
        ...change,
        files: [
          ...change.files,
          add(
            'components/data-types/plain.type.ts',
            "import { dataType } from '@crombolo/crombolo/schema'\n\nexport const plain = dataType({ name: 'Plain', editor: 'Umbraco.TextBox', editorUi: 'Umb.PropertyEditorUi.TextBox' })\n",
          ),
          add('settings/synonyms.jsonl', ''),
        ],
      },
      media,
    )
    return { bytes, sha: new Bun.CryptoHasher('sha256').update(bytes).digest('hex') }
  }
  /** Writers given Apply changes, starting at a page that is not Home. */
  const elsewhere = async (target: Awaited<ReturnType<typeof site>>) => {
    const made = await target.send('POST', `${V1}/document`, {
      documentType: {
        id: (await new ContentTypeRepository(target.h.server.db).byAlias('contentPage'))?.key,
      },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Other' }],
      variants: [{ culture: null, segment: null, name: 'Other' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const other = made.headers.get('umb-generated-resource') as string
    const groups = new UserGroupRepository(target.h.server.db)
    const writer = (await groups.byAlias('writer')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    expect(
      await groups.save({
        ...writer,
        // Install code takes a definition in at all; the merge then asks for its area.
        permissions: [
          ...writer.permissions,
          RemotePermissions.ApplyChanges,
          RemotePermissions.InstallCode,
        ],
        startNodes: { ...writer.startNodes, document: { root: false, key: other } },
      }),
    ).toBe('saved')
    return writer
  }
  const refusalsOf = async (answer: Response) =>
    ((await answer.json()) as { conflicts?: Array<{ says: string }> }).conflicts?.map(
      (c) => c.says,
    ) ?? []

  test('a person with Apply changes is refused a page outside their start place, a data type and a settings file, on both routes', async () => {
    const bundle = await widened(await madeThere())
    const target = await site({
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    })
    await elsewhere(target)
    const writer = await signInAsGroup(target.h, 'writer')
    open.push(writer)
    const token = await writer.bearer()
    for (const path of [CHANGES, `${REMOTE_API_PATH}/environments/production/changes`]) {
      const refused = await target.bearer(token, path, {
        method: 'PUT',
        body: bundle.bytes as Uint8Array<ArrayBuffer>,
        headers: { 'crombolo-sha256': bundle.sha, 'content-type': 'application/gzip' },
      })
      expect(refused.status, `${path} ${await refused.clone().text()}`).toBe(409)
      const says = (await refusalsOf(refused)).join('\n')
      expect(says, path).toContain('You may not make these changes to the page "Home".')
      expect(says, path).toContain('You may not change the site’s types.')
      expect(says, path).toContain('You may not change the site’s settings.')
      expect(await target.title(HOME), path).toBe('Welcome')
    }
  }, 60_000)

  test('a CI job acts as the groups its rule names, and with none is refused what it changes', async () => {
    const bundle = await madeThere()
    const target = await site({
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
        oidcIssuers: [issuer],
      },
    })
    const rules = new RemoteTrustRepository(target.h.server.db)
    const rule = await rules.create(
      {
        name: 'Deploys',
        issuer,
        repository: 'acme/site',
        refKind: 'branch',
        refValue: 'main',
        permissions: [RemotePermissions.ApplyChanges],
      },
      'test',
    )
    const ciToken = async () => {
      const now = Math.floor(Date.now() / 1000)
      const identity = await new SignJWT({
        project_path: 'acme/site',
        ref: 'main',
        ref_type: 'branch',
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setIssuer(issuer)
        .setAudience(ORIGIN)
        .setIssuedAt(now)
        .setExpirationTime(now + 300)
        .setJti(randomUUID())
        .sign(privateKey)
      const exchanged = await target.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: TOKEN_EXCHANGE_GRANT,
            subject_token: identity,
            subject_token_type: JWT_TOKEN_TYPE,
          }),
        }),
      )
      expect(exchanged.status, await exchanged.clone().text()).toBe(200)
      return ((await exchanged.json()) as { access_token: string }).access_token
    }
    const apply = async () =>
      target.bearer(await ciToken(), `${REMOTE_API_PATH}/environments/production/changes`, {
        method: 'PUT',
        body: bundle.bytes as Uint8Array<ArrayBuffer>,
        headers: { 'crombolo-sha256': bundle.sha, 'content-type': 'application/gzip' },
      })
    const refused = await apply()
    expect(refused.status).toBe(409)
    expect((await refusalsOf(refused)).join('\n')).toContain('Home')
    expect(await target.title(HOME)).toBe('Welcome')

    const editor = await new UserGroupRepository(target.h.server.db).byAlias('editor')
    await rules.update(rule.key, { ...rule, groups: [editor?.key as string] })
    const applied = await apply()
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await target.title(HOME)).toBe('Spring sale')
  }, 60_000)
})
