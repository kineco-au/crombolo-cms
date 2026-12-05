/**
 * Reading a site's content files (story 163) into items: pages from
 * `content/pages/`, Library elements from `content/library/`, and media files
 * and their folders from `content/media/` (story 167; once `seed/`). A page is a
 * file named for its URL segment, TOML or TypeScript (story 504), with its children
 * in a folder of the same name; a media file may have a sidecar, `photo.jpg.toml`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  type ContentFileKind,
  type ContentTypeCache,
  readContentDefinition,
} from '@crombolo/schema'
import { readDictionaryFile } from '../dictionary-file.ts'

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
  /** The TOML file that describes it, relative to the site; null for a media item with no sidecar. */
  file: string | null
  text: string
  data: Record<string, unknown>
  /** A media file's bytes. */
  bytes?: Uint8Array
  /** A folder: a directory under `content/media/` or `content/library/`. */
  folder?: boolean
  /** The line a key path is on, for a file in TypeScript; a TOML file's is found from its text. */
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

/** What keeps a Library folder's key, when it isn't the one its path gives. */
export const LIBRARY_FOLDER_FILE = '.folder.toml'
/** The same, in TypeScript (story 504). */
export const LIBRARY_FOLDER_TS = '.folder.ts'

/** The extensions a content file is written with. */
const FORMS = ['.toml', '.ts'] as const
const formOf = (name: string) => FORMS.find((ext) => name.endsWith(ext))
const stem = (name: string) => name.slice(0, -(formOf(name)?.length ?? 0))

/**
 * The line a TOML syntax error is on: the first prefix of the file that does
 * not parse. The parser's own position is not always the file's.
 */
function syntaxLine(text: string): number {
  const lines = text.split('\n')
  for (let n = 1; n <= lines.length; n++) {
    try {
      Bun.TOML.parse(lines.slice(0, n).join('\n'))
    } catch {
      return n
    }
  }
  return 1
}

export function readSeed(siteDir: string): SeedTree {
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

  const cache: ContentTypeCache = new Map()
  type Parsed = {
    text: string
    data: Record<string, unknown>
    locate?: (path: readonly string[]) => number
  }
  const parse = (path: string, kind: ContentFileKind): Parsed | undefined => {
    const text = readFileSync(path, 'utf8')
    if (path.endsWith('.ts')) {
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
    try {
      return { text, data: Bun.TOML.parse(text) as Record<string, unknown> }
    } catch (error) {
      const line = syntaxLine(text)
      findings.push({
        file: shown(path),
        line,
        code: 'syntax',
        message: (error as Error).message,
      })
      return undefined
    }
  }

  const reported = new Set<string>()
  /** The one file of `names` called `base` with either extension, or a finding for both. */
  const oneOf = (dir: string, names: readonly string[], base: string): string | undefined => {
    const found = FORMS.map((ext) => `${base}${ext}`).filter((name) => names.includes(name))
    const second = join(dir, found[1] ?? '')
    if (found.length > 1 && !reported.has(second) && reported.add(second))
      findings.push({
        file: shown(second),
        line: 1,
        code: 'two-forms',
        message: `${found[0]} says the same: keep one of the two`,
      })
    return found[0]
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
          // A Library folder (story 242). `.folder.toml` in it keeps a key of its own.
          const itemPath = parent ? `${parent}/${name}` : name
          const ownName = oneOf(path, readdirSync(path), '.folder')
          const own = ownName ? join(path, ownName) : undefined
          const parsed = own ? parse(own, 'folder') : undefined
          items.push({
            kind,
            path: itemPath,
            parent,
            file: parsed && own ? shown(own) : null,
            text: parsed?.text ?? '',
            data: parsed?.data ?? {},
            folder: true,
            ...(parsed?.locate ? { locate: parsed.locate } : {}),
          })
          content(kind, path, itemPath)
          continue
        }
        if (!FORMS.some((ext) => names.includes(`${name}${ext}`)))
          findings.push({
            file: shown(path),
            line: 1,
            code: 'orphan-folder',
            message: `the folder ${name}/ holds children, but there is no ${name}.ts or ${name}.toml for the page they sit under`,
          })
        continue
      }
      if (!formOf(name)) {
        findings.push({
          file: shown(path),
          line: 1,
          code: 'not-toml',
          message: 'only .ts and .toml files describe content; this one is not read',
        })
        continue
      }
      const segment = stem(name)
      // The second of two forms is reported once, by `oneOf`, and not read.
      if (oneOf(dir, names, segment) !== name) continue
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
        items.push({
          kind: 'media',
          path: itemPath,
          parent,
          file: null,
          text: '',
          data: {},
          folder: true,
        })
        media(path, itemPath)
        continue
      }
      // A sidecar is the file it describes with `.toml` or `.ts` after its name.
      const described = stem(name)
      if (formOf(name) && (names.includes(described) || described.includes('.'))) {
        if (!names.includes(described))
          findings.push({
            file: shown(path),
            line: 1,
            code: 'orphan-sidecar',
            message: `there is no ${described} beside this sidecar`,
          })
        continue
      }
      const sidecarName = oneOf(dir, names, name)
      const sidecar = sidecarName ? parse(join(dir, sidecarName), 'media') : undefined
      items.push({
        kind: 'media',
        path: itemPath,
        parent,
        file: sidecar && sidecarName ? shown(join(dir, sidecarName)) : null,
        text: sidecar?.text ?? '',
        data: sidecar?.data ?? {},
        bytes: new Uint8Array(readFileSync(path)),
        ...(sidecar?.locate ? { locate: sidecar.locate } : {}),
      })
    }
  }

  content('content', join(root, KIND_DIRS.content), null)
  content('library', join(root, KIND_DIRS.library), null)
  media(join(root, KIND_DIRS.media), null)
  return { items, findings }
}

/** The dictionary among a site's content files (story 168). */
export const DICTIONARY_FILE = `${CONTENT_FILES_DIR}/dictionary.toml`
/** The same, in TypeScript (story 504). */
export const DICTIONARY_TS = `${CONTENT_FILES_DIR}/dictionary.ts`

/** `content/dictionary.ts` or `.toml`, read, when the site has one; both is a problem. */
export function readSeedDictionary(siteDir: string) {
  const both = [DICTIONARY_TS, DICTIONARY_FILE].filter((f) => existsSync(join(siteDir, f)))
  const file = both[0]
  if (!file) return undefined
  const text = readFileSync(join(siteDir, file), 'utf8')
  const read = readDictionaryFile(file, text)
  return {
    file,
    text,
    ...read,
    problems: [
      ...read.problems,
      ...(both.length > 1
        ? [
            {
              path: [],
              message: `${DICTIONARY_FILE} says the same as ${DICTIONARY_TS}: keep one`,
              line: 1,
            },
          ]
        : []),
    ],
  }
}

/** Whether a site has content files at all, where they are or where they were. */
export const hasSeed = (siteDir: string) =>
  existsSync(join(siteDir, CONTENT_FILES_DIR)) || existsSync(join(siteDir, 'seed'))

/** A word for a file name: `about-us` → `About us`. */
export const nameFromSegment = (segment: string) => {
  const words = segment.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
