/**
 * Story 459, before an extension runs: what its manifest and its server half's source say
 * it does that this release refuses. Jobs, schedules and content event handlers, and a site
 * route outside its root, are found in the source by name, as `extension check` and an
 * install find an old event name (story 440); starting it checks what it describes.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  extensionShapeProblems,
  HEADLESS_RETIRED,
  SERVER_DIR,
  underRoot,
} from '@crombolo/backoffice-host/registry'
import { OLD_LAYOUT_BUNDLE_MESSAGE, OLD_LAYOUT_FOLDERS } from '@crombolo/core'

import { formsRetired, type RetiredForms } from './bundle-fields.ts'

const CODE = /\.(m?[jt]sx?|cjs)$/

function files(dir: string, out: string[] = []): string[] {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return out
  }
  for (const name of names) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files(path, out)
    else if (CODE.test(name)) out.push(path)
  }
  return out
}

const HEADLESS: readonly [RegExp, string][] = [
  [/\bjobs\s*:/, 'jobs'],
  [/\bschedules\s*:/, 'schedules'],
  [/\bevents\s*:\s*\{/, 'content event handlers'],
]

const LISTED = /\b(fields|handlers|workflows)\s*:\s*\[([^\]]*)\]/g
const FORMS = /\bforms\s*:\s*(?=\{\s*(?:\}|(?:fields|handlers|workflows)\b))/g

/** Where the braces opened at `at` close. */
function closing(text: string, at: number): number {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i + 1
  }
  return text.length
}

/**
 * What a server half's source still puts in `forms` (story 750), by each type's name where it is
 * written, else by the name of the definition listed; undefined where it declares none.
 */
export function retiredFormsIn(directory: string): RetiredForms | undefined {
  const sources = files(join(directory, SERVER_DIR)).map((file) => readFileSync(file, 'utf8'))
  const typeOf = (name: string): string => {
    const said = new RegExp(`\\b${name}\\b[^=;]*=\\s*\\{[^}]*?\\btype\\s*:\\s*['"\`](\\w+)`)
    for (const text of sources) {
      const type = said.exec(text)?.[1]
      if (type) return type
    }
    return name
  }
  const out: RetiredForms = { fields: [], handlers: [] }
  let declares = false
  for (const text of sources)
    for (const found of text.matchAll(FORMS)) {
      declares = true
      const open = found.index + found[0].length
      for (const [, list, items = ''] of text.slice(open, closing(text, open)).matchAll(LISTED)) {
        const written = [...items.matchAll(/\btype\s*:\s*['"`](\w+)/g)].map(
          ([, type]) => type ?? '',
        )
        const named = [...items.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*(?=,|$)/g)].map(
          ([, name]) => typeOf(name ?? ''),
        )
        out[list === 'fields' ? 'fields' : 'handlers'].push(...written, ...named)
      }
    }
  return declares ? out : undefined
}

/** A site route's path as written: `route('/shop/cart', …)`, a string with nothing computed in it. */
const SITE_ROUTE = /\broute\s*(?:<[^>]*>)?\s*\(\s*(['"`])(\/[^'"`$]*)\1/g

/** What its server half's source declares that it may not: headless work, a route outside its root. */
export function extensionSourceProblems(directory: string, root: string | undefined): string[] {
  const problems: string[] = []
  for (const file of files(join(directory, SERVER_DIR))) {
    const text = readFileSync(file, 'utf8')
    const name = relative(directory, file)
    const found = HEADLESS.filter(([pattern]) => pattern.test(text)).map(([, what]) => what)
    if (found.length > 0)
      problems.push(`${name} declares ${found.join(', ')}, and ${HEADLESS_RETIRED}`)
    for (const [, , path] of text.matchAll(SITE_ROUTE))
      if (!root)
        problems.push(
          `${name} answers ${path} on the site, and the package declares no "crombolo.root" for it to answer under`,
        )
      else if (!underRoot(root, path as string))
        problems.push(`${name} answers ${path} on the site, which is outside its root, ${root}`)
  }
  return problems
}

/** Story 750: a package that adds to forms as bundles did before 0.109. */
function retiredFormsProblems(directory: string): string[] {
  const forms = retiredFormsIn(directory)
  return forms ? [formsRetired(forms)] : []
}

/** Everything story 459 refuses in a package on this machine: its manifest's, then its source's. */
export function extensionPackageProblems(
  directory: string,
  field: { bundleType?: unknown; permissions?: unknown; root?: unknown; content?: unknown },
): string[] {
  if (field.bundleType !== 'extension') return []
  const root = (field.root as { path?: unknown } | undefined)?.path
  return [
    ...extensionShapeProblems(field, directory),
    ...extensionSourceProblems(directory, typeof root === 'string' ? root : undefined),
    ...retiredFormsProblems(directory),
    ...oldLayoutProblems(directory),
  ]
}

/** Story 521: a package made before 0.94 keeps definitions in folders nothing reads now. */
function oldLayoutProblems(directory: string): string[] {
  const held = Object.keys(OLD_LAYOUT_FOLDERS).filter((folder) => {
    const at = join(directory, ...folder.split('/'))
    return existsSync(at) && readdirSync(at).length > 0
  })
  return held.length > 0
    ? [`${OLD_LAYOUT_BUNDLE_MESSAGE}: ${held.map((f) => `${f}/`).join(', ')}`]
    : []
}
