/**
 * Story 1330: a workspace that has been published takes nothing more. Whatever is asked of it while
 * it is being published waits for that and is refused, with nothing written, recorded or sent; and
 * the publish ends whole. Each route that writes to one is tried here.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { atStopPoints } from '@crombolo/core'
import {
  ContentTypeRepository,
  namesWorkspace,
  namingWorkspaces,
  OF_WORKSPACES,
  WorkspaceRepository,
} from '@crombolo/data'
import { listRoutes } from '../packages/server/src/route-table.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'
import { stalledWaits } from './support/stalled-waits.ts'

setDefaultTimeout(120_000)

const API = `${BACKOFFICE}/crombolo/api`
const closing: Array<() => Promise<unknown> | unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const WORKFLOW = {
  'components/workflows/legal.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'
export const legal = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'first', name: 'First', approvers: ['admin'], sendBack: 'editor' }],
})
`,
}

const saved = (name: string) => ({
  values: [{ alias: 'title', culture: null, segment: null, value: name }],
  variants: [{ culture: null, segment: null, name }],
})

/** A workspace with a page it changed, Home, one it made, New, and a comment on Home. */
async function site() {
  const { h, close } = await contentSite({ links: { maxDays: 30 } }, WORKFLOW)
  closing.push(close)
  const { db } = h.server
  const type = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key
  const call = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (answer: Response) => {
    expect(answer.ok, await answer.clone().text()).toBe(true)
    return answer
  }
  const made = async (name: string, workspace?: string) =>
    (
      await ok(
        await call(
          'POST',
          `${V1}/document`,
          { documentType: { id: type }, parent: null, ...saved(name) },
          workspace,
        ),
      )
    ).headers.get('umb-generated-resource') as string
  const without = async (key: string) =>
    call('POST', `${API}/workspaces/${key}/without-approval`, { reason: 'Tried', accept: [] })
  const opened = async (name: string) =>
    (
      (await (await ok(await call('POST', `${API}/workspaces`, { name }))).json()) as {
        key: string
      }
    ).key
  const first = await opened('First')
  const home = await made('Home', first)
  await ok(await without(first))
  const key = await opened('Spring')
  await ok(await call('PUT', `${V1}/document/${home}`, saved('Changed'), key))
  const added = await made('New', key)
  await ok(await call('POST', `${API}/comments`, { page: home, text: 'Look at this' }, key))
  const titles = async () => {
    const out: Array<string | number | undefined> = []
    for (const page of [home, added]) {
      const answer = await call('GET', `${V1}/document/${page}`)
      out.push(
        answer.ok
          ? ((await answer.json()) as { variants: Array<{ name: string }> }).variants[0]?.name
          : answer.status,
      )
    }
    return out
  }
  /** Every row of what workspaces are and hold, and of what is recorded, told and sent on. */
  const rows = async () => {
    const out: string[] = []
    for (const table of [...OF_WORKSPACES, ...RECORDED])
      for (const row of await db.query(`SELECT * FROM ${table}`))
        out.push(`${table} ${JSON.stringify(row)}`)
    return out.sort()
  }
  return { h, db, call, ok, opened, made, type, key, home, added, without, titles, rows }
}

const RECORDED = [
  'audit_entry',
  'content_event',
  'content_transfer_run',
  'change_item',
  'content_notification',
  'webhook_delivery',
]

type Site = Awaited<ReturnType<typeof site>>
type Ask = (s: Site) => Promise<Response>
interface Case {
  /** What it needs first, in the workspace while it is open. */
  first?: (s: Site) => Promise<unknown>
  ask: Ask
  /** What it says in place of the usual. */
  says?: string
}

const PUBLISHED = 'This workspace was published already.'
const WRITERS = '44dc260e-b4d4-4dd9-9081-eec5598f1641'
const on = (s: Site, method: string, path: string, body?: unknown) =>
  s.call(method, `${API}/workspaces/${s.key}${path && `/${path}`}`, body)
const asks =
  (method: string, path: string, body?: (s: Site) => unknown): Ask =>
  (s) =>
    on(s, method, path, body?.(s))
const send: Ask = (s) => on(s, 'POST', 'send', { accept: [] })
const withApprover = async (s: Site) => void (await signInAsGroup(s.h, 'admin'))
let person = ''
const withPerson = async (s: Site) => {
  await signInAsGroup(s.h, 'writer')
  const row = await s.db.q
    .selectFrom('user_account')
    .select('key')
    .where('email', '=', 'writer@example.com')
    .executeTakeFirstOrThrow()
  person = String(row.key)
}

/** What is asked at each route that may write to one workspace. */
const ROUTES: Record<string, Case | Case[]> = {
  'DELETE :key': { ask: asks('DELETE', '') },
  'PATCH :key': [
    { ask: asks('PATCH', '', () => ({ name: 'Renamed' })) },
    { ask: asks('PATCH', '', () => ({ description: 'Described' })) },
    { ask: asks('PATCH', '', () => ({ colour: '#112233' })) },
    { ask: asks('PATCH', '', () => ({ visibility: 'members' })) },
  ],
  'POST :key/changes/update': {
    ask: asks('POST', 'changes/update', (s) => ({ page: s.home, keep: 'mine' })),
  },
  'POST :key/changes/copy': {
    first: async (s) => {
      other = await s.opened('Other')
    },
    ask: asks('POST', 'changes/copy', (s) => ({ page: s.home, to: other, move: true })),
  },
  'DELETE :key/changes/*member': [
    { ask: asks('DELETE', 'changes', (s) => ({ page: s.home })) },
    { ask: asks('DELETE', 'changes', (s) => ({ page: s.added })) },
    { ask: (s) => on(s, 'DELETE', `changes/${s.home}`) },
  ],
  'PUT :key/site-files': {
    ask: asks('PUT', 'site-files', () => ({ path: 'jobs/a.ts', text: 'export default 1\n' })),
  },
  'DELETE :key/site-files': { ask: asks('DELETE', 'site-files?path=lib/none.ts') },
  'PUT :key/public-files': { ask: asks('PUT', 'public-files?path=a.txt', () => 'text') },
  'DELETE :key/public-files': {
    first: async (s) => s.ok(await on(s, 'PUT', 'public-files?path=a.txt', 'text')),
    ask: asks('DELETE', 'public-files?path=a.txt'),
  },
  'POST :key/links': { ask: asks('POST', 'links', () => ({ days: 1 })) },
  'DELETE :key/links/*member': {
    first: async (s) => {
      const made = await on(s, 'POST', 'links', { days: 1 })
      link = made.ok ? ((await made.json()) as { id: number }).id : 1
    },
    ask: (s) => on(s, 'DELETE', `links/${link}`),
  },
  'POST :key/send-back': { ask: asks('POST', 'send-back', () => ({})) },
  'POST :key/send': { first: withApprover, ask: send },
  'POST :key/withdraw': {
    first: async (s) => {
      await withApprover(s)
      await s.ok(await send(s))
    },
    ask: asks('POST', 'withdraw'),
  },
  'POST :key/request-publish': { ask: asks('POST', 'request-publish', () => ({})) },
  'POST :key/decline': { ask: asks('POST', 'decline', () => ({ note: 'No' })) },
  'POST :key/unschedule': { ask: asks('POST', 'unschedule') },
  'POST :key/reopen': { ask: asks('POST', 'reopen') },
  'POST :key/without-approval': {
    ask: asks('POST', 'without-approval', () => ({ reason: 'Again', accept: [] })),
  },
  'POST :key/editable': { ask: asks('POST', 'editable') },
  'POST :key/update': { ask: asks('POST', 'update') },
  'POST :key/files/*member': {
    ask: asks('POST', 'files/resolve', () => ({ path: 'lib/a.ts', side: 'mine' })),
  },
  'POST :key/publish/*member': { ask: asks('POST', 'publish', () => ({ accept: [] })) },
  'POST :key/conflicts/*member': {
    ask: asks('POST', 'conflicts', (s) => ({ page: s.home, answers: { title: 'mine' } })),
  },
  'DELETE :key/pending/*member': { ask: asks('DELETE', 'pending/1') },
  'POST :key/members/*member': {
    first: withPerson,
    ask: asks('POST', 'members', () => ({ userKey: person })),
  },
  'DELETE :key/members/*member': {
    first: async (s) => {
      await withPerson(s)
      await s.ok(await on(s, 'POST', 'members', { userKey: person }))
    },
    ask: (s) => on(s, 'DELETE', `members/${person}`),
  },
  'POST :key/groups/*member': { ask: asks('POST', 'groups', () => ({ groupKey: WRITERS })) },
  'DELETE :key/groups/*member': {
    first: async (s) => s.ok(await on(s, 'POST', 'groups', { groupKey: WRITERS })),
    ask: (s) => on(s, 'DELETE', `groups/${WRITERS}`),
  },
}
let other = ''
let link = 0

/** The routes a published workspace still answers, or that write nothing of one, with why. */
const NOT_ASKED: Record<string, string> = {
  'PUT :key/link': 'asked by the other site of a linked one, which looks for itself',
  'DELETE :key/link': 'the other site, told that this was published, asks it after that',
  'DELETE :key/records': 'clears a person’s own temporary records, which are not the workspace’s',
  'POST :key/check': 'only reads',
  'POST :key/open': 'only reads',
  'POST :key/now-live': 'notes that a notice was read',
  'ANY :key/merge/*member': 'an earlier name, which only says the one now',
  'ANY :key/beneath/*member': 'only reads',
}

/** Those with no route of their own. */
const BESIDE: Record<string, Case> = {
  'saving a page it changed': {
    says: 'This workspace was published',
    ask: (s) => s.call('PUT', `${V1}/document/${s.home}`, saved('Later'), s.key),
  },
  'saving a page it made': {
    says: 'This workspace was published',
    ask: (s) => s.call('PUT', `${V1}/document/${s.added}`, saved('Later'), s.key),
  },
  'making a page': {
    says: 'This workspace was published',
    ask: (s) =>
      s.call(
        'POST',
        `${V1}/document`,
        { documentType: { id: s.type }, parent: null, ...saved('Later') },
        s.key,
      ),
  },
  'moving a page to the recycle bin': {
    says: 'This workspace was published',
    ask: (s) => s.call('PUT', `${V1}/document/${s.home}/move-to-recycle-bin`, undefined, s.key),
  },
  'commenting on a page': {
    ask: (s) => s.call('POST', `${API}/comments`, { page: s.home, text: 'Later' }, s.key),
  },
  'adding it to a release': {
    ask: (s) => s.call('POST', `${API}/releases`, { name: 'Spring', workspaces: [s.key] }),
    says: 'It was changed meanwhile: try again.',
  },
}

/**
 * The workspace published once the next request has read it as open: at once, or as the request
 * begins to write. Answers the rows as the publish left them, if it got there.
 */
function publishedAfterTheLook(s: Site, when: 'read' | 'write') {
  const outside = AsyncLocalStorage.snapshot()
  const { byKey } = WorkspaceRepository.prototype
  const { db } = s
  const [transaction, withLock] = [db.transaction, db.locks.withLock]
  let looked = false
  let published: Promise<{ status: number; rows: string[] }> | undefined
  const publish = async () => {
    if (published) return
    published = outside(async () => {
      const { status } = await s.without(s.key)
      return { status, rows: await s.rows() }
    })
    await published
  }
  WorkspaceRepository.prototype.byKey = async function (this: WorkspaceRepository, key) {
    const found = await byKey.call(this, key)
    if (found?.key === s.key && !looked) {
      looked = true
      if (when === 'read') await publish()
    }
    return found
  }
  if (when === 'write') {
    db.transaction = async (fn) => {
      if (looked) await publish()
      return transaction.call(db, fn) as never
    }
    db.locks.withLock = async (id, fn) => {
      if (looked) await publish()
      return withLock.call(db.locks, id, fn) as never
    }
  }
  const over = () => {
    WorkspaceRepository.prototype.byKey = byKey
    db.transaction = transaction
    db.locks.withLock = withLock
  }
  closing.push(over)
  return async () => {
    over()
    expect(looked, 'the workspace was never looked at').toBe(true)
    const left = await published
    if (left) expect(left.status).toBe(200)
    return left?.rows
  }
}

const LIVE = ['Changed', 'New']

describe(`a workspace published while something is asked of it (${dialectUnderTest}, story 1330)`, () => {
  const all = [...Object.entries(ROUTES), ...Object.entries(BESIDE)].flatMap(([name, one]) =>
    [one].flat().map((each, at) => [at === 0 ? name : `${name}, ${at + 1}`, each] as const),
  )
  for (const when of ['read', 'write'] as const)
    for (const [name, { first, ask, says }] of all)
      test(`${name} is refused and writes nothing, published before its ${when === 'read' ? 'next look' : 'first write'}`, async () => {
        const s = await site()
        await first?.(s)
        const before = when === 'write' ? await s.rows() : []
        const after = publishedAfterTheLook(s, when)
        const answer = await ask(s)
        const published = await after()
        const text = await answer.text()
        expect(await s.rows()).toEqual(published ?? before)
        if (!published) {
          expect(answer.status, text).toBeGreaterThanOrEqual(400)
          return
        }
        expect(answer.status, text).toBe(409)
        expect(
          [PUBLISHED, says].some((words) => words && text.includes(words)),
          text,
        ).toBe(true)
        expect(await s.titles()).toEqual(LIVE)
      })
})

describe(`asked while a workspace is half published (${dialectUnderTest}, story 1330)`, () => {
  const HALFWAY = [
    ['DELETE :key', ROUTES['DELETE :key']],
    ['DELETE :key/changes', [ROUTES['DELETE :key/changes/*member']].flat()[0]],
    ['POST :key/send', ROUTES['POST :key/send']],
    ['a save', BESIDE['saving a page it changed']],
  ] as Array<[string, Case]>
  for (const [name, { first, ask }] of HALFWAY)
    test(`${name} waits for it and is refused, and the publish ends whole`, async () => {
      const s = await site()
      await first?.(s)
      const outside = AsyncLocalStorage.snapshot()
      let asked: Promise<Response> | undefined
      closing.push(
        atStopPoints(async (at) => {
          if (at !== 'publish:all-written' || asked) return
          asked = outside(() => ask(s))
          // Long enough to have read what it goes by where nothing holds it.
          await Bun.sleep(700)
        }),
      )
      const published = await s.without(s.key)
      expect(published.status, await published.clone().text()).toBe(200)
      const answer = (await asked) as Response
      const text = await answer.text()
      expect(answer.status, text).toBe(409)
      expect(text).toContain('This workspace was published')
      expect(await s.titles()).toEqual(LIVE)
      expect((await new WorkspaceRepository(s.db).byKey(s.key))?.state).toBe('merged')
    })
})

const BUSY = 'Someone else is changing this content right now. Try again in a moment.'

describe(`a publish that outlasts the wait (${dialectUnderTest}, story 1330)`, () => {
  const WAITING = [
    ['a save', BESIDE['saving a page it changed']],
    ['DELETE :key', ROUTES['DELETE :key']],
    ['PATCH :key', [ROUTES['PATCH :key']].flat()[0]],
  ] as Array<[string, Case]>
  for (const [name, { ask }] of WAITING)
    test(`${name} is answered busy, and once asked again is refused`, async () => {
      const before = Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS
      Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS = '0.5'
      const s = await site().finally(() => {
        if (before === undefined) delete Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS
        else Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS = before
      })
      const outside = AsyncLocalStorage.snapshot()
      let busy: Response | undefined
      closing.push(
        atStopPoints(async (at) => {
          if (at !== 'publish:all-written' || busy) return
          busy = await outside(() => ask(s))
        }),
      )
      expect((await s.without(s.key)).status).toBe(200)
      // The publish is held for longer than the wait on purpose.
      stalledWaits()
      const text = await (busy as Response).text()
      expect(busy?.status, text).toBe(503)
      expect(text).toContain(BUSY)
      expect(busy?.headers.get('retry-after')).toBe('2')
      const again = await ask(s)
      expect(again.status).toBe(409)
      expect(await again.text()).toContain('This workspace was published')
      expect(await s.titles()).toEqual(LIVE)
    })
})

test.skipIf(dialectUnderTest !== 'postgres')(
  'two people write to one workspace side by side, and a publish waits for both',
  async () => {
    const s = await site()
    const id = (await new WorkspaceRepository(s.db).byKey(s.key))?.id as number
    const wrote = Promise.withResolvers<void>()
    const goOn = Promise.withResolvers<void>()
    const ended: string[] = []
    const first = namingWorkspaces(() =>
      s.db.transaction(async (tx) => {
        namesWorkspace(id)
        await tx.q
          .updateTable('workspace_document')
          .set({ workspace_id: id })
          .where('workspace_id', '=', -1)
          .execute()
        wrote.resolve()
        await goOn.promise
        ended.push('the first')
      }),
    )
    await wrote.promise
    const second = await s.call('PUT', `${V1}/document/${s.home}`, saved('Beside'), s.key)
    expect(second.status, await second.clone().text()).toBe(200)
    expect((await on(s, 'PATCH', '', { description: 'Beside' })).status).toBe(200)
    expect(ended).toEqual([])
    const published = s.without(s.key).then(({ status }) => {
      ended.push('the publish')
      return status
    })
    await Bun.sleep(500)
    expect(ended).toEqual([])
    goOn.resolve()
    await first
    expect(await published).toBe(200)
    expect(ended).toEqual(['the first', 'the publish'])
    expect(await s.titles()).toEqual(['Beside', 'New'])
  },
)

test('each route that may write to a workspace is tried, or says why not', async () => {
  const s = await site()
  const METHODS: Record<string, string[]> = {}
  for (const name of [...Object.keys(ROUTES), ...Object.keys(NOT_ASKED)]) {
    const [method, path] = name.split(' ') as [string, string]
    METHODS[path] = [...(METHODS[path] ?? []), method]
  }
  const missing = listRoutes(s.h.server.pluginApiRoutes, 'api')
    .filter(({ method, path }) => method !== 'GET' && /(^|\/)workspaces\/:key(\/|$)/.test(path))
    .map(({ method, path }) => ({ method, path: path.replace(/^.*?workspaces\//, '') }))
    .filter(({ method, path }) =>
      method === '*' ? !METHODS[path] : !METHODS[path]?.includes(method),
    )
  expect(missing).toEqual([])
  expect(Object.keys(METHODS).length).toBeGreaterThan(20)
})
