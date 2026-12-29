/** Story 1046: a server that takes in its own site's types is never behind them. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assertNodeMayWrite } from '@crombolo/data'
import { importSchema, syncSchemaDirectory } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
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
