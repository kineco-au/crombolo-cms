/**
 * Story 459, before an extension runs: what its manifest and its server half's source say
 * it does that this release refuses. Jobs, schedules and content event handlers, and a site
 * route outside its root, are found in the source by name, as `extension check` and an
 * install find an old event name (story 440); starting it checks what it describes.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  extensionShapeProblems,
  HEADLESS_RETIRED,
  SERVER_DIR,
  underRoot,
} from '@crombolo/backoffice-host/registry'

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
  ]
}
