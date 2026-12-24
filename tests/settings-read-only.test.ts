/** What a command reads of a site's settings beside it, on a connection that may write nothing. */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { connect, cromboloPlan, migrate, readKeyValue, writeKeyValue } from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'

const dir = mkdtempSync(join(process.cwd(), 'output', 'settings-read-only-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe(`a setting read on a read-only connection (${dialectUnderTest})`, () => {
  test('is what was written, and nothing is made to read it', async () => {
    const file = join(dir, 'site.sqlite')
    const site =
      dialectUnderTest === 'sqlite'
        ? await connect({ dialect: 'sqlite', file })
        : await migratedDb()
    await migrate(site, cromboloPlan)
    await writeKeyValue(site, 'Test.Off', '["Old shop"]')
    const reader = await connect({ dialect: dialectUnderTest, file, readOnly: true })
    try {
      expect(reader.readOnly).toBe(true)
      expect(await readKeyValue(reader, 'Test.Off')).toBe('["Old shop"]')
      expect(await readKeyValue(reader, 'Test.None')).toBeUndefined()
      expect(await reader.transaction((tx) => readKeyValue(tx, 'Test.Off'))).toBe('["Old shop"]')
      await expect(writeKeyValue(reader, 'Test.Off', '[]')).rejects.toThrow()
    } finally {
      await reader.close()
      await site.close()
    }
  })
})
