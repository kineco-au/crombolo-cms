/**
 * Story 1119: work that was undone is had back by undoing the undo, published as it is or made a
 * workspace to carry on in. The command line's way is in change-undo-cli.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { undo, undone } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

describe(`work had back after an undo (${dialectUnderTest}, story 1119)`, () => {
  let s: OperationsSite
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  const nameOf = async (key: string, workspace?: string) =>
    (await s.read<{ variants: Array<{ name: string }> }>(`/document/${key}`, workspace)).variants[0]
      ?.name
  /** A page renamed by a workspace, and the change that publishing it made. */
  const renamed = async () => {
    const was = s.fresh('Page')
    const key = await s.make('document', was)
    const here = await s.opened()
    const now = s.fresh('Renamed')
    await s.change('document', key, now, here)
    await s.publishing(here)
    const { items } = await s.read<{ items: Array<{ id: string }> }>(CHANGES)
    return { key, was, now, change: items[0]?.id as string }
  }

  test('undone, published, and that undone and published: the work is back', async () => {
    const { key, was, now, change } = await renamed()
    const { revertId } = await undone(s.h, change)
    expect(await nameOf(key)).toBe(was)
    const again = await undo(s.h, revertId)
    expect(await nameOf(key)).toBe(was)
    await publishedAsMade(s.h, again.change?.key as string)
    expect(await nameOf(key)).toBe(now)
  })

  test('the undo of the undo made a workspace, changed there and published', async () => {
    const { key, was, now, change } = await renamed()
    const { revertId } = await undone(s.h, change)
    const workspace = (await undo(s.h, revertId)).change?.key as string
    await s.ok('POST', `${WORKSPACES}/${workspace}/editable`)
    expect(await nameOf(key, workspace)).toBe(now)
    const more = s.fresh('Carried on')
    await s.change('document', key, more, workspace)
    expect(await nameOf(key)).toBe(was)
    await s.publishing(workspace)
    expect(await nameOf(key)).toBe(more)
  })

  test('an undo that waits is discarded, not undone', async () => {
    const { key, now, change } = await renamed()
    const waiting = (await undo(s.h, change)).change?.key as string
    for (const method of ['GET', 'POST']) {
      const answer = await s.send(
        method,
        `${CHANGES}/${waiting}/revert`,
        method === 'GET' ? undefined : {},
      )
      expect(answer.status).toBe(409)
      expect(await answer.text()).toContain('This is not published, so there is nothing to revert')
    }
    await s.ok('DELETE', `${WORKSPACES}/${waiting}`)
    expect(await nameOf(key)).toBe(now)
  })

  test('a client that asks for a workspace is refused, and nothing is undone', async () => {
    const { key, now, change } = await renamed()
    const before = (await s.read<{ total: number }>(CHANGES)).total
    const asked = await s.send('POST', `${CHANGES}/${change}/revert`, { toWorkspace: true })
    expect(asked.status).toBe(409)
    expect(await asked.text()).toContain('To have the work back, revert the revert.')
    expect((await s.send('GET', `${CHANGES}/${change}/revert?toWorkspace=true`)).status).toBe(409)
    expect(await nameOf(key)).toBe(now)
    expect((await s.read<{ total: number }>(CHANGES)).total).toBe(before)
  })
})
