/** Story 1069: what runs beside a type being saved goes through, and neither waits for ever. */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type Db, Locks, NodeRepository, seedContent, TransferRunRepository } from '@crombolo/data'
import { loadSchemaDirectory, runUpgrade, syncSchema } from '@crombolo/schema'
import { type ContentSet, exportBundle, importBundle, rehearsePublish } from '@crombolo/transfer'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'
import { typesSavedAt } from './support/types-meanwhile.ts'
import { makeType, PAGE } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

describe(`a type saved in the middle of an import (${dialectUnderTest})`, () => {
  let s: OperationsSite
  beforeAll(async () => {
    s = await operationsSite()
  }, 120_000)
  afterAll(() => s.close())

  /** A page of the site's, as a file has it, and gone from here. */
  const carried = async (): Promise<{ key: string; set: ContentSet }> => {
    const { db } = s.h.server
    const key = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: await makeType(s, PAGE) },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: s.fresh('Carried') }],
      }),
    )
    const node = await new NodeRepository(db).byKey(key)
    const { set } = await exportBundle(db, {
      roots: node ? [node] : [],
      asGiven: [key],
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
    await s.ok('DELETE', `/document/${key}`)
    return { key, set: set as ContentSet }
  }
  const started = [TransferRunRepository.prototype, 'start'] as const

  test('waits for it, and the import goes through', async () => {
    const { db, schema } = s.h.server
    const { key, set } = await carried()
    const { answer, meanwhile } = await typesSavedAt(db, schema.nodeState, started, () =>
      importBundle(db, set),
    )
    expect(answer.runId).toBeDefined()
    expect(meanwhile).toBe(false)
    expect(await new NodeRepository(db).byKey(key)).toBeDefined()
  })

  test('waits for one that is only tried out', async () => {
    aboutMain('1119')
    const { db, schema } = s.h.server
    const { key, set } = await carried()
    const { answer, meanwhile } = await typesSavedAt(db, schema.nodeState, started, () =>
      rehearsePublish(db, set),
    )
    expect(answer).toEqual([])
    expect(meanwhile).toBe(false)
    expect(await new NodeRepository(db).byKey(key)).toBeUndefined()
  })
})

describe(`an upgrade and types taken in at once (${dialectUnderTest})`, () => {
  let db: Db
  let root: string
  beforeAll(async () => {
    db = await migratedDb()
    await seedContent(db)
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    root = mkdtempSync(join(process.cwd(), 'output', 'types-beside-'))
  })
  afterAll(async () => {
    await db.close()
    rmSync(root, { recursive: true, force: true })
  })

  test('go one after the other, neither holding what the other waits for', async () => {
    const files = (version: string, editor: string) => {
      writeFiles(root, {
        'schema/schema.ts': schemaTs(version),
        'components/content-types/note.type.ts': `import { pageType, ${editor} } from '@crombolo/crombolo/schema'

export const note = pageType({ name: 'Note', properties: { title: { type: ${editor}, name: 'Title' } } })
`,
      })
      return loadSchemaDirectory(join(root, 'schema'))
    }
    const at = (version: string) => ({ nodeId: 'cli', version, revision: '0' })
    const upgrade = (version: string, editor: string) =>
      runUpgrade(db, files(version, editor), at(version), {
        mode: 'production',
        migrations: [],
        by: 'cli',
        policy: 'strict',
      })
    expect((await upgrade('1.0.0', 'textstring')).action).toBe('upgraded')

    // The sync holds the types, and goes on for the pages once the upgrade has those or waits.
    const typesHeld = Promise.withResolvers<void>()
    const pagesHeld = Promise.withResolvers<void>()
    const { withLock } = db.locks
    db.locks.withLock = ((id, run) =>
      withLock.call(db.locks, id, async () => {
        if (id === Locks.ContentTree) pagesHeld.resolve()
        if (id === Locks.Schema) {
          typesHeld.resolve()
          await Promise.race([pagesHeld.promise, Bun.sleep(1_000)])
        }
        return run()
      })) as typeof db.locks.withLock
    try {
      const sync = syncSchema(db, files('2.0.0', 'textarea'), at('2.0.0'), { mode: 'production' })
      await typesHeld.promise
      const ended = await Promise.allSettled([sync, upgrade('3.0.0', 'textarea')])
      expect(
        ended.map((one) => (one.status === 'fulfilled' ? one.value.action : String(one.reason))),
      ).toEqual(['applied', 'upgraded'])
    } finally {
      db.locks.withLock = withLock
    }
  }, 90_000)
})
