import { describe, expect, test } from 'bun:test'
import {
  SHARED_CODE_TREES,
  sharedCodeCount,
} from '../packages/backoffice-host/plugin/shared-code-count.js'

const API = '/crombolo/management/api/v1'

describe('Shared code’s count (story 532)', () => {
  test('adds up the count each of its three trees gives', async () => {
    const asked: string[] = []
    const counts: Record<string, number> = { 'partial-view': 4, stylesheet: 2, script: 1 }
    const count = await sharedCodeCount(async (url) => {
      asked.push(url)
      const tree = url.split('/tree/')[1]?.split('/')[0] ?? ''
      return Response.json({ total: 0, items: [], count: counts[tree] })
    }, API)
    expect(count).toBe(7)
    expect(asked).toEqual(SHARED_CODE_TREES.map((tree) => `${API}/tree/${tree}/root?skip=0&take=0`))
  })

  test('a tree it cannot read, or one that gives no count, counts none', async () => {
    const count = await sharedCodeCount(async (url) => {
      if (url.includes('/stylesheet/')) return new Response(null, { status: 403 })
      if (url.includes('/script/')) throw new Error('offline')
      return Response.json({ total: 0, items: [] })
    }, API)
    expect(count).toBe(0)
  })
})
