/**
 * Story 1016: a package that waits in a workspace, or in two, is imported straight to Main as
 * one Main doesn't have, and the workspace that holds it still publishes.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type SequenceSite, sequenceSite } from './support/operation-site.ts'

setDefaultTimeout(60_000)

const TREES = { pages: 'document', media: 'media', library: 'folder' } as const

describe(`a package that waits in a workspace (story 1016, ${dialectUnderTest})`, () => {
  let s: SequenceSite
  afterEach(() => s?.close())

  for (const [tree, kind] of Object.entries(TREES) as Array<
    [keyof typeof TREES, (typeof TREES)[keyof typeof TREES]]
  >) {
    const start = async () => {
      s = await sequenceSite(tree)
      return s.keys.item as string
    }
    const into = async (key: string, workspace?: string) => {
      const { answer } = await s.importInto(kind, key, workspace)
      const said = (await answer.json()) as { message: string; workspace?: string }
      expect(answer.status, said.message).toBe(200)
      return said
    }
    /** What Main has of what the package brings, with what each is in. */
    const inMain = async () => {
      const nodes = new NodeRepository(s.db)
      const rows = (await nodes.byKeys(s.brings(kind).map((b) => b.key))).filter(
        (row) => row.workspaceId === null,
      )
      return Promise.all(
        rows.map(async (row) => `${row.text} in ${(await nodes.byId(row.parentId))?.text}`),
      )
    }
    const THERE = ['Imported in Item', 'Imported under it in Imported']

    for (const waiting of [1, 2])
      test(`${tree} waiting in ${waiting === 1 ? 'a workspace' : 'two'} go to Main, and the workspace publishes after`, async () => {
        const item = await start()
        const held: string[] = []
        const workspaces = new WorkspaceRepository(s.db)
        for (let n = 0; n < waiting; n++) {
          const { workspace } = await into(item, 'staged')
          const { id } = (await workspaces.byKey(workspace as string)) as { id: number }
          await workspaces.rename(id, `Waiting ${n}`)
          held.push(workspace as string)
        }
        expect(new Set(held).size).toBe(waiting)
        expect(await inMain()).toEqual([])
        await into(item)
        expect((await inMain()).sort()).toEqual(THERE)
        for (const workspace of held) {
          const answer = await s.send('POST', `${s.workspaces}/${workspace}/publish`, {})
          expect(answer.status, await answer.clone().text()).toBe(200)
        }
        expect((await inMain()).sort()).toEqual(THERE)
      })

    // A Library folder is made as the workspace is published.
    if (tree === 'library') continue
    test(`${tree} are not put in Main under what only a workspace has`, async () => {
      await start()
      const { workspace } = await into(s.keys.item as string, 'staged')
      const only = s.brings(kind)[0]?.key as string
      const { name } = (await new WorkspaceRepository(s.db).byKey(workspace as string)) as {
        name: string
      }
      const { answer } = await s.importInto(kind, only)
      expect(answer.status).toBe(409)
      expect(((await answer.json()) as { message: string }).message).toContain(
        `is only in the workspace "${name}". Publish that first`,
      )
      expect(await inMain()).toEqual([])
    })
  }
})
