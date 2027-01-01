/**
 * Story 1285: a type that an earlier release left with no file. `crombolo upgrade check` names it,
 * and `--fix` writes the file where the site's files are otherwise what the database has.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { CromboloConfig, TypesGivenFiles, TypeWithNoFile } from '@crombolo/server'
import type { Io } from './site.ts'
import { raiseVersion } from './types.ts'

/** The line for one: its file `written`, for `--fix` to write, or left. Pure. */
export function typeWithNoFileLine(
  { name, file }: TypeWithNoFile,
  how: 'written' | 'fixes' | 'left',
): string {
  if (how === 'written') return `  type     "${name}" had no file: wrote ${file}`
  const then =
    how === 'fixes'
      ? `. Run again with \`--fix\` to write ${file}`
      : ", and `--fix` can't write it because the site's files have changed. Save the type and publish it, or delete it."
  return `  type     "${name}" has no file${then}`
}

/** Writes the files that are to be written, and says each type. */
export async function applyTypesGivenFiles(
  io: Io,
  config: CromboloConfig,
  { types, edits }: TypesGivenFiles,
): Promise<void> {
  for (const { file, next } of edits) {
    if (next === null || existsSync(file)) continue
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, next)
  }
  for (const one of types) io.say(typeWithNoFileLine(one, edits.length > 0 ? 'written' : 'left'))
  if (edits.length > 0) await raiseVersion(io, config)
}
