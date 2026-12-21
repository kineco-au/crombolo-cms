/** What `crombolo start` supervises with, and how its server's heap is sized (story 698). */
import { afterEach, describe, expect, test } from 'bun:test'
import { CHILD_ENV, heapSizing, supervisesAlone } from '../packages/cli/src/support/supervise.ts'

const MB = 1024 * 1024

describe('a start that only supervises', () => {
  afterEach(() => {
    delete Bun.env[CHILD_ENV]
  })

  test('is every start but one that makes the site first', () => {
    expect(supervisesAlone(['start'])).toBe(true)
    expect(supervisesAlone(['start', '--bundle', '.', '--publish'])).toBe(true)
    expect(supervisesAlone(['start', '--from', 'site.tgz'])).toBe(false)
    expect(supervisesAlone(['start', '--from=site.tgz'])).toBe(false)
    expect(supervisesAlone(['restart'])).toBe(false)
    expect(supervisesAlone([])).toBe(false)
  })

  test('is not the server it supervises', () => {
    Bun.env[CHILD_ENV] = '1'
    expect(supervisesAlone(['start'])).toBe(false)
  })
})

describe("a small instance's server", () => {
  test('has its heap sized for half the memory there is', () => {
    expect(heapSizing(512 * MB, {})).toEqual({ BUN_JSC_forceRAMSize: String(256 * MB) })
    expect(heapSizing(1_024 * MB, {})).toEqual({ BUN_JSC_forceRAMSize: String(512 * MB) })
  })

  test('is left to the runtime on a larger one, where no memory is known, or where it is set', () => {
    expect(heapSizing(1_025 * MB, {})).toEqual({})
    expect(heapSizing(0, {})).toEqual({})
    expect(heapSizing(512 * MB, { BUN_JSC_forceRAMSize: '1' })).toEqual({})
  })
})
