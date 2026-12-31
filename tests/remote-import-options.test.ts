/**
 * Story 1210: an import sent to a site says in `Crombolo-Options` whether it is only a check. One
 * whose options can't be read is refused by every route that reads them, and changes nothing.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REMOTE_API_PATH } from '@crombolo/server'
import { importOptions } from '../packages/server/src/import-options.ts'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { deployedFolder, deployment, sha256 } from './support/deploying-site.ts'
import { BACKOFFICE, giveAdminsInstallCode, type Harness, ORIGIN } from './support/harness.ts'
import { type LocalSite, localSite, serveSite } from './support/local-site.ts'

setDefaultTimeout(60_000)

const ADDED = 'components/shared/added.tsx'
const PASSPHRASE = 'a passphrase long enough to use'
const ENVIRONMENT = `${ORIGIN}${REMOTE_API_PATH}/environments/production`
const CHECK = JSON.stringify({ dryRun: true })
const UNREADABLE: ReadonlyArray<[string, string]> = [
  ['cut short', CHECK.slice(0, -1)],
  ['empty', ''],
  ['words', 'dryRun'],
  ['nothing', 'null'],
  ['a list', '[{"dryRun":true}]'],
  ['a text', '"dryRun"'],
  ['a yes', 'true'],
]
const ROUTES = ['bundles', 'members-file', 'users-file'] as const
type Route = (typeof ROUTES)[number]

describe('the options an import is sent with', () => {
  const JSON_NOT = { refused: 'Crombolo-Options is not JSON' }
  const OBJECT_NOT = { refused: 'Crombolo-Options is not a JSON object' }
  test.each([
    ['none sent', null, { asked: {} }],
    ['none asked for', '{}', { asked: {} }],
    ['a check', CHECK, { asked: { dryRun: true } }],
    ['cut short', CHECK.slice(0, -1), JSON_NOT],
    ['empty', '', JSON_NOT],
    ['words', 'dryRun', JSON_NOT],
    ['nothing', 'null', OBJECT_NOT],
    ['a list', '[{"dryRun":true}]', OBJECT_NOT],
    ['a text', '"dryRun"', OBJECT_NOT],
    ['a yes', 'true', OBJECT_NOT],
  ] as const)('%s', (_, header, wanted) => {
    expect(importOptions(header)).toEqual(wanted)
  })
})

describe(`an import whose options can’t be read (${dialectUnderTest}, story 1210)`, () => {
  let here: LocalSite
  let h: Harness
  let listening: ReturnType<typeof Bun.serve>
  let token: string
  const files = {} as Record<Route, Uint8Array>
  const sent: Array<string | null> = []

  const api = (path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ENVIRONMENT}/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const read = async <T>(answer: Response) => {
    expect(answer.status, answer.ok ? '' : await answer.clone().text()).toBeLessThan(300)
    return (await answer.json()) as T
  }
  const importing = (route: Route, options: string | undefined) => {
    const bytes = files[route]
    return api(route === 'bundles' ? route : `${route}/import`, {
      method: route === 'bundles' ? 'PUT' : 'POST',
      headers: {
        'content-type': 'application/gzip',
        'crombolo-sha256': sha256(bytes),
        'crombolo-passphrase': PASSPHRASE,
        ...(options === undefined ? {} : { 'crombolo-options': options }),
      },
      body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
    })
  }
  /** What an import leaves behind it. */
  const left = async () => {
    const own = `${BACKOFFICE}/crombolo/api`
    const total = async (answer: Promise<Response>) =>
      (await read<{ items: unknown[] }>(await answer)).items.length
    return {
      changes: await total(h.call(`${own}/changes`)),
      workspaces: await total(h.call(`${own}/workspaces`)),
      members: await total(api('members-file/runs')),
      users: await total(api('users-file/runs')),
      added: existsSync(join(here.dir, ADDED)),
    }
  }

  beforeAll(async () => {
    here = localSite('remote-import-options')
    deployedFolder({}, here.dir)
    h = await serveSite(
      here,
      {
        workspaces: true,
        schemaWritable: true,
        runtimeInstalls: true,
        cliTokens: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 3,
          access: 'all',
        },
      },
      {},
      { eachPublished: true },
    )
    await giveAdminsInstallCode(h)
    for (const route of ['members-file', 'users-file'] as const) {
      const sealed = await api(`${route}/export`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ passphrase: PASSPHRASE }),
      })
      expect(sealed.status).toBe(200)
      files[route] = new Uint8Array(await sealed.arrayBuffer())
    }
    files.bundles = await deployment(h, (texts) => {
      texts.set(ADDED, 'export const Added = () => <p>Added</p>\n')
    })
    listening = Bun.serve({
      port: 0,
      fetch(request) {
        if (request.headers.has('content-type') && request.url.includes('/environments/'))
          sent.push(request.headers.get('crombolo-options'))
        return h.server.fetch(request)
      },
    })
    mkdirSync(join(here.dir, 'elsewhere'))
    writeFileSync(
      join(here.dir, 'profiles'),
      `[prod]\nurl = "http://localhost:${listening.port}"\n`,
    )
    const made = await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'ci' })
    token = (await read<{ token: string }>(made)).token
  }, 60_000)
  afterAll(async () => {
    await listening?.stop(true)
    await h?.db.close()
    rmSync(here.dir, { recursive: true, force: true })
  })

  for (const route of ROUTES) {
    for (const [says, options] of UNREADABLE)
      test(`${route}: ${says} is refused, and nothing is imported`, async () => {
        const before = await left()
        const answer = await importing(route, options)
        const body = (await answer.json()) as { code?: string }
        expect([answer.status, body.code]).toEqual([400, 'bad-options'])
        expect(await left()).toEqual(before)
      })

    test(`${route}: a check changes nothing, and an import imports`, async () => {
      const before = await left()
      const checked = await read<{ dryRun: boolean }>(await importing(route, CHECK))
      expect(checked.dryRun).toBe(true)
      expect(await left()).toEqual(before)
      const asked = route === 'bundles' ? { aside: true, workspace: 'Import', new: true } : {}
      await read(await importing(route, JSON.stringify(asked)))
      expect(await left()).not.toEqual(before)
    })
  }

  test('the command line says it is a check, in options that are read', async () => {
    const before = await left()
    for (const [route, args] of [
      ['bundles', ['site', 'apply', '--workspace', 'Frühling', '--new']],
      ['members-file', ['members', 'import']],
      ['users-file', ['users', 'import']],
    ] as const) {
      const file = join(here.dir, `${route}.tgz`)
      writeFileSync(file, files[route])
      sent.length = 0
      const done = await commandBeside(
        [...args.slice(0, 2), file, ...args.slice(2), '--dry-run', '--profile', 'prod'],
        {
          cwd: join(here.dir, 'elsewhere'),
          env: {
            ...process.env,
            CROMBOLO_PROFILES_FILE: join(here.dir, 'profiles'),
            CROMBOLO_TOKEN: token,
            CROMBOLO_BUNDLE_PASSPHRASE: PASSPHRASE,
          },
        },
      )
      expect(done.code, done.err).toBe(0)
      const options = sent.filter((one) => one !== null).map((one) => JSON.parse(one as string))
      expect(options).toEqual([expect.objectContaining({ dryRun: true })])
    }
    expect(await left()).toEqual(before)
  })
})
