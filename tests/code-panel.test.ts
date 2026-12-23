/** Story 759: the panel beside a component's code editor, kept as it was left. */
import { describe, expect, test } from 'bun:test'
import {
  keepPanel,
  panelIsNarrow,
  panelLeftOpen,
  panelShows,
} from '../packages/backoffice-host/plugin/code-panel.js'

const kept = () => {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  } as Storage
}

describe('the panel beside a code editor', () => {
  test('is as it was left, open or closed', () => {
    const storage = kept()
    expect(panelLeftOpen(storage)).toBeUndefined()
    keepPanel(false, storage)
    expect(panelLeftOpen(storage)).toBe(false)
    keepPanel(true, storage)
    expect(panelLeftOpen(storage)).toBe(true)
  })

  test('is open until someone closes it, except where it would cover the code', () => {
    expect(panelIsNarrow(1140)).toBe(false)
    expect(panelIsNarrow(660)).toBe(true)
    expect(panelShows(undefined, false)).toBe(true)
    expect(panelShows(undefined, true)).toBe(false)
    expect(panelShows(true, true)).toBe(true)
    expect(panelShows(false, false)).toBe(false)
  })

  test('opens in a browser that keeps nothing', () => {
    const refuses = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    } as unknown as Storage
    keepPanel(false, refuses)
    expect(panelLeftOpen(refuses)).toBeUndefined()
  })
})
