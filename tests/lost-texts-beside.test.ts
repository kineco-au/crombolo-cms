/**
 * Story 924: one workspace's lost text is nobody else's trouble. Lists, the job that publishes,
 * Main and a workspace beside it go on; the one that lost it is refused by the file's name.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import {
  ChangeRepository,
  fileHash,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { exportSite, extractTarball, installBundleContent } from '@crombolo/server'
import {
  requestInFullLines,
  type ShownRequestInFull,
} from '../packages/cli/src/support/workspace-requests.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { make, RELEASES, releaseCall, show } from './support/releases.ts'
import {
  API,
  another,
  closeSites,
  type Site,
  site,
  WORKSPACES,
} from './support/waiting-workspaces.ts'

afterEach(closeSites)

const VIEW = 'components/content-types/note.tsx'
const OTHER = 'components/content-types/notice.tsx'
const BEFORE = 'export default () => <main />\n'
const view = (words: string) => `export default () => <main>${words}</main>\n`
const LOST = 'components/content-types/note.tsx is lost'
const LOST_BASE = `The text ${VIEW} had when the workspace opened is lost`
const SIDES = ['now', 'base'] as const
type Side = (typeof SIDES)[number]
const said = (side: Side) => (side === 'now' ? LOST : LOST_BASE)

const REVIEW = `import { workflow } from '@crombolo/crombolo/schema'

export const filesReview = workflow({
  name: 'Files',
  appliesTo: { kinds: ['types'] },
  publishersMaySkip: true,
  scheduling: true,
  stages: [{ alias: 'brand', name: 'Files stage', approvers: ['brand'], sendBack: 'editor' }],
})
`
const HOUR = 3600_000
const inHours = (n: number) => new Date(Date.now() + n * HOUR)
const after = (at: Date) => new Date(at.getTime() + 1000)

const idOf = async (s: Site, key: string) =>
  Number((await new WorkspaceRepository(s.db).byKey(key))?.id)

/** An administrator's workspace with one file changed, and one page. */
async function holding(s: Site, name: string, path: string, page: string) {
  const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)
  const { key } = (await made.json()) as { key: string }
  await new WorkspaceFileRepository(s.db).write(await idOf(s, key), path, view(name), 'none')
  await s.ok(await s.edit(page, `${name} new`, key, s.admin))
  return key
}

/** Two workspaces, each with a file and a page of its own; the first is the one that will lose a text. */
async function two(options: { covered?: boolean; sqliteFile?: string; same?: boolean } = {}) {
  const { covered = true, same = false, ...rest } = options
  const s = await site({
    ...rest,
    ...(covered ? { files: { 'components/workflows/filesReview.ts': REVIEW } } : {}),
  })
  const [memo, news] = [await s.page('note', 'Memo'), await s.page('note', 'News')]
  const lost = await holding(s, 'Lost', VIEW, memo)
  const well = await holding(s, 'Well', same ? VIEW : OTHER, news)
  return { s, memo, news, lost, well }
}

/** Takes one side's text away: what the file's row names is nowhere. */
async function lose(s: Site, key: string, side: Side) {
  await s.db.q
    .updateTable('workspace_file')
    .set(side === 'now' ? { hash: fileHash('gone') } : { base_hash: fileHash('gone') })
    .where('workspace_id', '=', await idOf(s, key))
    .where('path', '=', VIEW)
    .execute()
}

const answer = async (response: Response) => ({
  status: response.status,
  text: await response.text(),
})
const get = async (s: Site, who: Harness, path: string) => answer(await s.call(who, 'GET', path))
const send = async (s: Site, key: string) => {
  const { findings } = await s.admin.json<{ findings: Array<{ id: string }> }>(
    `${WORKSPACES}/${key}/publish`,
  )
  return s.call(s.admin, 'POST', `${WORKSPACES}/${key}/send`, { accept: findings.map((f) => f.id) })
}
const schedule = async (s: Site, key: string, at: Date) => {
  const { findings } = await s.admin.json<{ findings: Array<{ id: string }> }>(
    `${WORKSPACES}/${key}/publish`,
  )
  return s.call(s.admin, 'POST', `${WORKSPACES}/${key}/publish`, {
    at: at.toISOString(),
    accept: findings.map((f) => f.id),
  })
}
const refusedByName = (got: { status: number; text: string }, side: Side) => {
  expect(got.status, got.text).toBe(409)
  expect(got.text).toContain(said(side))
}

const FOR_ALL = [
  WORKSPACES,
  `${WORKSPACES}/standing`,
  `${WORKSPACES}/save-choices?kind=library&item=x&workspaces=true`,
  `${API}/inbox`,
  RELEASES,
  `${API}/changes`,
  `${API}/live-site`,
  `${V1}/server/configuration`,
  `${V1}/user/current`,
]
const OF_ONE = [
  '',
  '/files',
  '/files?listed=true',
  '/marks',
  '/diff',
  '/diff?against=base',
  '/changes',
  '/request',
  '/publish',
  '/pages',
  '/links',
  '/now-live',
  '/errors',
]

describe(`beside a workspace whose file lost its text (${dialectUnderTest})`, () => {
  for (const side of SIDES) {
    test(`everyone's lists answer, the well one's rows as they were: ${side}`, async () => {
      const { s, lost, well } = await two()
      await s.ok(await send(s, lost), 201)
      await s.ok(await send(s, well), 201)
      const release = await make(s, s.admin, 'Launch', [lost, well])
      const rowOf = (text: string) =>
        (JSON.parse(text) as { items?: Array<{ key: string }> }).items?.find((w) => w.key === well)
      const seen = async () => {
        const out = new Map<string, string>()
        for (const [name, who] of [
          ['admin', s.admin],
          ['brand', s.people.brand],
          ['editor', s.people.editor],
        ] as const)
          for (const path of FOR_ALL) {
            const got = await get(s, who, path)
            out.set(`${name} ${path}`, `${got.status}`)
            if (path === WORKSPACES) out.set(`${name} row`, JSON.stringify(rowOf(got.text) ?? null))
          }
        for (const path of OF_ONE) {
          const got = await get(s, s.admin, `${WORKSPACES}/${well}${path}`)
          out.set(`well ${path}`, `${got.status} ${got.text.replace(/"ms":\d+/g, '')}`)
        }
        for (const path of ['approvals', 'inbox', 'workspaces', 'releases']) {
          const got = await answer(await s.remote(s.people.brand, 'GET', path))
          out.set(`remote ${path}`, `${got.status}`)
        }
        const shown = await get(s, s.admin, `${RELEASES}/${release.key}`)
        out.set('release', `${shown.status}`)
        return out
      }
      const before = await seen()
      await lose(s, lost, side)
      const now = await seen()
      for (const [what, had] of before) {
        if (!what.endsWith(' row') && !what.includes('/changes') && !what.startsWith('editor'))
          expect(had, what).toStartWith('20')
        expect(now.get(what), what).toBe(had)
      }

      const calm = ['/pages', '/publish', '/diff', '/diff?against=base', '/files', '/marks']
      for (const path of [...OF_ONE.filter((p) => !calm.includes(p)), ...calm]) {
        const got = await get(s, s.admin, `${WORKSPACES}/${lost}${path}`)
        expect(got.status, `${path}: ${got.text}`).toBe(200)
        // Its pages are drawn with the file itself: each says which it is.
        if (path === '/pages' && side === 'now') {
          expect(got.text).toContain(`"error":"The text of ${LOST}`)
          expect(got.text).not.toContain('"ok":true')
        }
      }
      // The back office as it starts in the lost one, and its trees.
      for (const path of [
        `${API}/live-site`,
        `${V1}/server/configuration`,
        `${API}/actions`,
        `${API}/routes`,
        `${API}/middleware`,
        `${V1}/language?skip=0&take=100`,
        `${V1}/tree/document/root?skip=0&take=100`,
        `${V1}/tree/document-type/root?skip=0&take=100`,
        `${V1}/tree/partial-view/root?skip=0&take=100`,
        `${V1}/tree/partial-view/children?parentPath=%2Fcontent-types&skip=0&take=100`,
      ]) {
        const got = await answer(await s.call(s.admin, 'GET', path, undefined, lost))
        // Read from every component, the lost one too.
        const reads = ['actions', 'routes', 'middleware'].some((l) => path === `${API}/${l}`)
        if (reads && side === 'now') refusedByName(got, side)
        else expect([200, 204], `${path}: ${got.text}`).toContain(got.status)
      }
      const checked = await answer(await s.call(s.admin, 'POST', `${WORKSPACES}/${lost}/check`, {}))
      expect(checked.status, checked.text).toBe(200)
      expect(checked.text).toContain(said(side))
      const marks = await get(s, s.admin, `${WORKSPACES}/${lost}/marks`)
      expect(marks.text).toContain(VIEW)
    }, 60_000)

    test(`the well one is sent, approved, updated from Main, linked and published: ${side}`, async () => {
      const { s, news, lost, well } = await two({ same: true })
      Object.assign(s.admin.server.config, { links: { maxDays: 30 } })
      await lose(s, lost, side)
      await s.ok(
        await s.call(
          s.admin,
          'PUT',
          `${V1}/partial-view/${encodeURIComponent('/content-types/notice.tsx')}`,
          { content: view('Main') },
        ),
      )
      await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${well}/update`, {}))
      await s.ok(await s.call(s.admin, 'GET', `${WORKSPACES}/${well}/links`))
      await s.ok(
        await s.call(s.admin, 'POST', `${WORKSPACES}/${well}/links`, { name: 'Look' }),
        201,
      )
      await s.ok(await send(s, well), 201)
      await s.approve(s.people.brand, well)
      expect((await new WorkspaceRepository(s.db).byKey(well))?.state).toBe('merged')
      expect((await s.inMain(news)).body).toBe('Well new')
    }, 60_000)

    test(`the job publishes the well one at its time and says why the other wasn't: ${side}`, async () => {
      const { s, news, lost, well } = await two({ covered: false })
      const at = inHours(2)
      for (const key of [lost, well]) await s.ok(await schedule(s, key, at))
      await lose(s, lost, side)
      // Looked at before its time, and a write to Main asked of every one scheduled.
      await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() - 60_000))
      expect((await s.viewOf(lost, s.admin)).goLive?.reason).toContain(said(side))
      expect((await s.viewOf(well, s.admin)).goLive?.reason).toBeNull()
      const run = await s.admin.server.runScheduledWorkspaces(after(at))
      expect(run.published).toEqual([well])
      expect((await s.inMain(news)).body).toBe('Well new')
      expect((await s.viewOf(lost, s.admin)).goLive).toMatchObject({
        state: 'not-published',
        reason: expect.stringContaining(said(side)),
      })
    }, 60_000)

    test(`two scheduled that change the same file: ${side}`, async () => {
      const { s, lost, well } = await two({ covered: false, same: true })
      await s.ok(await schedule(s, lost, inHours(2)))
      await lose(s, lost, side)
      const at = inHours(3)
      await s.ok(await schedule(s, well, at))
      await s.admin.server.runScheduledWorkspaces(after(inHours(2)))
      expect((await s.admin.server.runScheduledWorkspaces(after(at))).published).toEqual([well])
    }, 60_000)

    test(`a release with both is shown, and refused naming the file: ${side}`, async () => {
      const { s, lost, well } = await two({ covered: false })
      const { key } = await make(s, s.admin, 'Launch', [lost, well])
      await lose(s, lost, side)
      expect((await show(s, s.admin, key)).workspaces).toHaveLength(2)
      for (const body of [{}, { at: inHours(2).toISOString() }])
        refusedByName(
          await answer(await releaseCall(s, s.admin, 'POST', `${key}/publish`, body)),
          side,
        )
    }, 60_000)

    test(`Main is written, undone, renamed in, imported to and started: ${side}`, async () => {
      const { s, news, lost, well } = await two({ sqliteFile: 'site.sqlite' })
      const group = await s.ok(
        await s.call(s.admin, 'POST', `${V1}/member-group`, { name: 'Readers' }),
        201,
      )
      await s.ok(await send(s, lost), 201)
      const loose = await holding(s, 'Loose', VIEW, news)
      await lose(s, lost, side)
      await lose(s, loose, side)

      const wrote = async (content: string) =>
        s.ok(
          await s.call(
            s.admin,
            'PUT',
            `${V1}/partial-view/${encodeURIComponent('/content-types/note.tsx')}`,
            { content },
          ),
        )
      await wrote(view('Main'))
      const [made] = await new ChangeRepository(s.db).touching({ file: VIEW })
      await s.ok(await s.call(s.admin, 'POST', `${API}/changes/${made?.id}/revert`, {}))
      await s.ok(
        await s.call(
          s.admin,
          'PUT',
          `${V1}/member-group/${group.headers.get('umb-generated-resource')}`,
          { name: 'Subscribers' },
        ),
      )
      const out = join(s.root, 'site.tgz')
      await exportSite(s.db, s.admin.server.config, { out })
      await extractTarball(out, join(s.root, 'unpacked'))
      const installed = await installBundleContent(s.db, s.admin.server.config, {
        bundle: join(s.root, 'unpacked'),
        backupTaken: true,
        firstContent: true,
        skipWorkflows: true,
      })
      expect(installed.problems).toEqual([])
      const again = await another(s.root, join(s.root, 'site.sqlite'))
      expect((await again.call(WORKSPACES)).status).toBe(200)
      await s.ok(await s.call(s.admin, 'DELETE', `${WORKSPACES}/${loose}`), 204)
      expect((await s.viewOf(well, s.admin)).state).toBe('open')
    }, 60_000)

    test(`sending it is refused naming the file: ${side}`, async () => {
      const { s, lost } = await two()
      await lose(s, lost, side)
      refusedByName(await answer(await send(s, lost)), side)
    }, 60_000)

    test(`lost after it was sent, it opens in the review, can't be approved and is sent back: ${side}`, async () => {
      const { s, lost } = await two()
      await s.ok(await send(s, lost), 201)
      await lose(s, lost, side)
      const review = await get(s, s.people.brand, `${WORKSPACES}/${lost}/request`)
      expect(review.status, review.text).toBe(200)
      expect(review.text).toContain('note.tsx')
      const shown = await answer(
        await s.remote(s.people.brand, 'GET', `approvals/workspaces/${lost}`),
      )
      expect(shown.status, shown.text).toBe(200)
      const lines = requestInFullLines(JSON.parse(shown.text) as ShownRequestInFull)
      expect(lines.join('\n')).toContain(said(side))
      for (const body of [{}, { hold: true }])
        refusedByName(
          await answer(
            await s.remote(s.people.brand, 'POST', `approvals/workspaces/${lost}/approve`, body),
          ),
          side,
        )
      const back = await answer(
        await s.remote(s.people.brand, 'POST', `approvals/workspaces/${lost}/send-back`, {
          comment: 'The file is lost',
        }),
      )
      expect(back.status, back.text).toBe(200)
      expect((await s.viewOf(lost, s.admin)).sent).toBe(false)
    }, 60_000)
  }

  for (const side of SIDES)
    test(`lost once approved, its publish and its time are refused naming the file: ${side}`, async () => {
      const { s, lost } = await two()
      await s.ok(await send(s, lost), 201)
      await s.approve(s.people.brand, lost, { hold: true })
      const at = inHours(2)
      await s.ok(await schedule(s, lost, at))
      await lose(s, lost, side)
      expect((await s.admin.server.runScheduledWorkspaces(after(at))).published).toEqual([])
      expect((await s.viewOf(lost, s.admin)).goLive?.reason).toContain(said(side))
      await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${lost}/unschedule`, {}))
      for (const body of [{}, { at: inHours(3).toISOString() }])
        refusedByName(await answer(await s.merge(s.admin, lost, body)), side)
      await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${lost}/reopen`, {}))
      await s.ok(await s.call(s.admin, 'DELETE', `${WORKSPACES}/${lost}/changes`, { path: VIEW }))
    }, 60_000)

  test('a file made or deleted there is covered as it was', async () => {
    const { s, lost } = await two()
    const files = new WorkspaceFileRepository(s.db)
    const id = await idOf(s, lost)
    await files.write(id, 'components/shared/new.tsx', view('New'), 'none')
    await files.write(id, OTHER, null, 'none')
    await s.ok(await send(s, lost), 201)
    await s.db.q
      .updateTable('workspace_file')
      .set({ hash: fileHash('gone') })
      .where('workspace_id', '=', id)
      .where('path', '=', 'components/shared/new.tsx')
      .execute()
    await s.db.q
      .updateTable('workspace_file')
      .set({ base_hash: fileHash('gone') })
      .where('workspace_id', '=', id)
      .where('path', '=', OTHER)
      .execute()
    const shown = await answer(
      await s.remote(s.people.brand, 'GET', `approvals/workspaces/${lost}`),
    )
    expect(shown.status, shown.text).toBe(200)
    const { workspaceCoverage } = await import('@crombolo/server')
    const { previewWorkspaceMerge } = await import('@crombolo/content')
    const workspace = await new WorkspaceRepository(s.db).byKey(lost)
    if (!workspace) throw new Error('It is gone.')
    const { workflows, uncovered } = await workspaceCoverage(
      s.db,
      workspace,
      await previewWorkspaceMerge(s.db, undefined, workspace),
    )
    const does = Object.fromEntries(
      workflows.flatMap((w) => w.items.map((i) => [i.key, i.does] as const)),
    )
    expect(does).toMatchObject({
      'components/shared/new.tsx': ['make'],
      [OTHER]: ['delete'],
      [VIEW]: ['change'],
    })
    expect(uncovered.map((i) => i.kind)).toEqual(['page'])
    expect(BEFORE).not.toBe(view('New'))
  }, 60_000)
})
