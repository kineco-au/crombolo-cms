/** Story 827: whether the preview window shows an app's page, or goes to the app instead. */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'
import { AppFrame, isInApp } from '../packages/backoffice-host/plugin/app-preview-frame.js'
import { valuesShown } from '../packages/backoffice-host/plugin/page-tools-model.js'

describe('the preview window', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  const opened = (url: string | undefined = 'https://app.example.com/') => {
    const did: string[] = []
    const frame = new AppFrame({
      show: () => did.push('show'),
      leave: (to: string) => did.push(to),
      address: async () => url,
    })
    const after = async (ms: number) => {
      jest.advanceTimersByTime(ms)
      await Promise.resolve()
      await Promise.resolve()
    }
    return { did, frame, after }
  }

  test('is an app’s where its address says so', () => {
    expect(isInApp('?id=x&in=app')).toBe(true)
    expect(isInApp('?id=x&in=other')).toBe(false)
    expect(isInApp('?id=x')).toBe(false)
  })

  test('shows an app that answers, for good', async () => {
    const { did, frame, after } = opened()
    frame.loaded()
    frame.ready()
    frame.loaded()
    await after(60_000)
    expect(did).toEqual(['show'])
  })

  test('goes to an app that has loaded and says nothing, two seconds later', async () => {
    const { did, frame, after } = opened()
    await after(5000)
    frame.loaded()
    await after(1999)
    expect(did).toEqual([])
    await after(1)
    expect(did).toEqual(['https://app.example.com/'])
    frame.ready()
    expect(did.length).toBe(1)
  })

  test('waits longer for one that never loads, and shows the frame where there is nowhere to go', async () => {
    const { did, after } = opened('')
    await after(19_999)
    expect(did).toEqual([])
    await after(1)
    expect(did).toEqual(['show'])
  })

  test('does nothing once it is closed', async () => {
    const { did, frame, after } = opened()
    frame.stop()
    await after(60_000)
    expect(did).toEqual([])
  })
})

test('Data lists what an app has drawn of other pages, and all of the page’s own', () => {
  const target = (key: string, page: string) => ({ kind: 'page', key, page, blocks: [], name: 'x' })
  const report = {
    page: { key: 'a' },
    tools: {
      targets: [target('A', 'Shop'), target('b', 'Home'), target('c', 'About')],
      marks: { 1: 0, 2: 1, 3: 2 },
      language: null,
      values: [
        { name: 'Heading', target: 0, from: 'own', text: 'Bread' },
        { name: 'Phone', target: 1, from: 'own', text: '555' },
        { name: 'Title', target: 2, from: 'own', text: 'About us' },
      ],
    },
  }
  const others = (app?: object) =>
    valuesShown({ ...report, app } as never).others.map(({ name }: { name: string }) => name)
  expect(others()).toEqual(['Phone', 'Title'])
  expect(others({})).toEqual([])
  expect(others({ drawn: [1, 3] })).toEqual(['Title'])
  expect(valuesShown({ ...report, app: {} } as never).own.length).toBe(1)
})
