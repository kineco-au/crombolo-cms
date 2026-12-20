/**
 * Story 256: the command line's spec in `docs/cli/` is what the commands say
 * now. A deliberate change runs `bun run cli:spec` and commits the result.
 */
import { describe, expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { currentSpec, replaceFile, SPEC_JSON, SPEC_MARKDOWN } from '../scripts/cli-spec.ts'

describe('the CLI spec in docs/cli', () => {
  test('is what the commands say: run `bun run cli:spec` after changing one', async () => {
    const { json, markdown } = await currentSpec()
    expect(JSON.parse(readFileSync(SPEC_JSON, 'utf8'))).toEqual(JSON.parse(json))
    expect(readFileSync(SPEC_MARKDOWN, 'utf8')).toBe(markdown)
  }, 60_000)

  test('names every command, and none of the version', async () => {
    const { json, markdown } = await currentSpec()
    const document = JSON.parse(json) as { version?: string; commands: Array<{ name: string }> }
    expect(document.version).toBeUndefined()
    for (const { name } of document.commands) expect(markdown).toContain(`### \`crombolo ${name}\``)
  }, 60_000)

  test('`cli:spec` replaces each file whole, leaving nothing beside it, and an unchanged one alone', () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'cli-spec-'))
    try {
      const file = join(dir, 'clispec.json')
      writeFileSync(file, '{ "old": true }\n')
      replaceFile(file, '{ "new": true }\n')
      expect(readFileSync(file, 'utf8')).toBe('{ "new": true }\n')
      expect(readdirSync(dir)).toEqual(['clispec.json'])
      // Story 689: the same text leaves the very file there, so no reader finds it gone.
      const before = statSync(file).ino
      replaceFile(file, '{ "new": true }\n')
      expect(statSync(file).ino).toBe(before)
      expect(readFileSync(file, 'utf8')).toBe('{ "new": true }\n')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
