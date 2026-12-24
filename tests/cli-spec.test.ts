/**
 * Story 256: the command line's spec in `docs/cli/` is what the commands say
 * now. A deliberate change runs `bun run generate` and commits the result.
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
import { currentSpec, SPEC_JSON, SPEC_MARKDOWN } from '../scripts/cli-spec.ts'
import { replaceFile } from '../scripts/generated.ts'

/**
 * The file as the checkout holds it. Git on the host (a checkout, merge or stash) writes a
 * file by removing it and writing it again, and through the container's bind mount the name
 * is gone, or the file part-written, for a moment: a read waits until the same text is there
 * twice running (story 683).
 */
async function checkedOut(path: string): Promise<string> {
  const read = () => {
    try {
      return readFileSync(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }
  let last = read()
  for (let waited = 0; waited < 5_000; waited += 50) {
    await Bun.sleep(50)
    const now = read()
    if (now !== undefined && now === last) return now
    last = now
  }
  return readFileSync(path, 'utf8')
}

describe('the CLI spec in docs/cli', () => {
  test('is what the commands say: run `bun run generate` after changing one', async () => {
    const { json, markdown } = await currentSpec()
    expect(JSON.parse(await checkedOut(SPEC_JSON)), 'run `bun run generate`').toEqual(
      JSON.parse(json),
    )
    expect(await checkedOut(SPEC_MARKDOWN), 'run `bun run generate`').toBe(markdown)
  }, 60_000)

  test('names every command, and none of the version', async () => {
    const { json, markdown } = await currentSpec()
    const document = JSON.parse(json) as { version?: string; commands: Array<{ name: string }> }
    expect(document.version).toBeUndefined()
    for (const { name } of document.commands) expect(markdown).toContain(`### \`crombolo ${name}\``)
  }, 60_000)

  test('a generated file is replaced whole, leaving nothing beside it, and an unchanged one alone', () => {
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
