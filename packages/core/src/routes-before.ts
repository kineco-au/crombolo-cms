/**
 * Routes as sites listed them before 0.110.0, as `routes` in `crombolo.config.ts` (story 768), found
 * in the file without running it. Pure.
 */
import { type CodeToken, closingToken, codeTokens, itemsWithin } from './code-tokens.ts'

/** The command that moves them. */
export const MOVE_ROUTES = 'crombolo upgrade check --fix'

/** Where a config's text has `routes`: token indexes, the ends outside. */
export interface RoutesProperty {
  tokens: CodeToken[]
  /** The whole property, without its comma. */
  start: number
  end: number
  /** Its value: `routes` itself where it is written alone. */
  value: number
}

/** The `{` of the object a config exports. */
function exportedObject(tokens: readonly CodeToken[]): number | undefined {
  const is = (n: number, text: string) => tokens[n]?.text === text
  const objectAt = (from: number, seen: readonly string[]): number | undefined => {
    if (is(from, '{')) return from
    if (tokens[from]?.kind !== 'word') return undefined
    if (is(from + 1, '(')) return objectAt(from + 2, seen)
    const name = tokens[from]?.text as string
    if (seen.includes(name)) return undefined
    const declared = tokens.findIndex(
      (token, n) => token.text === name && /^(?:const|let|var)$/.test(tokens[n - 1]?.text ?? ''),
    )
    if (declared < 0) return undefined
    const equals = tokens.findIndex((token, n) => n > declared && token.text === '=')
    return equals < 0 ? undefined : objectAt(equals + 1, [...seen, name])
  }
  const exported = tokens.findIndex(({ text }, n) => text === 'export' && is(n + 1, 'default'))
  return exported < 0 ? undefined : objectAt(exported + 2, [])
}

/** The `routes` of a config, or undefined where it has none that can be read. */
export function routesProperty(source: string): RoutesProperty | undefined {
  const tokens = codeTokens(source)
  const open = tokens && exportedObject(tokens)
  if (!tokens || open === undefined) return undefined
  const found = itemsWithin(tokens, open).filter(
    ([from]) =>
      /^(?:routes|'routes'|"routes")$/.test(tokens[from]?.text ?? '') &&
      tokens[from + 1]?.text !== '(',
  )
  const [one] = found
  if (!one || found.length > 1) return undefined
  const [start, end] = one
  return { tokens, start, end, value: tokens[start + 1]?.text === ':' ? start + 2 : start }
}

/** Whether a config's text lists any route: an empty list is none. */
export function listsRoutes(source: string): boolean {
  const found = routesProperty(source)
  if (!found) return false
  const { tokens, value } = found
  return !(tokens[value]?.text === '[' && closingToken(tokens, value) === value + 1)
}

const CONFIG = /^(?:site\/|code\/)?crombolo\.config\.ts$/

/** Whether a path in a bundle or a change is the site's config. */
export const isSiteConfig = (path: string): boolean => CONFIG.test(path)

/** Why what was made on a release before is not taken, by its config's text; undefined where it may be. */
export const routesBeforeIn = (path: string, source: string): string | undefined =>
  isSiteConfig(path) && listsRoutes(source)
    ? `its ${path} lists routes, as before 0.110.0: upgrade the site it came from first, with \`${MOVE_ROUTES}\` there, and make it again`
    : undefined
