/**
 * Where a schema problem is, in the site's own terms (story 252): the
 * definition it belongs to and the part of it, such as a property, with the
 * file and line kept for tools and for a file that cannot be read at all.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDefinition, type ValueNode } from './definition-parse.ts'
import type { SchemaProblem } from './model.ts'
import {
  CONTENT_TYPES_DIR,
  DATA_TYPES_DIR,
  FORM_EXTENSION,
  FORMS_DIR,
  MEDIA_TYPES_DIR,
  MEMBER_TYPES_DIR,
  WORKFLOWS_DIR,
} from './type-kind.ts'

export type DefinitionKind =
  | 'content type'
  | 'element type'
  | "form's type"
  | 'media type'
  | 'member type'
  | 'data type'
  | 'form'
  | 'workflow'
  | 'user group'
  | 'languages'
  | 'site settings'

export interface ProblemDefinition {
  kind: DefinitionKind
  alias: string
  name?: string
}

export interface ProblemPart {
  kind: string
  name: string
}

export interface LocatedProblem extends SchemaProblem {
  /** Absent when the file does not read as a definition. */
  definition?: ProblemDefinition
  part?: ProblemPart
  /** The key within the definition or its part the problem is about: `subject`, `width`. */
  key?: string
  line?: number
}

const isTypeFile = (file: string): boolean => file.endsWith('.type.ts')

/** The folders that hold one kind of definition each, and the files there that are one (story 527). */
const DIRS: ReadonlyArray<{ dir: string; kind: DefinitionKind; takes: (file: string) => boolean }> =
  [
    { dir: `components/${MEDIA_TYPES_DIR}`, kind: 'media type', takes: isTypeFile },
    { dir: `schema/${MEMBER_TYPES_DIR}`, kind: 'member type', takes: isTypeFile },
    { dir: `components/${DATA_TYPES_DIR}`, kind: 'data type', takes: isTypeFile },
    { dir: `components/${FORMS_DIR}`, kind: 'form', takes: (f) => f.endsWith(FORM_EXTENSION) },
    { dir: `components/${WORKFLOWS_DIR}`, kind: 'workflow', takes: (f) => !isTypeFile(f) },
    { dir: 'schema/user-groups', kind: 'user group', takes: () => true },
  ]

const SINGLE_FILES: Record<string, ProblemDefinition> = {
  'schema/schema.ts': { kind: 'site settings', alias: 'site' },
  'schema/languages.ts': { kind: 'languages', alias: 'languages' },
}

/** A part's word, by the list a path names it from: `tabs[0]` is a tab. */
const PART_WORDS: Record<string, string> = {
  properties: 'property',
  blocks: 'allowed block',
  allow: 'allowed block',
}
/** Lists kept by name rather than in order: `properties.body`. */
const KEYED = new Set(['properties'])

const partWord = (list: string) => PART_WORDS[list] ?? list.replace(/ies$/, 'y').replace(/s$/, '')

type Data = Record<string, unknown>
const isRecord = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

interface DefinitionFile {
  /** Relative to the site, as problems name it: `components/content-types/home.type.ts`. */
  file: string
  dir: string
  data?: Data
  definition?: ProblemDefinition
  /** The alias a file that does not read appears to define, for its follow-on problems. */
  claimedAlias?: string
}

/** Every `.ts` file under `dir`, by its path relative to `root`. */
function tsFiles(root: string, dir: string): string[] {
  const at = join(root, dir)
  if (!existsSync(at)) return []
  return readdirSync(at, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = `${dir}/${entry.name}`
      if (entry.isDirectory()) return tsFiles(root, path)
      return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [path] : []
    })
}

/** A file's written value as plain data: a name an import brought is its name. */
function plain(node: ValueNode): unknown {
  switch (node.kind) {
    case 'object':
      return Object.fromEntries(node.entries.map((e) => [e.key, plain(e.value)]))
    case 'array':
      return node.items.map(plain)
    case 'name':
      return node.name
    case 'null':
      return null
    case 'extensionField':
      return node.name.value
    default:
      return node.value
  }
}

/** A definition's file, read on its own: what it defines and what it says, as written. */
function readDefinitionFile(siteDir: string, file: string): DefinitionFile {
  const dir = file.split('/').slice(0, 2).join('/')
  const single = SINGLE_FILES[file]
  if (single) return { file, dir, definition: single }
  const text = readFileSync(join(siteDir, file), 'utf8')
  let syntax: ReturnType<typeof parseDefinition>
  try {
    syntax = parseDefinition(text)
  } catch {
    const claimed = /export\s+const\s+([A-Za-z_$][\w$]*)/.exec(text)?.[1]
    return { file, dir, ...(claimed ? { claimedAlias: claimed } : {}) }
  }
  const kind: DefinitionKind | undefined =
    DIRS.find((d) => d.dir === dir)?.kind ??
    (dir === `components/${CONTENT_TYPES_DIR}`
      ? syntax.helper === 'blockType'
        ? 'element type'
        : syntax.helper === 'formType'
          ? "form's type"
          : 'content type'
      : undefined)
  if (!kind) return { file, dir }
  const data = plain(syntax.argument) as Data
  const name = data.name
  return {
    file,
    dir,
    data,
    definition: { kind, alias: syntax.name, ...(typeof name === 'string' ? { name } : {}) },
  }
}

function definitionFiles(schemaDir: string): DefinitionFile[] {
  const siteDir = join(schemaDir, '..')
  const files = [
    ...Object.keys(SINGLE_FILES).filter((file) => existsSync(join(siteDir, file))),
    ...DIRS.flatMap(({ dir, takes }) => tsFiles(siteDir, dir).filter(takes)),
    ...tsFiles(siteDir, `components/${CONTENT_TYPES_DIR}`).filter(isTypeFile),
  ]
  return files.map((file) => readDefinitionFile(siteDir, file))
}

/** Whole-set checks name a part by its alias: `property "body".type`. */
const NAMED = /^([a-z-]+) "([^"]+)"/
const TOKEN = /\[(\d+)\]|([^.[\]]+)/g

/**
 * The deepest part a path reaches, such as `tabs[0].properties.body`, named from
 * the file, and the key that follows it.
 */
function partOf(
  data: Data | undefined,
  path: string,
): { part?: ProblemPart; key?: string } | undefined {
  const named = NAMED.exec(path)
  if (named) {
    const [whole, segment, name] = named as unknown as [string, string, string]
    const key = path.slice(whole.length).replace(/^\./, '')
    return { part: { kind: PART_WORDS[segment] ?? segment, name }, ...(key ? { key } : {}) }
  }
  const tokens = [...path.matchAll(TOKEN)].map((m) => (m[1] !== undefined ? Number(m[1]) : m[2]))
  let at: unknown = data
  let list = ''
  let part: ProblemPart | undefined
  let after = 0
  tokens.forEach((token, i) => {
    if (typeof token === 'number') {
      const item = Array.isArray(at) ? at[token] : undefined
      if (isRecord(item)) {
        const name = [item.alias, item.name, item.caption, item.iso, item.element].find(
          (v): v is string => typeof v === 'string' && v !== '',
        )
        part = { kind: partWord(list), name: name ?? `${token + 1}` }
        after = i + 1
      }
      at = item
      return
    }
    if (token === undefined) return
    if (KEYED.has(list) && isRecord(at)) {
      part = { kind: partWord(list), name: token }
      after = i + 1
    }
    at = isRecord(at) ? at[token] : undefined
    list = token
  })
  const rest = tokens.slice(after)
  const key = rest.every((t) => typeof t === 'string') ? rest.join('.') : ''
  return { ...(part ? { part } : {}), ...(key ? { key } : {}) }
}

/** A definition checked before its file is written, named as whole-set checks name it. */
function unwritten(file: string): ProblemDefinition | undefined {
  const single = SINGLE_FILES[file]
  if (single) return single
  const named = /^((?:schema|components)\/[a-z-]+)\/([^/]+)$/.exec(
    file.replace(/(?:\.type|\.form)?\.ts$/, ''),
  ) as [string, string, string] | null
  if (!named) return undefined
  const kind = DIRS.find((d) => d.dir === named[1])?.kind
  return kind ? { kind, alias: named[2] } : undefined
}

/**
 * Each problem with its definition, part and line. A problem a file that
 * cannot be read causes in another file, such as an unknown type that file
 * defines, is dropped: the unreadable file is the problem to fix.
 */
export function locateProblems(
  problems: readonly SchemaProblem[],
  schemaDir: string,
): LocatedProblem[] {
  const files = existsSync(schemaDir) ? definitionFiles(schemaDir) : []
  const byFile = new Map(files.map((f) => [f.file, f]))
  const claimed = files.flatMap((f) => (f.claimedAlias ? [f.claimedAlias] : []))

  const fileOf = (problem: SchemaProblem): DefinitionFile | undefined => {
    const direct = byFile.get(problem.file)
    if (direct) return direct
    // Whole-set checks name a definition as `components/<dir>/<alias>` or `schema/<dir>/<alias>`
    const named = /^(schema|components)\/([a-z-]+)\/(.+?)$/.exec(problem.file)
    if (!named) return undefined
    const [, top, dir, alias] = named as unknown as [string, string, string, string]
    return files.find(
      (f) =>
        f.definition?.alias === alias && (f.dir === `${top}/${dir}` || dir === 'content-types'),
    )
  }

  const followOn = (problem: SchemaProblem, found: DefinitionFile | undefined) =>
    found?.data !== undefined && claimed.some((alias) => problem.message.includes(`"${alias}"`))

  return problems.flatMap((problem): LocatedProblem[] => {
    const found = fileOf(problem)
    if (followOn(problem, found)) return []
    if (!found) {
      const definition = unwritten(problem.file)
      return [{ ...problem, ...(definition ? { definition } : {}) }]
    }
    const { part, key } = found.definition ? (partOf(found.data, problem.path) ?? {}) : {}
    return [
      {
        ...problem,
        file: found.file,
        ...(found.definition ? { definition: found.definition } : {}),
        ...(part ? { part } : {}),
        ...(key ? { key } : {}),
      },
    ]
  })
}
