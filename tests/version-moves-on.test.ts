/**
 * Story 1260: who finds a server at the version a transaction is raising it to, before that has
 * committed: what the transaction runs, and whoever reads it in the database.
 */
import { describe, expect, test } from 'bun:test'
import { type AmbientTransaction, ambient } from '../packages/data/src/ambient.ts'
import {
  compareStates,
  copyOfState,
  movesOn,
  type NodeSchemaState,
  stateHere,
} from '../packages/data/src/schema-state.ts'

const at = (version: string): NodeSchemaState => ({ version, revision: '0' })
const server = () => at('1.0.0')

/** Runs `work` as in an open transaction, which ends with it. */
async function inTransaction<T>(work: () => Promise<T>): Promise<T> {
  const store: AmbientTransaction<unknown> = { owner: {}, tx: {} }
  try {
    return await ambient.run(store, work)
  } finally {
    store.tx = undefined
  }
}

describe('a server moved on by a transaction (story 1260)', () => {
  test('what the transaction runs finds it moved on, and nobody else does', async () => {
    const node = server()
    const seen: Record<string, string> = {}
    const see = (who: string) => {
      seen[who] = stateHere(node).version
    }
    // One begun before, as a request that was waiting is, and one that arrives meanwhile.
    const { promise: written, resolve: write } = Promise.withResolvers<void>()
    const waiting = written.then(async () => {
      see('one that waited')
      await Bun.sleep(1)
      see('one that waited, after more')
    })
    const arrives = Bun.sleep(5).then(async () => {
      see('one that arrives')
      await Bun.sleep(1)
      see('one that arrives, after more')
    })
    let late: Promise<void> | undefined
    await inTransaction(async () => {
      see('the work before')
      const moves = movesOn(node, at('1.1.0'))
      see('the work')
      await new Promise<void>((resolve) =>
        setTimeout(() => {
          see('its timer')
          resolve()
        }, 1),
      )
      const branch = async (n: number) => {
        await Bun.sleep(1)
        see(`its branch ${n}`)
      }
      await Promise.all([branch(1), branch(2)])
      write()
      await Promise.all([waiting, arrives])
      moves.back()
      movesOn(node, at('1.1.0'))
      late = Bun.sleep(5).then(() => see('what it left running'))
    })
    await late
    expect(seen).toEqual({
      'the work before': '1.0.0',
      'the work': '1.1.0',
      'its timer': '1.1.0',
      'its branch 1': '1.1.0',
      'its branch 2': '1.1.0',
      'one that waited': '1.0.0',
      'one that waited, after more': '1.0.0',
      'one that arrives': '1.0.0',
      'one that arrives, after more': '1.0.0',
      'what it left running': '1.0.0',
    })
    expect(node.version).toBe('1.0.0')
  })

  test('against what the database has, it is behind only what it isn’t moving on to', () => {
    const node = server()
    const against = () =>
      ['0.9.0', '1.0.0', '1.1.0', '1.2.0'].map((v) => compareStates(node, at(v)))
    expect(against()).toEqual([1, 0, -1, -1])
    const moves = movesOn(node, at('1.1.0'))
    expect(against()).toEqual([1, 0, 0, -1])
    expect(['1.0.0', '1.1.0', '1.2.0'].map((v) => compareStates(at(v), node))).toEqual([0, 0, 1])
    // A copy to be moved on by itself is not taken for one behind either.
    expect(compareStates(copyOfState(node), at('1.1.0'))).toBe(0)
    expect({ ...node }).toEqual(at('1.0.0'))
    moves.back()
    expect(against()).toEqual([1, 0, -1, -1])
  })

  test('several at once end at the last, and all go back where none was made', () => {
    const published = server()
    const steps = ['1.1.0', '1.2.0'].map((v) => movesOn(published, at(v)))
    expect(compareStates(published, at('1.2.0'))).toBe(0)
    for (const step of steps) step.made()
    expect(published).toEqual(at('1.2.0'))
    expect(compareStates(published, at('1.3.0'))).toBe(-1)

    const refused = server()
    for (const step of ['1.1.0', '1.2.0'].map((v) => movesOn(refused, at(v))).reverse()) step.back()
    expect(compareStates(refused, at('1.1.0'))).toBe(-1)
    expect(refused).toEqual(at('1.0.0'))
  })
})
