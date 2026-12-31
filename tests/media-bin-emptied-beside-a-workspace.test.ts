/** Story 1132: emptying Main's media bin leaves what a workspace made in a folder it took out of it. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createMediaOperations, type MediaOperations, systemActor } from '@crombolo/content'
import { emptyBin } from '@crombolo/server/content-commands'
import { createMediaEventSink } from '../packages/server/src/content-events.ts'
import { dialectUnderTest } from './support/db.ts'
import { CHANGES, changesOf, picture, type SequenceSite } from './support/operation-site.ts'
import { using } from './support/placed-in-a-workspace.ts'

setDefaultTimeout(60_000)

const actor = systemActor('editor')
const fileOf = (s: SequenceSite, src: string) => join(s.h.server.config.siteDir as string, src)

const operationsOn = (s: SequenceSite, emptyBinChunk?: number) =>
  createMediaOperations({
    db: s.db,
    repository: { nodeState: s.h.server.schema.nodeState },
    events: createMediaEventSink({}),
    files: { remove: async (src) => rmSync(fileOf(s, src), { force: true }) },
    emptyBinChunk,
  })

type Then = () => Promise<unknown>
const byJob =
  (chunk?: number) =>
  async (s: SequenceSite, _: string, then: Then): Promise<void> => {
    const told: Array<[number, number]> = []
    const emptied = await operationsOn(s, chunk).emptyBin(actor, {
      inline: true,
      progress: async (done, total) => {
        if (told.push([done, total]) === 1) await then()
      },
    })
    expect(emptied).toEqual({ ok: true, deleted: 1, stays: 0 })
    const [done, total] = told.at(-1) as [number, number]
    expect(done).toBe(total)
  }
const byCommand =
  (permanently: boolean, chunk?: number) =>
  async (s: SequenceSite, key: string): Promise<void> => {
    const site = { db: s.db, media: async (): Promise<MediaOperations> => operationsOn(s, chunk) }
    const asked = { withSite: (run: (s: unknown) => unknown) => run(site), actor: () => actor }
    const items = [{ key, kind: 'media' as const }]
    expect(await emptyBin(asked as never, { items, permanently })).toMatchObject({ deleted: [key] })
  }

const WAYS: Record<string, (s: SequenceSite, key: string, then: Then) => Promise<void>> = {
  'by `crombolo recycle-bin empty --media`': byCommand(false),
  'by the same with `--permanently`': byCommand(true),
  'by the command, a part at a time': byCommand(false, 1),
  'by the job of a large bin': byJob(),
  'by the job, a part at a time': byJob(1),
}

type Trying = Parameters<Parameters<typeof using>[1]>[0]
/** The workspace that has the folder out of Main's bin, the folder, and one that is in it. */
interface Out {
  workspace: string
  item: string
  below: string
}

/** How a workspace comes to have a folder that is in Main's bin somewhere else (story 1150). */
const OUT: Record<string, (t: Trying) => Promise<Out>> = {
  'moved there before Main deleted it': async ({ s, main, there, here }) => {
    await there.move('item', 'target')
    await main.bin('item')
    return { workspace: here, ...s.keys }
  },
  'taken out of the bin there on 0.117.0': async ({ s, main, earlier, here }) => {
    await main.bin('item')
    await earlier.out('item', 'target')
    return { workspace: here, ...s.keys }
  },
  'brought back there by undoing its deletion': async ({ s, there, publish }) => {
    await there.bin('item')
    await publish()
    const change = (await changesOf(s))[0] as string
    const undone = await s.ok('POST', `${CHANGES}/${change}/revert`, { inWorkspace: true })
    const { undoWorkspace } = (await undone.json()) as { undoWorkspace: { key: string } }
    return { workspace: undoWorkspace.key, item: s.keys.item, below: s.keys.below }
  },
}

describe(`the media bin emptied beside a workspace (${dialectUnderTest}, story 1132)`, () => {
  for (const [out, taken] of Object.entries(OUT))
    describe(`a folder ${out}`, () => {
      for (const [way, empty] of Object.entries(WAYS))
        test(`${way}: what the workspace put in it is at its top level`, () =>
          using('media', async (t) => {
            const { s, isIn } = t
            const { workspace, item, below } = await taken(t)
            expect(await isIn(item)).toBe('bin')
            expect(await isIn(item, workspace)).not.toBe('bin')
            const folder = await s.make('media', 'Made', item, workspace)
            const inside = await picture(s, 'Inside', folder, workspace)
            const deeper = await picture(s, 'Deeper', below, workspace)
            const srcOf = async (key: string) => {
              const { values } = await s.read<{
                values: Array<{ alias: string; value: { src: string } }>
              }>(`/media/${key}`, workspace)
              return values.find(({ alias }) => alias === 'umbracoFile')?.value.src as string
            }
            const files = [await srcOf(inside), await srcOf(deeper)]
            let late: string | undefined

            await empty(s, item, async () => {
              if (way.endsWith('part at a time')) late = await picture(s, 'Late', item, workspace)
            })

            expect(await isIn(item)).toBe('gone')
            const tops = [folder, deeper, ...(late ? [late] : [])]
            for (const key of tops) expect(await isIn(key, workspace)).toBe('top')
            expect(await isIn(inside, workspace)).toBe(folder)
            const { items } = await s.read<{ items: Array<{ key: string; kind: string }> }>(
              `${s.workspaces}/${workspace}/changes`,
            )
            const lost = items.flatMap(({ key, kind }) => (kind === 'orphaned' ? key : []))
            expect(lost.sort()).toEqual(tops.sort())
            expect(files.map((src) => existsSync(fileOf(s, src)))).toEqual([true, true])
          }))
    })
})
