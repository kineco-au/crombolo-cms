/**
 * Reading a site's content files (story 163) into items: pages from
 * `content/pages/`, Library elements from `content/library/`, and media files
 * and their folders from `content/media/` (story 167; once `seed/`). A page is a
 * file named for its URL segment, with its children in a folder of the same name;
 * a media file may have a sidecar, `photo.jpg.ts`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import {
  type ContentFileKind,
  type ContentTypeCache,
  OLD_FORMAT_EXTENSION,
  OLD_FORMAT_MESSAGE,
  readContentDefinition,
} from '@crombolo/schema'
import { readDictionaryFile } from '../dictionary-file.ts'
import { languageInName } from './media-files.ts'

export type SeedKind = 'content' | 'library' | 'media'

/** The folder a site's content files are in. */
export const CONTENT_FILES_DIR = 'content'

/** Each kind's folder under it. A page's kind is `content`, as the keys derived from it say. */
export const KIND_DIRS: Readonly<Record<SeedKind, string>> = {
  content: 'pages',
  library: 'library',
  media: 'media',
}

/** A kind's folder, relative to the site: `content/pages`. */
export const kindDir = (kind: SeedKind) => `${CONTENT_FILES_DIR}/${KIND_DIRS[kind]}`

/** What to run when a site still has its content files where they were before story 167. */
export const MOVE_FROM_SEED = 'git mv seed content && git mv content/content content/pages'

export interface SeedItem {
  kind: SeedKind
  /** Its path in the tree, by segment: `about/team`, `logos/mark.png`. */
  path: string
  /** The parent's path, or null at the top. */
  parent: string | null
  /** The file that describes it, relative to the site; null for a media item with no sidecar. */
  file: string | null
  text: string
  data: Record<string, unknown>
  /** Where a media file is; it is read a piece at a time as it is needed. */
  source?: string | undefined
  /** Its file in each language that has one of its own (story 581); `source` is the default's. */
  languages?: Array<{ culture: string; source: string }>
  /** A folder: a directory under `content/media/` or `content/library/`. */
  folder?: boolean
  /** The line a key path is on in its file. */
  locate?: (path: readonly string[]) => number
}

export interface SeedFinding {
  file: string
  line: number
  code: string
  message: string
}

export interface SeedTree {
  items: SeedItem[]
  findings: SeedFinding[]
}

const SKIPPED = (name: string) => name.startsWith('.')

/** What a folder keeps in it that its directory can't say: its key, its name, its order. */
export const FOLDER_FILE = '.folder.ts'

/** The extension a content file is written with. */
const FORM = '.ts'
const isContentFile = (name: string) => name.endsWith(FORM) && !name.endsWith('.d.ts')
const stem = (name: string) => (isContentFile(name) ? name.slice(0, -FORM.length) : name)
const isOldFormat = (name: string) => name.endsWith(OLD_FORMAT_EXTENSION)

export function readSeed(
  siteDir: string,
  /** Reads what is in a folder whose page has no file too. */
  { orphans = false }: { orphans?: boolean } = {},
): SeedTree {
  const root = join(siteDir, CONTENT_FILES_DIR)
  const items: SeedItem[] = []
  const findings: SeedFinding[] = []
  const shown = (path: string) => relative(siteDir, path)
  // Content files where they were before story 167 are not read, and say where to go.
  if (existsSync(join(siteDir, 'seed')) && !existsSync(root))
    return {
      items,
      findings: [
        {
          file: 'seed',
          line: 1,
          code: 'moved',
          message: `content files now live in content/pages, content/library and content/media: ${MOVE_FROM_SEED}`,
        },
      ],
    }

  const oldFormat = (path: string) =>
    findings.push({ file: shown(path), line: 1, code: 'old-format', message: OLD_FORMAT_MESSAGE })

  const cache: ContentTypeCache = new Map()
  type Parsed = {
    text: string
    data: Record<string, unknown>
    locate: (path: readonly string[]) => number
  }
  const parse = (path: string, kind: ContentFileKind): Parsed | undefined => {
    const text = readFileSync(path, 'utf8')
    const read = readContentDefinition(path, text, kind, cache)
    for (const problem of read.problems)
      findings.push({
        file: shown(path),
        line: problem.line,
        code: 'syntax',
        message: problem.message,
      })
    return read.problems.length > 0 ? undefined : { text, data: read.data, locate: read.locate }
  }

  const folderIn = (dir: string) => {
    const own = join(dir, FOLDER_FILE)
    const oldOwn = join(dir, `.folder${OLD_FORMAT_EXTENSION}`)
    if (existsSync(oldOwn)) oldFormat(oldOwn)
    // One of a media type of its own is written as media is (story 983).
    const typed = existsSync(own) && /import\s*\{[^}]*\bmedia\b/.test(readFileSync(own, 'utf8'))
    const parsed = existsSync(own) ? parse(own, typed ? 'media' : 'folder') : undefined
    return {
      file: parsed ? shown(own) : null,
      text: parsed?.text ?? '',
      data: parsed?.data ?? {},
      folder: true,
      ...(parsed ? { locate: parsed.locate } : {}),
    }
  }

  const content = (kind: 'content' | 'library', dir: string, parent: string | null) => {
    if (!existsSync(dir)) return
    const names = readdirSync(dir)
      .filter((name) => !SKIPPED(name) && !name.endsWith('.d.ts'))
      .sort()
    const fileKind: ContentFileKind = kind === 'content' ? 'page' : 'element'
    for (const name of names) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) {
        if (kind === 'library') {
          // A Library folder (story 242). `.folder.ts` in it keeps a key of its own.
          const itemPath = parent ? `${parent}/${name}` : name
          items.push({ kind, path: itemPath, parent, ...folderIn(path) })
          content(kind, path, itemPath)
          continue
        }
        const page = [FORM, OLD_FORMAT_EXTENSION].some((ext) => names.includes(`${name}${ext}`))
        if (!page)
          findings.push({
            file: shown(path),
            line: 1,
            code: 'orphan-folder',
            message: `the folder ${name}/ holds children, but there is no ${name}${FORM} for the page they sit under`,
          })
        if (orphans && !names.includes(`${name}${FORM}`))
          content(kind, path, parent ? `${parent}/${name}` : name)
        continue
      }
      if (isOldFormat(name)) {
        oldFormat(path)
        continue
      }
      if (!isContentFile(name)) {
        findings.push({
          file: shown(path),
          line: 1,
          code: 'not-content-file',
          message: `only ${FORM} files describe content; this one is not read`,
        })
        continue
      }
      const segment = stem(name)
      const itemPath = parent ? `${parent}/${segment}` : segment
      const parsed = parse(path, fileKind)
      if (parsed) items.push({ kind, path: itemPath, parent, file: shown(path), ...parsed })
      if (kind === 'content') content(kind, join(dir, segment), itemPath)
    }
  }

  const media = (dir: string, parent: string | null) => {
    if (!existsSync(dir)) return
    const names = readdirSync(dir)
      .filter((name) => !SKIPPED(name))
      .sort()
    for (const name of names) {
      const path = join(dir, name)
      const itemPath = parent ? `${parent}/${name}` : name
      if (statSync(path).isDirectory()) {
        items.push({ kind: 'media', path: itemPath, parent, ...folderIn(path) })
        media(path, itemPath)
        continue
      }
      const oldSidecar = name.slice(0, -OLD_FORMAT_EXTENSION.length)
      if (isOldFormat(name) && (names.includes(oldSidecar) || oldSidecar.includes('.'))) {
        oldFormat(path)
        continue
      }
      // A sidecar is the file it describes with `.ts` after its name.
      const described = stem(name)
      if (described !== name && (names.includes(described) || described.includes('.'))) {
        if (names.includes(described)) continue
        const base = described.slice(0, described.length - extname(described).length)
        // In some languages and not the default (story 581): the sidecar and their files are all.
        if (names.some((other) => languageInName(other)?.stem === base)) {
          const parsed = parse(path, 'media')
          if (parsed)
            items.push({
              kind: 'media',
              path: parent ? `${parent}/${described}` : described,
              parent,
              file: shown(path),
              ...parsed,
            })
          continue
        }
        findings.push({
          file: shown(path),
          line: 1,
          code: 'orphan-sidecar',
          message: `there is no ${described} beside this sidecar`,
        })
        continue
      }
      const sidecarName = `${name}${FORM}`
      const sidecar = names.includes(sidecarName)
        ? parse(join(dir, sidecarName), 'media')
        : undefined
      items.push({
        kind: 'media',
        path: itemPath,
        parent,
        file: sidecar ? shown(join(dir, sidecarName)) : null,
        text: sidecar?.text ?? '',
        data: sidecar?.data ?? {},
        source: path,
        ...(sidecar ? { locate: sidecar.locate } : {}),
      })
    }
  }

  content('content', join(root, KIND_DIRS.content), null)
  content('library', join(root, KIND_DIRS.library), null)
  media(join(root, KIND_DIRS.media), null)
  const oldDictionary = join(siteDir, OLD_DICTIONARY_FILE)
  if (existsSync(oldDictionary)) oldFormat(oldDictionary)
  return { items, findings }
}

/** The dictionary among a site's content files (stories 168, 504). */
export const DICTIONARY_FILE = `${CONTENT_FILES_DIR}/dictionary.ts`
const OLD_DICTIONARY_FILE = `${CONTENT_FILES_DIR}/dictionary${OLD_FORMAT_EXTENSION}`

/** `content/dictionary.ts`, read, when the site has one. */
export function readSeedDictionary(siteDir: string) {
  const path = join(siteDir, DICTIONARY_FILE)
  if (!existsSync(path)) return undefined
  const text = readFileSync(path, 'utf8')
  return { file: DICTIONARY_FILE, text, ...readDictionaryFile(DICTIONARY_FILE, text) }
}

/** Whether a site has content files at all, where they are or where they were. */
export const hasSeed = (siteDir: string) =>
  existsSync(join(siteDir, CONTENT_FILES_DIR)) || existsSync(join(siteDir, 'seed'))

/** A word for a file name: `about-us` → `About us`. */
export const nameFromSegment = (segment: string) => {
  const words = segment.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
