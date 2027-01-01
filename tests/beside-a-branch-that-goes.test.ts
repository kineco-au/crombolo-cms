/** Story 1087: rows of `docs/places.md` that nothing held: what one workspace bins, beside what another published since. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { stateOf } from './support/operation-rules.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { undo } from './support/undone.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const SAY = Bun.env.CROMBOLO_PAIRS === 'say'
let s: OperationsSite
afterEach(async () => {
  try {
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
})

const newest = async () =>
  (
    await s.read<{ items: Array<{ id: string }> }>(
      `${BACKOFFICE}/crombolo/api/changes?skip=0&take=1`,
    )
  ).items[0]?.id as string

for (const kind of ['document', 'media'] as const) {
  const places = async (keys: Record<string, string>) => {
    const nodes = new NodeRepository(s.db)
    const named = new Map(Object.entries(keys).map(([name, key]) => [key, name]))
    const out: Record<string, string> = {}
    for (const [name, key] of Object.entries(keys)) {
      const node = await nodes.byKey(key)
      const above = node && node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
      out[name] = node
        ? `${node.trashed ? 'bin' : 'out'}: ${above ? named.get(above.key) : 'the top'}`
        : 'gone'
    }
    return out
  }
  const act = (key: string, what: string, body: unknown, workspace: string) =>
    s.ok('PUT', `/${kind}/${key}/${what}`, body, workspace)
  const bin = (key: string, workspace: string) =>
    act(key, 'move-to-recycle-bin', undefined, workspace)
  const move = (key: string, to: string | null, workspace: string) =>
    act(key, 'move', { target: to && { id: to } }, workspace)
  /** Above holds Item, which holds Below; Other is beside Above. */
  const branch = async () => {
    s = await operationsSite()
    const Above = await s.make(kind, 'Above')
    const Item = await s.make(kind, 'Item', Above)
    const Below = await s.make(kind, 'Below', Item)
    const Other = await s.make(kind, 'Other')
    return { Above, Item, Below, Other }
  }
  const byAnother = async (act: (workspace: string) => Promise<unknown>) => {
    const other = await s.opened('Another')
    await act(other)
    await s.publishing(other)
  }
  const publish = async (workspace: string) => {
    const answer = await s.send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: ACCEPT })
    const said = await answer.text()
    if (SAY) console.log(`SAID ${kind} ${answer.status} ${said}`)
    return { status: answer.status, said }
  }

  describe(`${kind}: binned by one, beside what another published since (${dialectUnderTest})`, () => {
    for (const how of ['binned', 'deleted'] as const)
      test(`what the other moved out of what is ${how} stays where it went`, async () => {
        const keys = await branch()
        const goes = await s.opened('Goes')
        if (how === 'binned') await bin(keys.Item, goes)
        else await s.ok('DELETE', `/${kind}/${keys.Item}`, undefined, goes)
        await byAnother((other) => move(keys.Below, keys.Other, other))
        expect((await publish(goes)).status).toBe(200)
        expect(await places(keys)).toEqual({
          Above: 'out: the top',
          Item: how === 'binned' ? 'bin: the top' : 'gone',
          Below: 'out: Other',
          Other: 'out: the top',
        })
      })

    test('moved by one and changed by the other, both are there, whichever is first', async () => {
      const keys = await branch()
      const [moves, changes] = [await s.opened('Moves'), await s.opened('Changes')]
      await move(keys.Item, keys.Other, moves)
      await s.change(kind, keys.Item, 'New', changes)
      await s.change(kind, keys.Below, 'New below', moves)
      await move(keys.Below, keys.Other, changes)
      await s.publishing(moves)
      await s.publishing(changes)
      expect(await places(keys)).toMatchObject({ Item: 'out: Other', Below: 'out: Other' })
      const now = await stateOf(s)
      expect([now.get(keys.Item)?.name, now.get(keys.Below)?.name]).toEqual(['New', 'New below'])
    })
  })

  describe(`${kind}: a change that waits, beside what another published since (${dialectUnderTest})`, () => {
    /** Item restored, and the undo of that waiting. */
    const waiting = async () => {
      const keys = await branch()
      await byAnother((other) => bin(keys.Item, other))
      await s.ok('PUT', `/recycle-bin/${kind}/${keys.Item}/restore`, {
        target: { id: keys.Above },
      })
      const { change } = await undo(s.h, await newest())
      return { keys, undoing: change?.key as string }
    }

    test('an undo that bins it leaves what was moved out of it where it went', async () => {
      const { keys, undoing } = await waiting()
      await byAnother((other) => move(keys.Below, keys.Other, other))
      expect((await publish(undoing)).status).toBe(200)
      expect(await places(keys)).toMatchObject({ Item: 'bin: the top', Below: 'out: Other' })
    })

    test('an undo that bins it leaves what was binned out of it in the bin by itself', async () => {
      const { keys, undoing } = await waiting()
      await byAnother((other) => bin(keys.Below, other))
      expect((await publish(undoing)).status).toBe(200)
      expect(await places(keys)).toMatchObject({ Item: 'bin: the top', Below: 'bin: the top' })
    })

    test('an undo that bins it asks again where something was put in it', async () => {
      const { keys, undoing } = await waiting()
      const at = `${WORKSPACES}/${undoing}/publish`
      const { toAccept } = await s.read<{ toAccept: Array<{ accept: string }> }>(at)
      const agreed = toAccept.map(({ accept }) => accept)
      if (SAY) console.log(`SAID ${kind} to accept ${JSON.stringify(toAccept)}`)
      await byAnother((other) => move(keys.Other, keys.Item, other))
      const asked = await s.send('POST', at, { accept: agreed })
      const said = await asked.text()
      if (SAY) console.log(`SAID ${kind} ${asked.status} ${said}`)
      expect(asked.status).toBe(409)
      expect(said).toContain('Item')
      expect((await publish(undoing)).status).toBe(200)
      expect(await places(keys)).toMatchObject({ Item: 'bin: the top', Other: 'bin: Item' })
    })

    test('an undo that bins it is refused where it was changed', async () => {
      const { keys, undoing } = await waiting()
      await byAnother((other) => s.change(kind, keys.Item, 'New', other))
      const { status, said } = await publish(undoing)
      expect(status).toBe(409)
      expect(said).toContain('was changed in Main since')
      expect(await places(keys)).toMatchObject({ Item: 'out: Above', Below: 'out: Item' })
    })

    test('an undo that puts it back is refused where what it was in was binned', async () => {
      const keys = await branch()
      await byAnother((other) => bin(keys.Item, other))
      const { change } = await undo(s.h, await newest())
      await byAnother((other) => bin(keys.Above, other))
      const { status, said } = await publish(change?.key as string)
      expect(status).toBe(409)
      expect(said).toContain('Item')
      expect(await places(keys)).toMatchObject({ Above: 'bin: the top', Item: 'bin: the top' })
    })
  })
}
