/** Story 1084: an undo of what is in the recycle bin since, or goes back there. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { type Run, step } from './support/operation-pairs.ts'
import { closedText, stateOf } from './support/operation-rules.ts'
import { closeChanges, picture, type SequenceSite, sequenceSite } from './support/operation-site.ts'
import { takenOut } from './support/out-of-the-bin.ts'
import { undone as published, publishedAs } from './support/undone.ts'
import { API } from './support/waiting-workspaces.ts'

setDefaultTimeout(20_000)

let s: SequenceSite
afterEach(() => s?.close().catch(() => {}))
const begun = async (): Promise<Run> => {
  s = await sequenceSite('pages')
  const start = await stateOf(s)
  return { s, faults: [], steps: [], closed: closedText(start), began: start }
}
const main = { kind: 'document', inWorkspace: false } as const
const there = { kind: 'document', inWorkspace: true } as const

/** Deep changed, what it is in binned, and the first undone: what the undo says it leaves. */
async function undone(operation: 'unpublish' | 'change') {
  const run = await begun()
  const { change } = await step(run, { ...main, operation, key: s.keys.deep })
  await step(run, { ...main, operation: 'bin', key: s.keys.below })
  const revert = `${API}/changes/${change}/revert`
  const asked = await s.h.json<{ left: string[] }>(revert)
  const answer = await s.h.post(revert, {})
  const { left, message } = (await answer.json()) as { left?: string[]; message?: string }
  return { asked: asked.left, status: answer.status, ...(answer.ok ? { left } : { message }) }
}

describe(`an undo beside the recycle bin (${dialectUnderTest}, story 1084)`, () => {
  test('says that a page taken down isn’t live again, and is refused where that is all it did', async () => {
    const says = 'Not live again, as it is in the recycle bin: "Deep". Publish it once it is out.'
    expect(await undone('unpublish')).toEqual({
      asked: [says],
      status: 409,
      message: `Nothing it changed is left to revert. ${says}`,
    })
  })

  test('says it beside what is left to revert, where the change did something else too', async () => {
    await begun()
    const { deep, below, spare } = s.keys
    const was = (await stateOf(s)).get(spare as string)?.live?.name
    const here = await s.opened()
    await s.ok('PUT', `/document/${deep}/unpublish`, { cultures: null }, here)
    await s.change('document', spare as string, 'Changed', here)
    await s.publishing(here)
    const change = await publishedAs(s.h, here)
    await s.ok('PUT', `/document/${below}/move-to-recycle-bin`)
    const { left } = await published(s.h, change)
    expect(left).toEqual([
      'Not live again, as it is in the recycle bin: "Deep". Publish it once it is out.',
    ])
    const now = await stateOf(s)
    expect(now.get(spare as string)?.live?.name).toBe(was as string)
    expect(now.get(deep as string)).toMatchObject({ binned: true, live: null })
  })

  test('says it too of one that was live with another text', async () => {
    const says =
      'Not live again, as it is in the recycle bin: "Changed 1". Publish it once it is out.'
    expect(await undone('change')).toEqual({ asked: [says], status: 200, left: [says] })
  })

  test('and its text is back once that is published', async () => {
    const run = await begun()
    const { deep, below } = s.keys
    const was = (await stateOf(s)).get(deep)
    const { change } = await step(run, { ...main, operation: 'change', key: deep })
    await step(run, { ...main, operation: 'bin', key: below })
    await published(s.h, change as string)
    expect((await stateOf(s)).get(deep)).toMatchObject({
      name: was?.name,
      title: was?.title,
      binned: true,
      live: null,
    })
  })

  test('leaves what was moved into it where Main has it, as before it was taken out', async () => {
    const run = await begun()
    const { deep, target } = s.keys
    run.workspace = await s.opened('Here')
    await step(run, { ...there, operation: 'move', key: deep })
    await step(run, { ...main, operation: 'bin', key: target })
    const before = (await stateOf(s, run.workspace)).get(deep)
    expect(before).toMatchObject({ parent: s.keys.below, binned: false })
    // As a workspace of 0.117.0 took it out.
    await takenOut(s.h.server.db, 'document', target as string, null, run.workspace)
    expect((await stateOf(s, run.workspace)).get(deep)).toMatchObject({
      parent: target,
      binned: false,
    })
    await step(run, { ...there, operation: 'undo', key: target })
    expect((await stateOf(s, run.workspace)).get(deep)).toEqual(before)
    expect(run.faults).toEqual([])
  })

  test('is refused where it would bring back a file deleted since with what it was put in', async () => {
    s = await sequenceSite('media')
    const keyOf = (name: string) => [...s.labels].find(([, label]) => label === name)?.[0]
    const item = keyOf('Item') as string
    let src = ''
    const served = async () =>
      (await s.h.server.fetch(new Request(`http://localhost${src}`))).status
    const binned = async () => {
      await s.ok('PUT', `/media/${item}/move-to-recycle-bin`)
      await closeChanges(s)
      return (await s.read<{ items: Array<{ id: string }> }>(`${API}/changes?take=1`)).items[0]?.id
    }
    await closeChanges(s)
    const first = await binned()
    await s.ok('PUT', `/recycle-bin/media/${item}/restore`, { target: null })
    await closeChanges(s)
    const added = await picture(s, 'Added', item)
    await closeChanges(s)
    src = (await stateOf(s)).get(added)?.file?.split(' ')[0] as string
    expect(await served()).toBe(200)
    await binned()
    expect(await served()).toBe(404)
    const answer = await s.h.post(`${API}/changes/${first}/revert`, {})
    expect([answer.status, await answer.text()]).toEqual([
      409,
      expect.stringContaining(
        'Something changed later touches the same things; revert that first.',
      ),
    ])
    expect(await served()).toBe(404)
  })
})
