/** Story 1204: a change made in Main goes to another site without what a site sets in Main alone. */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ChangeRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { ChangeBundle } from '@crombolo/transfer'
import { bringChanges, changesLacked } from '../packages/cli/src/support/bring-changes.ts'
import type { Io } from '../packages/cli/src/support/site.ts'
import { jsonOf, type WorkSite } from '../packages/cli/src/support/work-site.ts'
import { holdsNothingElse, withoutSetInMain } from '../packages/server/src/change-left-out.ts'
import { packChange, unpackChange } from '../packages/server/src/remote-changes.ts'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, ORIGIN } from './support/harness.ts'
import { CONFIG, changesOf, closeChanges } from './support/operation-site.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const s of sites.splice(0)) await s.close().catch(() => {})
})

afterAll(dropBesides, 120_000)

const MEMBER = 'schema/member-types/cust.type.ts'
const WORKFLOW = 'components/workflows/legal.ts'
const memberType = (name: string) => ({
  alias: 'cust',
  name,
  icon: 'icon-user',
  properties: [],
  containers: [],
  compositions: [],
})

interface Answer {
  status: number
  body: {
    workspace?: string | null
    ok?: boolean
    nothingToDo?: boolean
    code?: string
    detail?: string
    conflicts?: unknown[]
    leftOut?: string[]
    notes?: Array<{ item: string; says: string }>
  }
}

const remote = (s: OperationsSite, path: string, init: RequestInit = {}) =>
  s.h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      ...init,
      headers: { cookie: s.h.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )

async function given(s: OperationsSite, change: string) {
  const answer = await remote(s, `changes/${change}/bundle`)
  expect(answer.status, await answer.clone().text()).toBe(200)
  return new Uint8Array(await answer.arrayBuffer())
}

async function opened(bytes: Uint8Array) {
  const dir = mkdtempSync(join(tmpdir(), 'change-1204-'))
  const file = join(dir, 'change.tgz')
  writeFileSync(file, bytes)
  try {
    return await unpackChange(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The same change as a site on 0.117.0 sends it: with every file it recorded. */
async function asBefore(bytes: Uint8Array, path: string, { alone = false } = {}) {
  const { change, media } = await opened(bytes)
  const { leftOut: _, ...rest } = change
  const file = {
    path,
    kind: 'schema',
    class: 'schema',
    before: null,
    after: 'export const x = 1\n',
    lastChange: null,
  }
  return packChange(
    { ...rest, files: alone ? [file] : [...rest.files, file] } as ChangeBundle,
    media,
  )
}

async function put(s: OperationsSite, bytes: Uint8Array, query: string): Promise<Answer> {
  const answer = await remote(s, `changes${query}`, {
    method: 'PUT',
    body: bytes as Uint8Array<ArrayBuffer>,
    headers: {
      'content-type': 'application/gzip',
      'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
    },
  })
  return { status: answer.status, body: (await answer.json()) as Answer['body'] }
}
const applied = async (s: OperationsSite, bytes: Uint8Array) => {
  const done = await put(s, bytes, '')
  expect(done, JSON.stringify(done.body)).toMatchObject({ status: 200, body: { ok: true } })
  return done.body
}

const asWorkSite = (s: OperationsSite): WorkSite => {
  const call: WorkSite['call'] = (method, path, body, headers = {}) => {
    const raw = body instanceof Uint8Array
    return remote(s, path, {
      method,
      headers: { ...(raw ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined
        ? {}
        : { body: raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }),
    })
  }
  return {
    kind: 'hosted',
    site: 'other',
    environment: 'production',
    link: { name: 'other', address: ORIGIN, environment: 'production' },
    where: () => 'other › production (main)',
    call,
    json: async (method, path, body) => jsonOf(await call(method, path, body)),
    offers: () => true,
    close: async () => {},
  }
}

/** Two sites with a page type `kept`, made in the first and taken by the second. */
async function pair() {
  const from = await operationsSite({ writesMain: '1119', config: CONFIG })
  sites.push(from)
  const to = await beside(() => operationsSite({ writesMain: '1119', config: CONFIG }))
  sites.push(to)
  for (const s of [from, to]) {
    await giveAdminsInstallCode(s.h)
    await closeChanges(s)
  }
  const last = async () => {
    await closeChanges(from)
    return (await changesOf(from))[0] as string
  }
  const type = await makeType(from, PAGE, undefined, { alias: 'kept', name: 'Kept' })
  const folder = from.keyOf(
    await from.ok('POST', '/document-type/folder', { name: 'Shop', parent: null }),
  )
  await applied(to, await given(from, await last()))
  const move = () => from.ok('PUT', `/document-type/${type}/move`, { target: { id: folder } })
  const has = (path: string) => existsSync(join(to.h.server.config.siteDir, path))
  return { from, to, type, move, last, has }
}

const MOVED = 'components/content-types/Shop/kept.type.ts'
const setMemberType = (s: OperationsSite) => s.ok('POST', '/member-type', memberType('Customer'))
/** Taken once, with no workspace left for it, and held from then. */
async function takenAsDone(to: OperationsSite, bytes: Uint8Array, path: string) {
  const { key } = (await opened(bytes)).change
  const workspaces = async () =>
    (await to.read<{ items: Array<{ state: string }> }>(WORKSPACES)).items.filter(
      ({ state }) => state === 'open',
    ).length
  const before = await workspaces()
  const checked = await put(to, bytes, '?check=true')
  expect(checked).toMatchObject({
    status: 200,
    body: { nothingToDo: true, conflicts: [], leftOut: [path] },
  })
  const staged = await put(to, bytes, '?stage=true')
  expect(staged, JSON.stringify(staged.body)).toMatchObject({
    status: 200,
    body: {
      workspace: null,
      nothingToDo: true,
      conflicts: [],
      leftOut: [path],
      notes: [{ item: path }],
    },
  })
  expect(await workspaces()).toBe(before)
  expect(await new ChangeRepository(to.db).held([key])).toEqual(new Set([key]))
}

/** Each kind of file set in Main alone, and why it stays there. */
const BOTH = [
  ['member type', MEMBER, /is a member type, which is the site's own setting/],
  ['workflow', WORKFLOW, /is a workflow, and workflows are set in Main/],
] as const

test('what is set in Main alone is taken out of a change and named, and nothing else is', () => {
  const file = (path: string) => ({ path })
  const change = (files: string[], leftOut?: string[]) =>
    ({ files: files.map(file), pages: [], ...(leftOut ? { leftOut } : {}) }) as never
  const PLAIN = 'components/content-types/kept.type.ts'
  const cases: Array<
    [files: string[], leftOut: string[] | undefined, stay: string[], said: unknown]
  > = [
    [[PLAIN], undefined, [PLAIN], undefined],
    [[PLAIN], ['routes/a.ts'], [PLAIN], ['routes/a.ts']],
    [[PLAIN, MEMBER, WORKFLOW], undefined, [PLAIN], [MEMBER, WORKFLOW]],
    [[MEMBER], [MEMBER, 'routes/a.ts'], [], [MEMBER, 'routes/a.ts']],
    [['../out.ts'], undefined, ['../out.ts'], undefined],
  ]
  for (const [files, leftOut, stay, said] of cases) {
    const done = withoutSetInMain<{ files: Array<{ path: string }>; leftOut?: string[] }>(
      change(files, leftOut),
    )
    expect(done.files).toEqual(stay.map(file))
    expect(done.leftOut).toEqual(said as string[])
  }
  expect(holdsNothingElse(withoutSetInMain(change([MEMBER])))).toBe(true)
  expect(holdsNothingElse(withoutSetInMain(change([MEMBER, PLAIN])))).toBe(false)
  expect(holdsNothingElse(change([], ['routes/a.ts']))).toBe(false)
})

describe(`a change without what is set in Main alone (${dialectUnderTest}, story 1204)`, () => {
  test('a type moved beside a member type arrives, the member type is named, and a later change of the type is taken', async () => {
    const { from, to, type, move, last, has } = await pair()
    await move()
    await setMemberType(from)
    const bytes = await given(from, await last())
    const { change: sent } = await opened(bytes)
    const paths = sent.files.map((f) => f.path)
    expect(paths).toContain(MOVED)
    expect(paths.filter((path) => path.startsWith('schema/member-types/'))).toEqual([])
    expect(sent.leftOut).toContain(MEMBER)

    const staged = await put(to, bytes, '?stage=true')
    expect(staged, JSON.stringify(staged.body)).toMatchObject({
      status: 200,
      body: { conflicts: [], leftOut: expect.arrayContaining([MEMBER]) },
    })
    expect(staged.body.notes?.find((n) => n.item === MEMBER)?.says).toMatch(BOTH[0][2])
    await to.ok('POST', `${WORKSPACES}/${staged.body.workspace}/publish`, { accept: ACCEPT })
    await closeChanges(to)
    expect(has(MOVED)).toBe(true)
    expect(has(MEMBER)).toBe(false)

    const now = await from.read<{ properties: unknown[] }>(`/document-type/${type}`)
    await from.ok('PUT', `/document-type/${type}`, {
      ...now,
      properties: [...now.properties, { ...property('later', 'Later'), sortOrder: 9 }],
    })
    await applied(to, await given(from, await last()))
    const there = await to.read<{ properties: Array<{ alias: string }> }>(`/document-type/${type}`)
    expect(there.properties.map((p) => p.alias)).toContain('later')
  })

  test('a change of a member type alone is taken as done, with nothing in it', async () => {
    const { from, to, last, has } = await pair()
    await setMemberType(from)
    const bytes = await given(from, await last())
    expect((await opened(bytes)).change.files).toEqual([])
    await takenAsDone(to, bytes, MEMBER)
    expect(has(MEMBER)).toBe(false)
  })

  for (const [what, path, why] of BOTH) {
    test(`one from 0.117.0 that carries a ${what} is taken without it`, async () => {
      const { from, to, move, last, has } = await pair()
      await move()
      const done = await applied(to, await asBefore(await given(from, await last()), path))
      expect(done.notes?.find((n) => n.item === path)?.says).toMatch(why)
      expect(has(MOVED)).toBe(true)
      expect(has(path)).toBe(false)
    })

    test(`one from 0.117.0 of a ${what} alone is taken as done`, async () => {
      const { from, to, move, last, has } = await pair()
      await move()
      const bytes = await asBefore(await given(from, await last()), path, { alone: true })
      await takenAsDone(to, bytes, path)
      expect(has(path)).toBe(false)
    })
  }

  test('the commands that bring a change say what was left out, and bring it once', async () => {
    const { from, to, move, last, has } = await pair()
    await move()
    await setMemberType(from)
    await last()
    const [here, there] = [asWorkSite(to), asWorkSite(from)]
    const said: string[] = []
    const io = { say: (line: string) => void said.push(line) } as unknown as Io
    const lacked = (await changesLacked(here, there)).changes
    expect(await bringChanges(io, here, there, lacked)).toMatchObject({
      conflicts: [],
      stopped: false,
    })
    expect(said.join('\n')).toContain(`"${MEMBER}" is a member type`)
    expect(has(MOVED)).toBe(true)
    expect((await changesLacked(here, there)).changes).toEqual([])
  })

  test('a change of another kind no change may carry is still refused whole', async () => {
    const { from, to, move, last, has } = await pair()
    await move()
    const bytes = await asBefore(await given(from, await last()), '../out.ts')
    expect(await put(to, bytes, '?stage=true')).toMatchObject({
      status: 400,
      body: { code: 'not-a-change' },
    })
    expect(has(MOVED)).toBe(false)
  })
})
