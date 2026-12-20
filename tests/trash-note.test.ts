/** Story 606: the delete confirmation says how many pages go with one made in the workspace. */
import { expect, test } from 'bun:test'
import { trashNote, trashNoteFor } from '../packages/backoffice-host/plugin/trash-note.js'

const apiOf = (pages: number | null) => {
  const asked: string[] = []
  return {
    asked,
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

test('it asks in the workspace chosen', async () => {
  const chosen = apiOf(2)
  expect(await trashNote('p', chosen as never, { key: 'w' } as never)).toContain('2 pages')
  expect(chosen.asked).toEqual(['w/p'])
})

test('it asks nothing in Main', async () => {
  for (const chosen of [null, { key: 'main' }]) {
    const api = apiOf(5)
    expect(await trashNote('p', api as never, chosen as never)).toBeUndefined()
    expect(api.asked).toEqual([])
  }
})
