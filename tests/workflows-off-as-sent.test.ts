/** Story 1306: a workspace sent for approval as the workflows it waits on are turned off. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ApprovalRepository, readWorkflowsSwitch } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { meanwhile } from './support/stopped-at.ts'
import { API, closeSites, site, sitesUndamaged } from './support/waiting-workspaces.ts'

setDefaultTimeout(180_000)
afterEach(async () => {
  await sitesUndamaged()
  await closeSites()
})

const UNDECIDED = 'Accept or reject each workspace waiting for approval first: "Lunch".'

/** A workspace of a page of this type, sent once what waits on what is turned off is decided. */
async function offAsSent(typeAlias: string, which: string, body: Record<string, unknown> = {}) {
  const s = await site()
  const page = await s.page(typeAlias, 'Lunch')
  const workspace = await s.workspace('Lunch', [[page, 'Lunch changed']])
  const off = (more: Record<string, unknown> = {}) =>
    s.call(s.admin, 'POST', `${API}/approvals/switch${which}`, { on: false, ...body, ...more })
  const answer = await meanwhile('workflows:decided', () => s.send(workspace), off)
  const waiting = () => new ApprovalRepository(s.db).waitingPartsUnder('legalReview')
  return { s, page, workspace, off, status: answer.status, said: await answer.text(), waiting }
}

describe(`workflows turned off as a workspace is sent (${dialectUnderTest})`, () => {
  for (const [what, which, body] of [
    ['every workflow', '', { configuration: 'keep' }],
    ['one workflow', '/legalReview', {}],
  ] as const)
    test(`${what}: it is to be decided first, and nothing is turned off until it is`, async () => {
      const { s, page, workspace, off, status, said, waiting } = await offAsSent(
        'policy',
        which,
        body,
      )
      expect(status, said).toBe(409)
      expect((JSON.parse(said) as { message: string }).message).toBe(UNDECIDED)
      expect((await readWorkflowsSwitch(s.db)).on).toBe(true)
      expect(await waiting()).toHaveLength(1)
      await s.ok(await off({ accept: ['Lunch'] }))
      expect(await waiting()).toEqual([])
      expect((await s.request(workspace)).request).toBeNull()
      expect((await s.inMain(page)).body).toBe('Lunch changed')
    })

  test('another than it waits on: it is turned off, and the workspace still waits', async () => {
    const { s, page, workspace, status, said } = await offAsSent('notice', '/legalReview')
    expect(status, said).toBe(200)
    await s.approve(s.people.brand, workspace)
    expect((await s.inMain(page)).body).toBe('Lunch changed')
  })

  test('with their files removed: it is withdrawn, as when one is removed', async () => {
    const { s, workspace, status, said, waiting } = await offAsSent('policy', '', {
      configuration: 'remove',
    })
    expect(status, said).toBe(200)
    expect(await waiting()).toEqual([])
    const { request, past } = await s.request(workspace)
    expect(request).toBeNull()
    expect(past[0]?.state).toBe('withdrawn')
  })
})
