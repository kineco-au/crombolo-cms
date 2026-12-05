/**
 * The dictionary as a file a person writes: `dictionary.toml`, or `dictionary.ts`
 * read and never run (story 504). docs/content-transfer.md, "The dictionary as a file".
 */
import { type ContentTypeCache, readContentDefinition } from '@crombolo/schema'
import {
  type DictionaryFileProblem,
  dictionaryEntries,
  readDictionaryToml,
} from './dictionary-toml.ts'
import type { DictionaryEntry } from './dictionary-transfer.ts'

export interface DictionaryFile {
  entries: DictionaryEntry[]
  problems: DictionaryFileProblem[]
  /** The line a path of names is on, in a file written in TypeScript. */
  locate?: (path: readonly string[]) => number
}

/** Whether a file is the dictionary in TypeScript, by its extension. */
export const isTypeScriptDictionary = (file: string) => file.endsWith('.ts')

/** A dictionary file's items, read as its extension says. */
export function readDictionaryFile(
  file: string,
  text: string,
  cache?: ContentTypeCache,
): DictionaryFile {
  if (!isTypeScriptDictionary(file)) return readDictionaryToml(text)
  const read = readContentDefinition(file, text, 'dictionary', cache)
  if (read.problems.length > 0)
    return {
      entries: [],
      problems: read.problems.map((p) => ({ path: [], message: p.message, line: p.line })),
      locate: read.locate,
    }
  return { ...dictionaryEntries(read.data), locate: read.locate }
}
