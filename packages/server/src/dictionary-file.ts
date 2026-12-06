/**
 * The dictionary as a file a person writes, `dictionary.ts`, read and never run
 * (stories 168, 504). An object is an item, named by its whole name; inside it, a
 * string is a translation and an object is a child, so nothing needs a reserved word.
 * docs/content-transfer.md, "The dictionary as a file".
 */
import { type ContentTypeCache, printContentFile, readContentDefinition } from '@crombolo/schema'
import type { DictionaryEntry } from './dictionary-transfer.ts'

export interface DictionaryFileProblem {
  /** The items leading to it, for a seed finding's line. */
  path: string[]
  message: string
  /** Where the file put it, when its path cannot say. */
  line?: number
}

export interface DictionaryFile {
  entries: DictionaryEntry[]
  problems: DictionaryFileProblem[]
  /** The line a path of names is on. */
  locate?: (path: readonly string[]) => number
}

const isTable = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A dictionary file's items, and everything wrong with it. A file with problems is not applied. */
export function readDictionaryFile(
  file: string,
  text: string,
  cache?: ContentTypeCache,
): DictionaryFile {
  const read = readContentDefinition(file, text, 'dictionary', cache)
  if (read.problems.length > 0)
    return {
      entries: [],
      problems: read.problems.map((p) => ({ path: [], message: p.message, line: p.line })),
      locate: read.locate,
    }
  return { ...dictionaryEntries(read.data), locate: read.locate }
}

/** The items a dictionary file's objects hold. */
export function dictionaryEntries(root: Record<string, unknown>): {
  entries: DictionaryEntry[]
  problems: DictionaryFileProblem[]
} {
  const problems: DictionaryFileProblem[] = []
  const seen = new Set<string>()
  const item = (name: string, table: Record<string, unknown>, path: string[]): DictionaryEntry => {
    // Names are unique across the dictionary, not within a parent.
    if (seen.has(name)) problems.push({ path, message: `"${name}" appears twice` })
    seen.add(name)
    const entry: DictionaryEntry = { name, translations: [], children: [] }
    for (const [key, value] of Object.entries(table)) {
      if (typeof value === 'string') entry.translations.push({ isoCode: key, translation: value })
      else if (isTable(value)) entry.children.push(item(key, value, [...path, key]))
      else
        problems.push({
          path: [...path, key],
          message: `"${key}" under "${name}" is neither a translation nor a child item`,
        })
    }
    return entry
  }
  const entries: DictionaryEntry[] = []
  for (const [name, value] of Object.entries(root)) {
    if (isTable(value)) entries.push(item(name, value, [name]))
    else problems.push({ path: [name], message: `"${name}" belongs to no item: give it an object` })
  }
  return { entries, problems }
}

const byName = (a: DictionaryEntry, b: DictionaryEntry) => a.name.localeCompare(b.name)

/** The items as `dictionary.ts`, sorted so a diff means something. Reads back as the same items. */
export function printDictionaryFile(file: string, entries: readonly DictionaryEntry[]): string {
  const data = (entry: DictionaryEntry): Record<string, unknown> => ({
    ...Object.fromEntries(
      [...entry.translations]
        .sort((a, b) => a.isoCode.localeCompare(b.isoCode))
        .map((t) => [t.isoCode, t.translation]),
    ),
    ...Object.fromEntries([...entry.children].sort(byName).map((c) => [c.name, data(c)])),
  })
  const root = Object.fromEntries([...entries].sort(byName).map((e) => [e.name, data(e)]))
  return printContentFile(file, 'dictionary', root, {
    fileOf: () => undefined,
    builtIns: new Map(),
  })
}
