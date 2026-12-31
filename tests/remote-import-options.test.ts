/**
 * Stories 1210, 1253: an import sent to a site says in `Crombolo-Options` whether it is only a check. One
 * whose options can't be read, or are of the wrong kind, is refused by every route that reads them, and changes nothing.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REMOTE_API_PATH } from '@crombolo/server'
import {
  BUNDLE_OPTIONS,
  importOptions,
  MEMBERS_OPTIONS,
  USERS_OPTIONS,
} from '../packages/server/src/import-options.ts'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, deployment, sha256 } from './support/deploying-site.ts'
import { BACKOFFICE, type Harness, ORIGIN } from './support/harness.ts'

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
const NODE = '8c9f1a52-0c1e-4a7b-9a51-3f0f5d1f2a10'
const ANSWERS_WRONG: ReadonlyArray<[string, unknown]> = [
  ['resolutions', 'skip'],
  ['resolutions', [{ '*': 'skip' }]],
  ['resolutions', { [NODE]: 'skip' }],
  ['resolutions', { [NODE]: { '*': 'both' } }],
  ['resolveAll', 'all'],
  ['resolveAll', true],
]
const PEOPLE_WRONG: ReadonlyArray<[string, unknown]> = [
  ['dryRun', 'true'],
  ['dryRun', 1],
  ['dryRun', null],
  ['update', 'yes'],
  ...ANSWERS_WRONG,
  ['resolveAll', 'keep-local'],
]
/** Story 1253: each option a route knows, with a value of a kind it doesn't take. */
const WRONG: Record<Route, ReadonlyArray<[string, unknown]>> = {
  bundles: [
    ['dryRun', 'true'],
    ['dryRun', 1],
    ['dryRun', null],
    ['publish', 'true'],
    ['replaceFiles', 0],
    ['allowDowngrade', 'no'],
    ['skipWorkflows', 'true'],
    ['editable', []],
    ['aside', 'true'],
    ['new', 1],
    ['deploys', {}],
    ['workspace', 7],
    ['label', ['a']],
    ...ANSWERS_WRONG,
  ],
  'members-file': [...PEOPLE_WRONG, ['sendReset', 'true']],
  'users-file': PEOPLE_WRONG,
}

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
    expect(importOptions(header, BUNDLE_OPTIONS)).toEqual(wanted)
  })

  const YES_NO = 'true or false'
  const ONE_OF = 'take-bundle, keep-local or skip'
  test.each([
    ['a check that is a text', BUNDLE_OPTIONS, { dryRun: 'true' }, `dryRun is not ${YES_NO}`],
    ['a check that is nothing', USERS_OPTIONS, { dryRun: null }, `dryRun is not ${YES_NO}`],
    ['the second of two', BUNDLE_OPTIONS, { dryRun: true, new: 1 }, `new is not ${YES_NO}`],
    ['a name that is a number', BUNDLE_OPTIONS, { workspace: 7 }, 'workspace is not text'],
    ['an answer to all', BUNDLE_OPTIONS, { resolveAll: 'all' }, `resolveAll is not ${ONE_OF}`],
    [
      'an answer people don’t take',
      USERS_OPTIONS,
      { resolveAll: 'keep-local' },
      'resolveAll is not take-bundle or skip',
    ],
    [
      'an answer of no kind',
      MEMBERS_OPTIONS,
      { resolutions: { [NODE]: { '*': 'both' } } },
      `resolutions is not answers by item, each ${ONE_OF}`,
    ],
    ['one another route knows', USERS_OPTIONS, { sendReset: 'true' }, null],
    ['one nobody knows', BUNDLE_OPTIONS, { notYetMade: 'on' }, null],
    [
      'all as they are to be',
      BUNDLE_OPTIONS,
      {
        ...{ dryRun: false, publish: true, replaceFiles: true, allowDowngrade: false },
        ...{ skipWorkflows: false, editable: true, aside: true, new: true, deploys: false },
        ...{ workspace: 'Import', label: '', resolutions: {}, resolveAll: 'keep-local' },
      },
      null,
    ],
    [
      'an answer for one property',
      MEMBERS_OPTIONS,
      { update: true, sendReset: false, resolutions: { [NODE]: { '*': 'skip', a: 'keep-local' } } },
      null,
    ],
  ] as const)('%s', (_, known, asked, refused) => {
    expect(importOptions(JSON.stringify(asked), known)).toEqual(
      refused === null ? { asked } : { refused: `Crombolo-Options: ${refused}` },
    )
  })
})

describe(`an import whose options can’t be read (${dialectUnderTest}, story 1210)`, () => {
  let site: DeployingSite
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
      added: existsSync(join(site.root, ADDED)),
    }
  }

  beforeAll(async () => {
    site = await deployingSite({ config: { cliTokens: true } })
    h = site.h
    expect(h.server.db.dialect.name).toBe(dialectUnderTest)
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
    mkdirSync(join(site.root, 'elsewhere'))
    writeFileSync(
      join(site.root, 'profiles'),
      `[prod]\nurl = "http://localhost:${listening.port}"\n`,
    )
    const made = await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'ci' })
    token = (await read<{ token: string }>(made)).token
  }, 60_000)
  afterAll(async () => {
    await listening?.stop(true)
    await site?.close()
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

    for (const [name, value] of WRONG[route])
      test(`${route}: ${name} as ${JSON.stringify(value)} is refused by its name, and nothing is imported`, async () => {
        const before = await left()
        const answer = await importing(route, JSON.stringify({ [name]: value }))
        const body = (await answer.json()) as { code?: string; title?: string }
        expect([answer.status, body.code]).toEqual([400, 'bad-options'])
        expect(body.title).toStartWith(`Crombolo-Options: ${name} `)
        expect(await left()).toEqual(before)
      })

    test(`${route}: an option it doesn't know is left aside, whatever its value`, async () => {
      const before = await left()
      const options = JSON.stringify({ dryRun: true, notYetMade: 'on', choices: [1] })
      const checked = await read<{ dryRun: boolean }>(await importing(route, options))
      expect(checked.dryRun).toBe(true)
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

  test('what the site says it takes is what it has kinds for', async () => {
    const source = readFileSync(join(import.meta.dir, '../packages/server/src/remote.ts'), 'utf8')
    const start = source.indexOf('const applyOptions =')
    const reading = source.slice(start, source.indexOf('\n  }\n', start))
    const read = new Set([...reading.matchAll(/\braw\.(\w+)/g)].map(([, name]) => name as string))
    const others = ['deleteFiles', 'keepEdits', 'merge', 'toMain']
    expect([...read].sort()).toEqual([...Object.keys(BUNDLE_OPTIONS), ...others].sort())
  })

  test('files to delete and edits to keep are refused in the words they had', async () => {
    const before = await left()
    for (const [options, code] of [
      [{ deleteFiles: 'all' }, 'files-to-delete'],
      [{ keepEdits: 'yes' }, 'bad-keep-edits'],
    ] as const) {
      const answer = await importing('bundles', JSON.stringify(options))
      expect([answer.status, ((await answer.json()) as { code?: string }).code]).toEqual([
        400,
        code,
      ])
    }
    expect(await left()).toEqual(before)
  })

  test('the command line says it is a check, in options that are read', async () => {
    const before = await left()
    for (const [route, args] of [
      ['bundles', ['site', 'apply', '--workspace', 'Frühling', '--new']],
      ['members-file', ['members', 'import']],
      ['users-file', ['users', 'import']],
    ] as const) {
      const file = join(site.root, `${route}.tgz`)
      writeFileSync(file, files[route])
      sent.length = 0
      const done = await commandBeside(
        [...args.slice(0, 2), file, ...args.slice(2), '--dry-run', '--profile', 'prod'],
        {
          cwd: join(site.root, 'elsewhere'),
          env: {
            ...process.env,
            CROMBOLO_PROFILES_FILE: join(site.root, 'profiles'),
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
