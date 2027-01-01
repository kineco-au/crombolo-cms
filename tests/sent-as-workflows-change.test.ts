/** Story 1306: a workspace is sent to the workflows there are as it is sent, whatever changes meanwhile. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { atStopPoints } from '@crombolo/core'
import { ApprovalRepository, readWorkflowsHeld, setWorkflowsToggle } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { meanwhile } from './support/stopped-at.ts'
import {
  closeSites,
  type Site,
  site,
  sitesUndamaged,
  WORKSPACES,
  workflow,
} from './support/waiting-workspaces.ts'

setDefaultTimeout(180_000)
afterEach(async () => {
  await sitesUndamaged()
  await closeSites()
})

const NOTES = 'components/workflows/noteReview.ts'
const notes = (group = 'legal') => workflow('noteReview', 'Notes', 'note', group)

const set = async (s: Site, edits: Record<string, string | null>) =>
  s.ok(await s.remote(s.admin, 'POST', 'definitions/edits', { edits }))

/**
 * A workspace of a note, and with `notice` of a page that Brand covers, sent with `change` made
 * once it is worked out who is asked.
 */
async function sentAs(
  { files = {}, notice = false }: { files?: Record<string, string>; notice?: boolean },
  change: (s: Site) => Promise<unknown>,
  body: Record<string, unknown> = {},
) {
  const s = await site({ files })
  const page = await s.page('note', 'Lunch')
  const pages: Array<[string, string]> = [[page, 'Lunch changed']]
  if (notice) pages.push([await s.page('notice', 'Sale'), 'Sale changed'])
  const workspace = await s.workspace('Lunch', pages)
  const sent = await meanwhile(
    'send:worked-out',
    () => change(s),
    () => s.call(s.people.editor, 'POST', `${WORKSPACES}/${workspace}/send`, body),
  )
  const said = (await sent.json()) as {
    state?: string
    detail?: string
    title?: string
    workflows?: Array<{ workflow: { name: string }; state: string }>
  }
  const waiting = (alias: string) => new ApprovalRepository(s.db).waitingPartsUnder(alias)
  return { s, page, workspace, status: sent.status, said, waiting }
}

const asked = (said: { workflows?: Array<{ workflow: { name: string }; state: string }> }) =>
  said.workflows?.map((w) => `${w.workflow.name} ${w.state}`).sort()

describe(`a workspace sent as the workflows change (${dialectUnderTest})`, () => {
  test('the one that covers it is removed: nothing waits, and it can be published', async () => {
    const { s, page, workspace, status, said, waiting } = await sentAs(
      { files: { [NOTES]: notes() } },
      (s) => set(s, { [NOTES]: null }),
    )
    expect(status, JSON.stringify(said)).toBe(409)
    expect(JSON.stringify(said)).toContain('No workflow covers this workspace: publish it instead.')
    expect(await waiting('noteReview')).toEqual([])
    expect((await s.request(workspace)).request).toBeNull()
    await s.ok(await s.merge(s.people.editor, workspace))
    expect((await s.inMain(page)).body).toBe('Lunch changed')
  })

  test('one of two is removed: the other is asked, and its approval publishes it', async () => {
    const { s, page, workspace, status, said, waiting } = await sentAs(
      { files: { [NOTES]: notes() }, notice: true },
      (s) => set(s, { [NOTES]: null }),
    )
    expect(status, JSON.stringify(said)).toBe(201)
    expect(asked(said)).toEqual(['Brand waiting'])
    expect(await waiting('noteReview')).toEqual([])
    await s.approve(s.people.brand, workspace)
    expect((await s.inMain(page)).body).toBe('Lunch changed')
  })

  test('one is added: it is asked too', async () => {
    const { s, page, workspace, status, said } = await sentAs({ notice: true }, (s) =>
      set(s, { [NOTES]: notes() }),
    )
    expect(status, JSON.stringify(said)).toBe(201)
    expect(asked(said)).toEqual(['Brand waiting', 'Notes waiting'])
    await s.approve(s.people.legal, workspace)
    expect((await s.inMain(page)).body).toBe('Lunch first')
    await s.approve(s.people.brand, workspace)
    expect((await s.inMain(page)).body).toBe('Lunch changed')
  })

  test('the one that covers it asks other people: they are asked', async () => {
    const { s, page, workspace, status, said } = await sentAs(
      { files: { [NOTES]: notes() } },
      (s) => set(s, { [NOTES]: notes('brand') }),
    )
    expect(status, JSON.stringify(said)).toBe(201)
    await s.approve(s.people.brand, workspace)
    expect((await s.inMain(page)).body).toBe('Lunch changed')
  })

  test('the one asked to be skipped is removed: the other is asked', async () => {
    const { s, page, workspace, status, said } = await sentAs(
      { files: { [NOTES]: notes() }, notice: true },
      (s) => set(s, { [NOTES]: null }),
      { skip: ['noteReview'] },
    )
    expect(status, JSON.stringify(said)).toBe(201)
    expect(asked(said)).toEqual(['Brand waiting'])
    await s.approve(s.people.brand, workspace)
    expect((await s.inMain(page)).body).toBe('Lunch changed')
  })

  test('another is added where the only one is skipped: it waits for that one', async () => {
    const { s, page, status, said } = await sentAs(
      { notice: true },
      (s) => set(s, { [NOTES]: notes() }),
      { skip: ['brandReview'] },
    )
    expect(status, JSON.stringify(said)).toBe(201)
    expect(asked(said)).toEqual(['Brand skipped', 'Notes waiting'])
    expect((await s.inMain(page)).body).toBe('Lunch first')
  })

  test('workflows are turned off for the site: nothing waits', async () => {
    const { workspace, s, status, said, waiting } = await sentAs(
      { files: { [NOTES]: notes() } },
      (s) => setWorkflowsToggle(s.db, false),
    )
    expect(status, JSON.stringify(said)).toBe(409)
    expect(await waiting('noteReview')).toEqual([])
    expect((await s.request(workspace)).request).toBeNull()
  })

  test('they change each time it is worked out: it is refused, and nothing waits', async () => {
    const s = await site({ files: { [NOTES]: notes() } })
    const workspace = await s.workspace('Lunch', [[await s.page('note', 'Lunch'), 'Lunch changed']])
    const outside = AsyncLocalStorage.snapshot()
    let round = 0
    const over = atStopPoints(async (at) => {
      if (at !== 'send:worked-out') return
      round++
      await outside(() => set(s, { [NOTES]: notes(round % 2 ? 'brand' : 'legal') }))
    })
    const sent = await s
      .call(s.people.editor, 'POST', `${WORKSPACES}/${workspace}/send`, {})
      .finally(over)
    expect(sent.status).toBe(409)
    expect(await sent.text()).toContain('The workflows are being changed. Try again in a moment.')
    expect(round).toBe(5)
    expect((await s.request(workspace)).request).toBeNull()
  })

  test('a removal waits for the transaction that has read them', async () => {
    const s = await site({ files: { [NOTES]: notes() } })
    const outside = AsyncLocalStorage.snapshot()
    const order: string[] = []
    let removed: Promise<unknown> = Promise.resolve()
    await s.db.transaction(async (tx) => {
      expect((await readWorkflowsHeld(tx)).map((w) => w.workflow.alias)).toContain('noteReview')
      removed = outside(() => set(s, { [NOTES]: null })).then(() => order.push('removed'))
      await Bun.sleep(1500)
      order.push('read')
    })
    await removed
    expect(order).toEqual(['read', 'removed'])
  })
})
