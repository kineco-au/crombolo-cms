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
import { formsBeforeIn, OLD_LAYOUT_BUNDLE_MESSAGE, OLD_LAYOUT_FOLDERS } from '@crombolo/core'
import { filesBelow } from './actions-before.ts'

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
    const found = statSync(path, { throwIfNoEntry: false })
    if (found?.isDirectory()) files(path, out)
    else if (found && CODE.test(name)) out.push(path)
  }
  return out
}

const HEADLESS: readonly [RegExp, string][] = [
  [/\bjobs\s*:/, 'jobs'],
  [/\bschedules\s*:/, 'schedules'],
  [/\bevents\s*:\s*\{/, 'content event handlers'],
]

const LISTS = /\b(fields|handlers|workflows)\s*:\s*(?=\[)/g
const FORMS = /\bforms\s*:\s*(?=\{\s*(?:\}|(?:fields|handlers|workflows)\b))/g
const TYPED = /\btype\s*:\s*['"`](\w+)/

/** What is between the bracket at `at` and the one that closes it. */
function within(text: string, at: number): string {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if ('{[('.includes(text[i] as string)) depth++
    else if ('}])'.includes(text[i] as string) && --depth === 0) return text.slice(at + 1, i)
  }
  return text.slice(at + 1)
}

/** A list's items as they are written: its commas that are in none of them. */
function itemsOf(list: string): string[] {
  const items: string[] = ['']
  let depth = 0
  for (const character of list) {
    if ('{[('.includes(character)) depth++
    else if ('}])'.includes(character)) depth--
    if (character === ',' && depth === 0) items.push('')
    else items[items.length - 1] += character
  }
  return items.map((item) => item.trim()).filter(Boolean)
}

/**
 * What a server half's source still puts in `forms` (story 750), by each type's name where it is
 * written, else by the name of the definition listed; undefined where it declares none.
 */
export function retiredFormsIn(directory: string): RetiredForms | undefined {
  const sources = files(join(directory, SERVER_DIR)).map((file) => readFileSync(file, 'utf8'))
  const typeOf = (item: string): string => {
    if (!/^[A-Za-z_$][\w$]*$/.test(item)) return TYPED.exec(item)?.[1] ?? item.slice(0, 40)
    const defined = new RegExp(`\\b${item.replaceAll('$', '\\$')}\\b[^=;]*=\\s*(?=\\{)`)
    for (const text of sources) {
      const found = defined.exec(text)
      const type = found && TYPED.exec(within(text, found.index + found[0].length))?.[1]
      if (type) return type
    }
    return item
  }
  const out: RetiredForms = { fields: [], handlers: [] }
  let declares = false
  for (const text of sources)
    for (const found of text.matchAll(FORMS)) {
      declares = true
      const forms = within(text, found.index + found[0].length)
      for (const list of forms.matchAll(LISTS))
        out[list[1] === 'fields' ? 'fields' : 'handlers'].push(
          ...itemsOf(within(forms, list.index + list[0].length)).map(typeOf),
        )
    }
  return declares ? out : undefined
}

const MERGE_CHOICES = /\bmergeChoices['"]?\s*[:,}]/

/**
 * Story 786: the bundles that still ask questions at a merge, by id: those the site's config
 * imports, by what they declare, and the installed ones, by their source.
 */
export function bundlesWithMergeChoices(
  wired: ReadonlyArray<{ id: string }>,
  installed: ReadonlyArray<{ id: string; directory: string }>,
): string[] {
  const declaring = wired.filter(
    (bundle) => (bundle as { mergeChoices?: unknown }).mergeChoices !== undefined,
  )
  const written = installed.filter((pkg) =>
    files(pkg.directory).some((file) => MERGE_CHOICES.test(readFileSync(file, 'utf8'))),
  )
  return [...new Set([...declaring, ...written].map(({ id }) => id))]
}

/** Story 786: what is said of each of them. */
export const mergeChoicesIgnored = (id: string) =>
  `The extension "${id}" still has mergeChoices, which is no longer read: publishing a workspace asks no questions of an extension's now. Remove it, or ask its author to.`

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
    ...formsBeforeProblems(directory),
  ]
}

/** Story 751: a package made before 0.109.0 may carry a form as it was written then. */
function formsBeforeProblems(directory: string): string[] {
  const problem = formsBeforeIn(filesBelow(join(directory, 'components', 'forms'), directory))
  return problem ? [problem] : []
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
