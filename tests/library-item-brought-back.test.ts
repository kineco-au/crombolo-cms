/** Story 1014: a Library item in a folder is brought back in a workspace as one at the top is. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { stateOf } from './support/operation-rules.ts'
import { type SequenceSite, sequenceSite } from './support/operation-site.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { ACCEPT } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

async function inLibrary(act: (s: SequenceSite, workspace: string) => Promise<void>) {
  const s = await sequenceSite('library')
  try {
    await act(s, await s.opened('Here'))
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
}

const bringBack = async (s: SequenceSite, workspace: string, key: string) => {
  const answer = await s.send('POST', s.bringBack, { page: key }, workspace)
  const { outcome, reasons } = (await answer.json()) as { outcome: string; reasons?: string[] }
  return { outcome, says: reasons?.join(' ') ?? '' }
}
const down = (s: SequenceSite, key: string, workspace?: string) =>
  s.ok('PUT', `/element/${key}/unpublish`, { cultures: null }, workspace)
const binFolder = (s: SequenceSite, key: string) =>
  s.ok('PUT', `/element/folder/${key}/move-to-recycle-bin`)

describe(`a Library item brought back in a workspace (story 1014, ${dialectUnderTest})`, () => {
  for (const [where, folder] of [
    ['at the top', null],
    ['in a folder', 'above'],
    ['in a folder in others', 'below'],
  ] as const)
    describe(where, () => {
      const placed = (act: (s: SequenceSite, workspace: string, key: string) => Promise<void>) =>
        inLibrary(async (s, workspace) => {
          const key = s.keys.deep
          await s
            .ok('PUT', `/element/${key}/move`, {
              target: folder && { id: s.keys[folder] },
            })
            .catch((error: Error) => {
              if (folder !== 'below') throw error
            })
          await act(s, workspace, key)
        })

      test('down in Main, it goes live with the workspace', () =>
        placed(async (s, workspace, key) => {
          const was = (await stateOf(s)).get(key)
          expect(was?.live).toBeTruthy()
          await down(s, key)
          expect(await bringBack(s, workspace, key)).toEqual({ outcome: 'done', says: '' })
          expect((await stateOf(s, workspace)).get(key)).toEqual(was)
          expect((await stateOf(s)).get(key)?.live).toBe(null)
          await s.ok('POST', `${s.workspaces}/${workspace}/publish`, { accept: ACCEPT })
          expect((await stateOf(s)).get(key)).toEqual(was)
        }))

      test('taken down in the workspace, it is as it was', () =>
        placed(async (s, workspace, key) => {
          const was = (await stateOf(s)).get(key)
          await down(s, key, workspace)
          expect((await stateOf(s, workspace)).get(key)?.live).toBe(null)
          expect(await bringBack(s, workspace, key)).toEqual({ outcome: 'done', says: '' })
          expect((await stateOf(s, workspace)).get(key)).toEqual(was)
        }))
    })

  const WITH_ITS_FOLDER =
    '"Deep" is in the recycle bin with "Below", the folder it is in. Restore that in Main first.'
  const GONE = 'It is not here any more. It was deleted, or what it was in was.'
  const refused = (says: string) => ({ outcome: 'refused', says })

  test('down in Main with its folder in the bin, the answer says so', () =>
    inLibrary(async (s, workspace) => {
      await down(s, s.keys.deep)
      await binFolder(s, s.keys.item)
      expect(await bringBack(s, workspace, s.keys.deep)).toEqual(refused(WITH_ITS_FOLDER))
    }))

  test('its folder binned and then deleted in Main since, the answer says so', () =>
    inLibrary(async (s, workspace) => {
      await down(s, s.keys.deep, workspace)
      await binFolder(s, s.keys.item)
      expect(await bringBack(s, workspace, s.keys.deep)).toEqual(refused(WITH_ITS_FOLDER))
      await s.ok('DELETE', '/recycle-bin/element')
      expect(await bringBack(s, workspace, s.keys.deep)).toEqual(refused(GONE))
    }))

  test('deleted in the workspace, it is taken out of the bin first', () =>
    inLibrary(async (s, workspace) => {
      await s.ok('PUT', `/element/${s.keys.deep}/move-to-recycle-bin`, undefined, workspace)
      expect(await bringBack(s, workspace, s.keys.deep)).toEqual(
        refused('"Deep" is in the recycle bin. Take it out first.'),
      )
    }))
})
