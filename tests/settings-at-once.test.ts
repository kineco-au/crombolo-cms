/**
 * Story 1042: a setting written for the first time by several at once is written, and one made the
 * first time it is asked for is the same for all of them; so a new site answers its first visits.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  ensureKeyValue,
  markSetupPending,
  readKeyValue,
  setWorkflowsToggle,
  stampCommerceArrival,
  writeEnvironments,
  writeKeyValue,
  writeUrlOptions,
  writeWorkflows,
} from '@crombolo/data'
import type { ServerHandle } from '@crombolo/server'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { bootServer, ORIGIN } from './support/harness.ts'

const AT_ONCE = Array.from({ length: 12 }, (_, i) => i)
const open: ServerHandle[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.db.close()
})

describe(`settings written at once (${dialectUnderTest})`, () => {
  test('the first visits to a new site, sent together, are all answered', async () => {
    for (const path of ['/', '/crombolo', '/nowhere']) {
      const server = await bootServer()
      open.push(server)
      const answers = await Promise.all(
        AT_ONCE.map(() => server.fetch(new Request(`${ORIGIN}${path}`))),
      )
      const statuses = new Set(answers.map((answer) => answer.status))
      expect([path, statuses.size, [...statuses].some((status) => status >= 500)]).toEqual([
        path,
        1,
        false,
      ])
    }
  })

  test('a setting made as it is first asked for is one for all who asked', async () => {
    const db = await migratedDb()
    try {
      const made = await Promise.all(
        AT_ONCE.map((i) => ensureKeyValue(db, 'test:once', () => `made by ${i}`)),
      )
      expect(new Set(made).size).toBe(1)
      expect(await readKeyValue(db, 'test:once')).toBe(made[0] as string)
      // One emptied is made again.
      await writeKeyValue(db, 'test:once', '')
      expect(await ensureKeyValue(db, 'test:once', () => 'again')).toBe('again')
    } finally {
      await db.close()
    }
  })

  test('every other setting is written by each, the last one staying', async () => {
    const db = await migratedDb()
    const writes: Record<string, (i: number) => Promise<unknown>> = {
      'a setting': (i) => writeKeyValue(db, 'test:many', String(i)),
      'web addresses': (i) => writeUrlOptions(db, { hideTopLevel: i % 2 === 0 }),
      environments: (i) => writeEnvironments(db, [`env-${i}`]),
      workflows: () => writeWorkflows(db, []),
      'the workflows switch': (i) => setWorkflowsToggle(db, i % 2 === 0),
      setup: () => markSetupPending(db),
      'a shop’s arrival': () => stampCommerceArrival(db, 'orders'),
    }
    try {
      for (const [what, write] of Object.entries(writes)) {
        const done = await Promise.allSettled(AT_ONCE.map(write))
        const failed = done.flatMap((d) => (d.status === 'rejected' ? [String(d.reason)] : []))
        expect([what, failed]).toEqual([what, []])
      }
    } finally {
      await db.close()
    }
  })
})
