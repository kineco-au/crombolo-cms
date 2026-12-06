/**
 * Story 509: a site holding files in the format earlier releases read is told to
 * convert them with `crombolo upgrade definitions`, rather than having them read
 * or passed over in silence: definitions under schema/ and components/, and
 * content files.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { loadSchemaDirectory, OLD_FORMAT_EXTENSION, OLD_FORMAT_MESSAGE } from '@crombolo/schema'
import { readSeed } from '@crombolo/server'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const site = (files: Record<string, string>) => {
  const root = mkdtempSync(join(process.cwd(), 'output', 'old-format-'))
  dirs.push(root)
  return writeFiles(root, files)
}

const OLD = `[content-type]\nalias = "article"\nname = "Article"\n`

describe('a file in the old format', () => {
  test('under schema/ or components/ is a problem naming the command that converts it', () => {
    const root = site({
      'schema/schema.ts': SCHEMA_TS,
      [`schema/content-types/article${OLD_FORMAT_EXTENSION}`]: OLD,
      [`components/content-types/news${OLD_FORMAT_EXTENSION}`]: OLD,
    })
    const loaded = loadSchemaDirectory(join(root, 'schema'), {
      componentsDir: join(root, 'components'),
    })
    expect(loaded.problems.map((p) => [p.file, p.message]).sort()).toEqual([
      [`components/content-types/news${OLD_FORMAT_EXTENSION}`, OLD_FORMAT_MESSAGE],
      [`schema/content-types/article${OLD_FORMAT_EXTENSION}`, OLD_FORMAT_MESSAGE],
    ])
    expect(OLD_FORMAT_MESSAGE).toContain('`crombolo upgrade definitions`')
    expect(loaded.set.contentTypes).toEqual([])
  })

  test('under content/ is an old-format finding, and is not read', () => {
    const root = site({
      [`content/pages/home${OLD_FORMAT_EXTENSION}`]: 'type = "article"\nname = "Home"\n',
      [`content/library/cards/.folder${OLD_FORMAT_EXTENSION}`]: 'name = "Cards"\n',
    })
    const { items, findings } = readSeed(root)
    expect(findings.map((f) => [f.file, f.code, f.message]).sort()).toEqual([
      [`content/library/cards/.folder${OLD_FORMAT_EXTENSION}`, 'old-format', OLD_FORMAT_MESSAGE],
      [`content/pages/home${OLD_FORMAT_EXTENSION}`, 'old-format', OLD_FORMAT_MESSAGE],
    ])
    expect(items.filter((i) => i.kind === 'content')).toEqual([])
  })
})
