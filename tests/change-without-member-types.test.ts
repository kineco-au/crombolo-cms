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
import { packChange, unpackChange } from '../packages/server/src/remote-changes.ts'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, ORIGIN } from './support/harness.ts'
import { changesOf, closeChanges } from './support/operation-site.ts'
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
async function asBefore(bytes: Uint8Array, path: string, text: string) {
  const { change, media } = await opened(bytes)
  const { leftOut: _, ...rest } = change
  const file = {
    path,
    kind: 'schema',
    class: 'schema',
    before: null,
    after: text,
    lastChange: null,
  }
  return packChange({ ...rest, files: [...rest.files, file] } as ChangeBundle, media)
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
  const from = await operationsSite({ writesMain: '1119' })
  sites.push(from)
  const to = await beside(() => operationsSite({ writesMain: '1119' }))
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
const setWorkflow = (s: OperationsSite) =>
  s.ok('PUT', '/crombolo/crombolo/api/approvals/workflows/legal', {
    workflow: {
      alias: 'legal',
      name: 'Legal review',
      appliesTo: { branches: [], contentTypes: ['kept'] },
      publishersMaySkip: false,
      selfApproval: 'allowed',
      comments: 'optional',
      unpublish: true,
      onChange: 'keep',
      stages: [
        {
          alias: 'review',
          name: 'Review',
          approvers: ['admin'],
          required: 'one',
          next: [],
          sendBack: 'editor',
          position: { x: 0, y: 0 },
        },
      ],
    },
  })

const BOTH = [
  ['member type', MEMBER, setMemberType, /is a member type, which is the site's own setting/],
  ['workflow', WORKFLOW, setWorkflow, /is a workflow, and workflows are set in Main/],
] as const

describe(`a change without what is set in Main alone (${dialectUnderTest}, story 1204)`, () => {
  for (const [what, path, set, why] of BOTH) {
    test(`a type moved beside a ${what} arrives, and the ${what} is named as left out`, async () => {
      const { from, to, type, move, last, has } = await pair()
      await move()
      await set(from)
      const change = await last()
      const bytes = await given(from, change)
      const { change: sent } = await opened(bytes)
      expect(sent.files.map((f) => f.path)).toContain(MOVED)
      expect(sent.files.map((f) => f.path)).not.toContain(path)
      expect(sent.leftOut).toEqual([path])

      const staged = await put(to, bytes, '?stage=true')
      expect(staged, JSON.stringify(staged.body)).toMatchObject({
        status: 200,
        body: { conflicts: [] },
      })
      const note = staged.body.notes?.find((n) => n.item === path)
      expect(note?.says).toMatch(why)
      await to.ok('POST', `${WORKSPACES}/${staged.body.workspace}/publish`, { accept: ACCEPT })
      await closeChanges(to)
      expect(has(MOVED)).toBe(true)
      expect(has(path)).toBe(false)

      const now = await from.read<{ properties: unknown[] }>(`/document-type/${type}`)
      await from.ok('PUT', `/document-type/${type}`, {
        ...now,
        properties: [...now.properties, { ...property('later', 'Later'), sortOrder: 9 }],
      })
      await applied(to, await given(from, await last()))
      const there = await to.read<{ properties: Array<{ alias: string }> }>(
        `/document-type/${type}`,
      )
      expect(there.properties.map((p) => p.alias)).toContain('later')
    })

    test(`a change of a ${what} alone is taken as done, with nothing in it`, async () => {
      const { from, to, last, has } = await pair()
      await set(from)
      const change = await last()
      const bytes = await given(from, change)
      const { key } = (await opened(bytes)).change
      const before = (await to.read<{ items: unknown[] }>(WORKSPACES)).items.length
      const checked = await put(to, bytes, '?check=true')
      expect(checked).toMatchObject({ status: 200, body: { nothingToDo: true, conflicts: [] } })
      const staged = await put(to, bytes, '?stage=true')
      expect(staged, JSON.stringify(staged.body)).toMatchObject({
        status: 200,
        body: { workspace: null, nothingToDo: true, conflicts: [], notes: [{ item: path }] },
      })
      expect((await to.read<{ items: unknown[] }>(WORKSPACES)).items).toHaveLength(before)
      expect(await new ChangeRepository(to.db).held([key])).toEqual(new Set([key]))
      expect(has(path)).toBe(false)
    })

    test(`one from 0.117.0 that carries a ${what} is taken without it`, async () => {
      const { from, to, move, last, has } = await pair()
      await move()
      const bytes = await asBefore(await given(from, await last()), path, 'export const x = 1\n')
      const done = await applied(to, bytes)
      expect(done.notes?.map((n) => n.item)).toContain(path)
      expect(has(MOVED)).toBe(true)
      expect(has(path)).toBe(false)
    })
  }

  test('the commands that bring a change say what was left out, and bring it once', async () => {
    const { from, to, move, last, has } = await pair()
    await move()
    await setMemberType(from)
    await last()
    await setWorkflow(from)
    await last()
    const [here, there] = [asWorkSite(to), asWorkSite(from)]
    const said: string[] = []
    const io = { say: (line: string) => void said.push(line) } as unknown as Io
    const lacked = (await changesLacked(here, there)).changes
    expect(await bringChanges(io, here, there, lacked)).toMatchObject({
      conflicts: [],
      stopped: false,
    })
    for (const path of [MEMBER, WORKFLOW]) expect(said.join('\n')).toContain(`"${path}" is a`)
    expect(has(MOVED)).toBe(true)
    expect((await changesLacked(here, there)).changes).toEqual([])
  })

  test('a change of another kind no change may carry is still refused whole', async () => {
    const { from, to, move, last, has } = await pair()
    await move()
    const bytes = await asBefore(await given(from, await last()), '../out.ts', 'x')
    expect(await put(to, bytes, '?stage=true')).toMatchObject({
      status: 400,
      body: { code: 'not-a-change' },
    })
    expect(has(MOVED)).toBe(false)
  })
})
