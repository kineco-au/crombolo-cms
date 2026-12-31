/** Story 1132: emptying Main's media bin leaves what a workspace made in a folder it took out of it. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createMediaOperations, type MediaOperations, systemActor } from '@crombolo/content'
import { emptyBin } from '@crombolo/server/content-commands'
import { createMediaEventSink } from '../packages/server/src/content-events.ts'
import { dialectUnderTest } from './support/db.ts'
import { picture, type SequenceSite } from './support/operation-site.ts'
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

describe(`the media bin emptied beside a workspace (${dialectUnderTest}, story 1132)`, () => {
  for (const [way, empty] of Object.entries(WAYS))
    test(`${way}: what the workspace put in a folder it took out is at its top level`, () =>
      using('media', async ({ s, main, there, here, isIn, changes }) => {
        await main.bin('item')
        await there.move('item', 'target')
        const folder = await there.make('Made', 'item')
        const inside = await picture(s, 'Inside', folder, here)
        const deeper = await picture(s, 'Deeper', s.keys.below, here)
        const srcOf = async (key: string) => {
          const { values } = await s.read<{
            values: Array<{ alias: string; value: { src: string } }>
          }>(`/media/${key}`, here)
          return values.find(({ alias }) => alias === 'umbracoFile')?.value.src as string
        }
        const files = [await srcOf(inside), await srcOf(deeper)]
        let late: string | undefined

        await empty(s, s.keys.item, async () => {
          if (way.endsWith('part at a time')) late = await picture(s, 'Late', s.keys.item, here)
        })

        expect(await isIn('item')).toBe('gone')
        const tops = [folder, deeper, ...(late ? [late] : [])]
        for (const key of tops) expect(await isIn(key, here)).toBe('top')
        expect(await isIn(inside, here)).toBe(folder)
        const lost = (await changes()).flatMap(({ key, kind }) => (kind === 'orphaned' ? key : []))
        expect(lost.sort()).toEqual(tops.sort())
        expect(files.map((src) => existsSync(fileOf(s, src)))).toEqual([true, true])
      }))
})
