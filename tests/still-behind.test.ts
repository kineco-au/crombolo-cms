/** Story 1297: whether what a server read of others' versions still puts it behind. */
import { describe, expect, test } from 'bun:test'
import { movesOn } from '@crombolo/data'
import { stillBehind } from '../packages/server/src/still-behind.ts'

const at = (version: string, revision = '0') => ({ version, revision })

describe('whether a server is still behind what it read', () => {
  for (const [what, was, now, raised, behind] of [
    ['another raised it, and it stood still', '1.0.0', '1.0.0', '1.0.1', true],
    ['it raised that itself meanwhile', '1.0.0', '1.0.1', '1.0.1', false],
    ['it is past it already', '1.0.0', '1.0.2', '1.0.1', false],
    ['it raised one, and another the next', '1.0.0', '1.0.1', '1.0.2', true],
    ['it went to an earlier one meanwhile', '5.0.0', '1.0.0', '5.0.1', false],
  ] as const)
    test(what, () => {
      expect(stillBehind(at(was), at(now), at(raised))).toBe(behind)
    })

  test('a revision counts as a version does', () => {
    expect(stillBehind(at('1.0.0', '1'), at('1.0.0', '1'), at('1.0.0', '2'))).toBe(true)
    expect(stillBehind(at('1.0.0', '1'), at('1.0.0', '2'), at('1.0.0', '2'))).toBe(false)
  })

  test('its own, committed, and it not yet said to be there', () => {
    const now = at('1.0.0')
    const { back } = movesOn(now, at('1.0.1'))
    expect(stillBehind(at('1.0.0'), now, at('1.0.1'))).toBe(false)
    expect(stillBehind(at('1.0.0'), now, at('1.0.2'))).toBe(true)
    back()
    expect(stillBehind(at('1.0.0'), now, at('1.0.1'))).toBe(true)
  })
})
