/** What a site's own code says of its forms (story 751): who imports a file, and each `<Form>`. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { INPUT_WORDS, quotedPath } from '@crombolo/core'
import type { CromboloConfig } from '@crombolo/server'

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/
const STYLES = /\.(css|scss|sass|less|pcss)$/
const SKIP = new Set(['node_modules', '.git', '.crombolo', '.cache', 'output', 'dist', 'build'])
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])((?:(?!\2)[^\n])+)\2/g
const IMPORT = /^[ \t]*import\s+([\s\S]*?)\s*from\s*(['"])((?:(?!\2)[^\n])+)\2;?[ \t]*$/gm

/** A site's files by their path from it, `components/` its own folder whatever that is called. */
export type SiteFiles = Map<string, string>

const posixPath = (path: string) => path.split(sep).join('/')

/** The site's code and stylesheets, but what its config keeps for other things. */
export function siteFiles(config: CromboloConfig): { code: SiteFiles; styles: SiteFiles } {
  const kept = [config.componentsCacheDir, config.mediaDir, config.logsDir, config.backupsDir]
  const code: SiteFiles = new Map()
  const styles: SiteFiles = new Map()
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP.has(entry.name) || kept.some((k) => k && resolve(k) === resolve(path))) continue
        walk(path)
      } else if (entry.isFile()) {
        const into = CODE.test(entry.name) ? code : STYLES.test(entry.name) ? styles : undefined
        into?.set(posixPath(relative(config.siteDir, path)), readFileSync(path, 'utf8'))
      }
    }
  }
  walk(config.siteDir)
  return { code, styles }
}

/** The file an import reaches, by its path from the site; undefined for a package's. */
export const reached = (from: string, specifier: string): string | undefined =>
  specifier.startsWith('.')
    ? posix.normalize(posix.join(posix.dirname(from), specifier))
    : undefined

/** An import of one file as another writes it. */
export function specifierTo(from: string, target: string): string {
  const path = posix.relative(posix.dirname(from), target)
  return path.startsWith('.') ? path : `./${path}`
}

export interface Imported {
  /** What it names, by the name it has here. */
  names: Array<{ name: string; as: string }>
  typeOnly: boolean
  specifier: string
  target: string | undefined
}

/** A file's imports. */
export function importsIn(file: string, source: string): Imported[] {
  return [...source.matchAll(IMPORT)].map((match) => {
    const [, clause = '', , specifier = ''] = match
    const typeOnly = /^type\b/.test(clause)
    const names = (/\{([^}]*)\}/.exec(clause)?.[1] ?? '').split(',').flatMap((one) => {
      const named = /^\s*(?:type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(one)
      return named ? [{ name: named[1] as string, as: named[2] ?? (named[1] as string) }] : []
    })
    const all = (/\{([^}]*)\}/.exec(clause)?.[1] ?? '').split(',').filter((one) => one.trim())
    const typed = typeOnly || (all.length > 0 && all.every((one) => /^\s*type\s/.test(one)))
    return { names, typeOnly: typed, specifier, target: reached(file, specifier) }
  })
}

/** The files among `code` that a file imports, wherever in it. */
export const targetsOf = (file: string, source: string): string[] =>
  [...source.matchAll(SPECIFIER)].flatMap(
    ([, , , specifier]) => reached(file, specifier ?? '') ?? [],
  )

/** A file's text once it, and what it imports, are where `moved` says. */
export function movedText(
  file: string,
  source: string,
  moved: (path: string) => string,
  self = moved(file),
): string {
  return source.replace(SPECIFIER, (all, lead: string, quote: string, specifier: string) => {
    const target = reached(file, specifier)
    if (target === undefined) return all
    const now = moved(target)
    return now === target && self === file
      ? all
      : `${lead}${quotedPath(specifierTo(self, now), quote)}`
  })
}

/** One `<Form …>` of a file. */
export interface FormTag {
  start: number
  end: number
  /** Each attribute, with its value's code. */
  attributes: Map<string, string>
  /** It closes itself. */
  empty: boolean
  /** A spread among them, which may be any attribute. */
  spread: boolean
}

/** Each `<Form>` of the package's in a file. */
export function formTags(source: string): FormTag[] {
  const named = importsIn('x', source)
    .filter(({ specifier }) => specifier === '@crombolo/crombolo')
    .flatMap(({ names }) => names)
    .find(({ name }) => name === 'Form')
  if (!named) return []
  const out: FormTag[] = []
  for (const match of source.matchAll(new RegExp(`<${named.as}(?=[\\s/>])`, 'g'))) {
    const attributes = new Map<string, string>()
    let spread = false
    let at = match.index + match[0].length
    for (;;) {
      while (/\s/.test(source[at] ?? '')) at++
      const char = source[at]
      if (char === undefined || char === '/' || char === '>') break
      if (char === '{') {
        spread = true
        at = closing(source, at)
        continue
      }
      const name = /^[\w-]+/.exec(source.slice(at))?.[0]
      if (!name) break
      at += name.length
      if (source[at] !== '=') {
        attributes.set(name, 'true')
        continue
      }
      at++
      const opens = source[at]
      const end = opens === '{' ? closing(source, at) : source.indexOf(opens as string, at + 1) + 1
      attributes.set(
        name,
        opens === '{' ? source.slice(at + 1, end - 1).trim() : source.slice(at, end),
      )
      at = end
    }
    const empty = source[at] === '/'
    out.push({ start: match.index, end: at + (empty ? 2 : 1), attributes, empty, spread })
  }
  return out
}

/** Past the brace that closes the one at `at`. */
function closing(source: string, at: number): number {
  let depth = 0
  let quote: string | undefined
  for (let n = at; n < source.length; n++) {
    const char = source[n] as string
    if (quote) {
      if (char === '\\') n++
      else if (char === quote) quote = undefined
    } else if (char === "'" || char === '"' || char === '`') quote = char
    else if (char === '{') depth++
    else if (char === '}' && --depth === 0) return n + 1
  }
  return source.length
}

/** A page's code without the `submission` its `<Form>` was given, which nothing reads now. */
export function withoutSubmission(source: string): string {
  let out = source
  for (const tag of formTags(source).reverse()) {
    const text = out.slice(tag.start, tag.end)
    const now = text.replace(/\s+submission=\{[^{}]*\}/, '')
    out = out.slice(0, tag.start) + now + out.slice(tag.end)
  }
  return out === source ? source : withoutUnread(out)
}

/** A page's code without a `submission` it takes and never reads. */
export function withoutUnread(source: string): string {
  const code = source.replace(/\/\*[\s\S]*?\*\/|(?<![:\w])\/\/[^\n]*/g, '')
  if (code.match(/\bsubmission\b/g)?.length !== 1) return source
  return source
    .replace(/(\{[^{}]*?)(?:,\s*submission\b(?=\s*,?\s*\})|\bsubmission,\s*)/, '$1')
    .replace(/\(\{\s*submission\s*\}(?=\s*[):])/, '({}')
}

// ------------------------------------------------------------------ class names

/** What a field's class was by its type, and is by its input (story 741). */
const FIELD_CLASSES: Readonly<Record<string, string>> = {
  'crombolo-form__field--shortAnswer': 'crombolo-form__field--text',
  'crombolo-form__field--longAnswer': 'crombolo-form__field--textarea',
  'crombolo-form__field--singleChoice': 'crombolo-form__field--radios',
  'crombolo-form__field--multipleChoice': 'crombolo-form__field--checkboxes',
  'crombolo-form__field--fileUpload': 'crombolo-form__field--upload',
  'crombolo-form__field--dataConsent': 'crombolo-form__field--checkbox',
}
/** What a page of a form shown one at a time was, and is as a step. */
const STEP_CLASSES: Readonly<Record<string, string>> = {
  'crombolo-form__page': 'crombolo-form__step',
  'crombolo-form__page-caption': 'crombolo-form__step-title',
}

/** A class a stylesheet or a component names that a form is no longer drawn with. */
export interface ClassNamed {
  file: string
  line: number
  was: string
  becomes: string
}

/**
 * Each one, at its line. `steps` is whether a form of the site has any, and `kinds` those of field
 * that extensions added to its forms.
 */
export function classesNamed(
  files: Iterable<[string, string]>,
  steps: boolean,
  kinds: readonly string[] = [],
): ClassNamed[] {
  const extensions = Object.fromEntries(
    kinds
      .filter((kind) => !Object.hasOwn(INPUT_WORDS, kind))
      .map((kind) => [`crombolo-form__field--${kind}`, 'crombolo-form__field--extension']),
  )
  const out: ClassNamed[] = []
  for (const [file, source] of files) {
    if (!source.includes('crombolo-form__')) continue
    // A form's own markup may still have a page's frame, where it has no steps.
    const paged = steps && !file.startsWith('components/forms/')
    const all: Record<string, string> = {
      ...FIELD_CLASSES,
      ...extensions,
      ...(paged ? STEP_CLASSES : {}),
    }
    source.split('\n').forEach((line, n) => {
      const seen = new Set<string>()
      for (const [was] of line.matchAll(/crombolo-form__[\w-]+/g)) {
        const becomes = all[was]
        if (!becomes || seen.has(was)) continue
        seen.add(was)
        out.push({ file, line: n + 1, was, becomes })
      }
    })
  }
  return out
}
