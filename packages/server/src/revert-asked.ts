/**
 * What an undo of an import knew as it asked (story 1140): the dictionary, and each file it puts
 * back. What differs once it gets there was changed since, and stays. docs/content-transfer.md,
 * "Cut short".
 */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomic } from './atomic-write.ts'
import type { FilesAsked } from './written-files.ts'

export interface AskedOfRevert {
  /** The dictionary as it was, where the undo puts one back. */
  dictionary?: string
  /** Each file as it was, by hash, and whether it stays whatever it is. */
  media: Record<string, { hash?: string; stays?: true }>
  /** The site's files and code it puts back, each as it was (story 1139). */
  files?: FilesAsked & { leaving?: string[] }
  code?: FilesAsked
}

const fileOf = (dir: string, id: string) => join(dir, `asked-${id}.json`)

/** Kept in the import's folder, for whoever finishes the undo; answers what names it. */
export function keepAsked(dir: string, asked: AskedOfRevert): string | undefined {
  if (!existsSync(dir)) return undefined
  const id = crypto.randomUUID()
  writeFileAtomic(fileOf(dir, id), JSON.stringify(asked))
  return id
}

/** Undefined for an undo begun by an earlier release, which kept nothing. */
export function askedOf(dir: string, id: string | undefined): AskedOfRevert | undefined {
  if (!id || !existsSync(fileOf(dir, id))) return undefined
  return JSON.parse(readFileSync(fileOf(dir, id), 'utf8')) as AskedOfRevert
}

export function forgetAsked(dir: string, id: string | undefined): void {
  if (id) rmSync(fileOf(dir, id), { force: true })
}
