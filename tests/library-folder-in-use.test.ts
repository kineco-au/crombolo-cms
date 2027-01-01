/**
 * Story 1273: a Library folder deleted after each thing that decides whether an item in it is in
 * use, held to the rules of the pairs of operations (story 938). docs/changes.md.
 */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { stateOf } from './support/operation-rules.ts'
import { type SequenceSite, sequenceSite } from './support/operation-site.ts'
import { OPERATIONS } from './support/operations.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { ACCEPT } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const published = (s: SequenceSite, workspace: string) =>
  s.ok('POST', `${s.workspaces}/${workspace}/publish`, { accept: ACCEPT })
const uses = (s: SequenceSite, parent: string | null, workspace?: string) =>
  s.make('element', `Uses ${s.keys.deep}`, parent, workspace)
const move = (s: SequenceSite, key: string, to: string | null) =>
  s.ok('PUT', `/element/${key}/move`, { target: to && { id: to } })

const bin = (s: SequenceSite, key: string) => s.ok('PUT', `/element/${key}/move-to-recycle-bin`, {})

const { item, below } = { item: 'item', below: 'below' } as const

/** Done to the site first, with whether the folder is in use then. */
const FIRST: Record<string, readonly [inUse: boolean, act: (s: SequenceSite) => Promise<unknown>]> =
  {
    nothing: [false, async () => {}],
    'something at the top uses one in it': [true, (s) => uses(s, null)],
    'something in another folder uses one in it': [true, (s) => uses(s, s.keys.spare as string)],
    'something in the same folder uses it': [false, (s) => uses(s, s.keys[item] as string)],
    'something in a folder in it uses it': [false, (s) => uses(s, s.keys[below] as string)],
    'what used it does no longer': [
      false,
      async (s) => s.change('element', await uses(s, null), 'Uses nothing'),
    ],
    'what used it is moved into the folder': [
      false,
      async (s) => move(s, await uses(s, null), s.keys[item] as string),
    ],
    'what used it is moved out of the folder': [
      true,
      async (s) => move(s, await uses(s, s.keys[item] as string), null),
    ],
    'the one in use is moved out of the folder': [
      false,
      async (s) => {
        await uses(s, null)
        await move(s, s.keys.deep as string, s.keys.spare as string)
      },
    ],
    'the one in use is deleted first': [
      false,
      async (s) => {
        await uses(s, null)
        await s.ok('PUT', `/element/${s.keys.deep}/move-to-recycle-bin`)
      },
    ],
    'what used it is deleted': [false, async (s) => bin(s, await uses(s, null))],
    'what used it is deleted with the folder it is in': [
      false,
      async (s) => {
        await uses(s, s.keys.spare as string)
        await bin(s, `folder/${s.keys.spare}`)
      },
    ],
    'what used it is deleted and restored': [
      true,
      async (s) => {
        const user = await uses(s, null)
        await bin(s, user)
        await s.ok('PUT', `/recycle-bin/element/${user}/restore`, { target: null })
      },
    ],
    'something in an open workspace uses it': [
      false,
      async (s) => uses(s, null, await s.opened('Here')),
    ],
    'a workspace whose item uses it is published': [
      true,
      async (s) => {
        const here = await s.opened('Here')
        await uses(s, null, here)
        await published(s, here)
      },
    ],
  }

describe(`a Library folder deleted after another change (${dialectUnderTest}, story 1273)`, () => {
  for (const [name, [inUse, act]] of Object.entries(FIRST))
    test(`${name}: ${inUse ? 'it is in use, and stays' : 'it goes with all in it'}`, async () => {
      const s = await sequenceSite('library')
      try {
        await act(s)
        const key = s.keys[item] as string
        const now = await stateOf(s)
        const aim = { s, key, kind: 'folder', now } as never
        const answer = await s.send('PUT', `/element/folder/${key}/move-to-recycle-bin`)
        const says = await answer.text()
        expect([answer.status, says]).toEqual([
          inUse ? 409 : 200,
          inUse
            ? expect.stringContaining(
                'This folder can\'t be deleted, as \\"Deep\\" in it is used by',
              )
            : says,
        ])
        expect(await stateOf(s)).toEqual(
          inUse ? now : (OPERATIONS.bin?.meant(aim, new Map()) as typeof now),
        )
        if (!inUse) {
          const { change } = JSON.parse(says) as { change: { id: string } }
          await s.ok('PUT', `/recycle-bin/element/folder/${key}/restore`, { target: null })
          expect(change.id).toBeTruthy()
          expect((await stateOf(s)).get(key)?.binned).toBe(false)
        }
        await expectUndamaged(s.h)
      } finally {
        await s.close()
      }
    })
})
