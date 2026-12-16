/** Story 606: the delete confirmation says how many pages go with one made in the workspace. */
import { expect, test } from 'bun:test'
import { trashNote, trashNoteFor } from '../packages/backoffice-host/plugin/trash-note.js'

const apiOf = (pages: number | null, mine: unknown = { required: false }) => {
  const asked: string[] = []
  return {
    asked,
    mine: async () => mine,
    beneath: async (key: string, page: string) => {
      asked.push(`${key}/${page}`)
      return { pages }
    },
  }
}

test('it counts the pages, and says nothing where none go for good', () => {
  expect(trashNoteFor(1)).toBe("The page beneath it is deleted too. This can't be undone.")
  expect(trashNoteFor(3)).toBe("The 3 pages beneath it are deleted too. This can't be undone.")
  expect(trashNoteFor(0)).toBeUndefined()
})

test('it asks in the workspace chosen, else the person’s own where one is required', async () => {
  const chosen = apiOf(2)
  expect(await trashNote('p', chosen as never, { key: 'w' } as never)).toContain('2 pages')
  expect(chosen.asked).toEqual(['w/p'])
  const own = apiOf(null, { required: true, workspace: { key: 'mine-key' } })
  expect(await trashNote('p', own as never, null as never)).toBeUndefined()
  expect(own.asked).toEqual(['mine-key/p'])
})

test('it asks nothing in Shared', async () => {
  for (const chosen of [null, { key: 'shared' }]) {
    const api = apiOf(5)
    expect(await trashNote('p', api as never, chosen as never)).toBeUndefined()
    expect(api.asked).toEqual([])
  }
})
