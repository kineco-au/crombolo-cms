/**
 * Story 1109: a server in development whose files another process took into the database first, as
 * `types sync` beside it does, is at their version, and isn't left behind until they change again.
 */
import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ensureBuiltInDataTypes } from '@crombolo/data'
import { loadConfig, syncSchemaDirectory } from '@crombolo/server'
import { migratedDb } from './support/db.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

test('files another process took first move the server on as its own sync would', async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'already-taken-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': schemaTs('1.0.0') })
  const config = loadConfig({ siteDir: root, nodeId: 'web-1', development: true }, root)
  const db = await migratedDb()
  try {
    await ensureBuiltInDataTypes(db)
    const command = { nodeId: 'command', revision: '0' }
    const state = { version: '1.0.0', revision: '0' }
    const server = { nodeId: 'web-1', revision: '0', state }
    expect(await syncSchemaDirectory(db, config, command)).toMatchObject({ action: 'applied' })
    writeFiles(root, { 'schema/schema.ts': schemaTs('2.0.0') })
    expect(await syncSchemaDirectory(db, config, command)).toMatchObject({ action: 'applied' })
    expect(await syncSchemaDirectory(db, config, server)).toMatchObject({ action: 'skipped-same' })
    expect(state).toEqual({ version: '2.0.0', revision: '0' })
  } finally {
    await db.close()
  }
})
