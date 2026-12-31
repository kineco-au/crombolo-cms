/**
 * Which paths a change may put in `public/`, and which stand in each other's way there (story 1221).
 * Pure. docs/workspaces.md, "Public files".
 */
import { PUBLIC_FILES } from '@crombolo/core'
import { isPlainFilePath } from '@crombolo/transfer'

/** What git needs to keep an empty folder: it travels with the folder, and is never served. */
export const FOLDER_KEEPER = '.gitkeep'
const WELL_KNOWN = '.well-known'

/** A dotfile, and anything in a dot folder, stays private except under `.well-known/`. */
export const isServable = (relativePath: string): boolean =>
  relativePath
    .split('/')
    .every((part, index) => !part.startsWith('.') || (index === 0 && part === WELL_KNOWN))

/** Why a change may not hold this path of `public/`, or undefined. */
export function publicPathProblem(relativePath: string): string | undefined {
  if (!isPlainFilePath(relativePath)) return 'is not written as one place inside the site'
  return isServable(relativePath) || relativePath.split('/').at(-1) === FOLDER_KEEPER
    ? undefined
    : 'is a hidden file, which the site doesn’t serve'
}

const folded = (path: string) => path.normalize('NFC').toLowerCase()

/**
 * Why files can't be put in `public/` beside what is there and one another, each by name: two whose
 * names differ only in case, and a file where a folder goes. `writes` are by key, null for one that goes.
 */
export function publicInTheWay(
  writes: Readonly<Record<string, string | null>>,
  there: Iterable<string>,
): string[] {
  const added = Object.keys(writes)
    .filter((key) => key.startsWith(PUBLIC_FILES) && writes[key] !== null)
    .sort()
  if (added.length === 0) return []
  const stays = new Set(added)
  for (const key of there) if (writes[key] !== null) stays.add(key)
  /** Each file, and each folder above one, by its name however it is cased. */
  const files = new Map<string, string[]>()
  const folders = new Map<string, string[]>()
  const under = (map: Map<string, string[]>, path: string, key: string) =>
    map.set(folded(path), [...(map.get(folded(path)) ?? []), key])
  const above = (key: string) =>
    key
      .split('/')
      .slice(0, -1)
      .map((_, n, parts) => parts.slice(0, n + 1).join('/'))
      .slice(1)
  for (const key of stays) {
    under(files, key, key)
    for (const folder of above(key)) under(folders, folder, key)
  }
  const out = new Set<string>()
  for (const key of added) {
    for (const other of files.get(folded(key)) ?? [])
      if (other !== key) out.add([key, other].sort().join('\n'))
    for (const inside of folders.get(folded(key)) ?? []) out.add(`/${key}\n${inside}`)
    for (const folder of above(key))
      for (const file of files.get(folded(folder)) ?? []) out.add(`/${file}\n${key}`)
  }
  return [...out].map((pair) => {
    const [one = '', two = ''] = pair.split('\n')
    return one.startsWith('/')
      ? `${one.slice(1)} is a file, where the folder of ${two} goes.`
      : `${one} and ${two} differ only in capital letters, which some servers take for one file.`
  })
}
