/** Story 1046: a server that takes in its own site's types is never behind them. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendSchemaState, assertNodeMayWrite, TransferRunRepository } from '@crombolo/data'
import { importSchema, syncSchemaDirectory } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { changesOf, closeChanges, reverted } from './support/operation-site.ts'
import { makeType, PAGE } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

describe(`a server and its own site's types (${dialectUnderTest}, story 1046)`, () => {
  let s: OperationsSite
  beforeAll(async () => {
    s = await operationsSite()
  }, 120_000)
  afterAll(() => s.close())

  /** The site's files at a later version, as a type saved leaves them. */
  const later = () => {
    const file = join(s.root, 'schema', 'schema.ts')
    const text = readFileSync(file, 'utf8')
    const version = /version: '(\d+)\.(\d+)\.\d+'/.exec(text)
    const next = `${version?.[1]}.${Number(version?.[2]) + 1}.0`
    writeFileSync(file, text.replace(/version: '[^']+'/, `version: '${next}'`))
    return next
  }
  /** What a write that waited for the types is told, the moment they are in. */
  const askedOnceIn = async (take: () => Promise<unknown>) => {
    const { locks } = s.db
    const { nodeState } = s.h.server.schema
    const { withLock } = locks
    const told: unknown[] = []
    locks.withLock = (async (id, run, ...rest) => {
      const done = await withLock.call(locks, id, run as never, ...rest)
      told.push(await assertNodeMayWrite(s.db, nodeState).then(() => 'taken', String))
      return done
    }) as typeof locks.withLock
    try {
      await take()
    } finally {
      locks.withLock = withLock
    }
    return told
  }

  test('a write is taken as soon as they are in', async () => {
    const { config, schema } = s.h.server
    const next = later()
    const told = await askedOnceIn(() => importSchema(s.db, config, schema, { materialise: false }))
    expect(told.length).toBeGreaterThan(0)
    expect(told.filter((one) => one !== 'taken')).toEqual([])
    expect(schema.nodeState.version).toBe(next)
  })

  test('where they are refused it stays as it was', async () => {
    const { config, schema } = s.h.server
    const was = { ...schema.nodeState }
    const file = join(s.root, 'schema', 'schema.ts')
    const text = readFileSync(file, 'utf8')
    later()
    const broken = join(s.root, 'components', 'content-types', 'broken.type.ts')
    writeFileSync(broken, 'export const broken = {')
    const node = { nodeId: schema.nodeId, revision: config.schemaRevision, state: schema.nodeState }
    expect((await syncSchemaDirectory(s.db, config, node)).action).toBe('refused')
    expect(schema.nodeState).toEqual(was)
    writeFileSync(file, text)
  })
})

test(`an undo is taken though the types move on while it runs (${dialectUnderTest})`, async () => {
  const s = await operationsSite()
  const { start } = TransferRunRepository.prototype
  try {
    const type = await makeType(s, PAGE)
    const key = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Binned' }],
      }),
    )
    await closeChanges(s)
    await s.ok('PUT', `/document/${key}/move-to-recycle-bin`)
    const [change] = await changesOf(s)
    // Waits here, so that it is a transaction of its own and not a part of the undo's.
    const begun = Promise.withResolvers<void>()
    const moved = begun.promise.then(() => {
      const { nodeState } = s.h.server.schema
      Object.assign(nodeState, { version: '9.0.0' })
      return s.db.transaction((tx) => appendSchemaState(tx, { ...nodeState, status: 'current' }))
    })
    TransferRunRepository.prototype.start = async function (...run) {
      begun.resolve()
      await Promise.race([moved, Bun.sleep(1_000)])
      return start.apply(this, run)
    }
    const undone = await reverted(s, change as string)
    expect(`${undone.status} ${await undone.text()}`).toStartWith('200')
    expect((await moved).version).toBe('9.0.0')
    expect(await s.binned('document')).not.toContain(key)
  } finally {
    TransferRunRepository.prototype.start = start
    await s.close()
  }
}, 120_000)
