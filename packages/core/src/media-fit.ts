/**
 * A media item from another site, or from a bundle, as this site's media type holds it
 * (story 581): the two may differ in whether the type varies by language, in which of its
 * properties do, and in which language is the default.
 * docs/data-model.md, "Media by language".
 */
import { isNamed } from './media-languages.ts'

/** What a site's media type says of languages. */
export interface MediaTypeHere {
  varies: boolean
  /** The aliases of the properties marked to vary. */
  varying: ReadonlySet<string>
  /** The site's default language. */
  default: string | null
  /** The site's languages, where one it lacks is to be refused. */
  languages?: readonly string[] | undefined
}

interface Value {
  culture: string | null
  segment: string | null
  value: unknown
}

export type FittedMedia<N, V> =
  | { variants: N[]; values: V[] }
  /** What would be lost, for whoever moves it to put right. */
  | { refused: string }

const same = (a: string | null, b: string | null) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase()

/** An item as `type` holds it, `aliasOf` naming each value's property. Pure. */
export function fitMedia<
  N extends { culture: string | null; name: string },
  V extends Value & { environment?: string | null },
>(
  type: MediaTypeHere,
  item: { variants: readonly N[]; values: readonly V[] },
  aliasOf: (value: V) => string,
): FittedMedia<N, V> {
  const slot = (value: V) =>
    [aliasOf(value), value.segment ?? '', value.environment ?? ''].join('\u0000')
  const languages = item.variants.filter((v) => v.culture !== null && isNamed(v.name))
  if (!type.varies) {
    if (languages.length === 0) return { variants: [...item.variants], values: [...item.values] }
    if (languages.length > 1)
      return {
        refused: `is in ${languages.map((v) => v.culture).join(', ')}, and its media type does not vary by language here`,
      }
    const [only] = languages as [N]
    const own = item.values.filter((v) => v.culture !== null && same(v.culture, only.culture))
    const theirs = new Set(own.map(slot))
    return {
      variants: [{ ...only, culture: null }],
      values: [
        ...own.map((v) => ({ ...v, culture: null })),
        ...item.values.filter((v) => v.culture === null && !theirs.has(slot(v))),
      ],
    }
  }

  const lacks = [...item.variants, ...item.values].find(
    (each) => each.culture !== null && type.languages?.every((iso) => !same(iso, each.culture)),
  )
  if (lacks) return { refused: `is in ${lacks.culture}, a language this site does not have` }
  const main = type.default
  const variants =
    languages.length > 0 || main === null
      ? item.variants.filter((v) => v.culture !== null || main === null)
      : item.variants.slice(0, 1).map((v) => ({ ...v, culture: main }))
  const cultures = variants.flatMap((v) => (v.culture !== null && isNamed(v.name) ? v.culture : []))
  const values: V[] = []
  const shared = new Map<string, V>()
  for (const value of item.values) {
    if (type.varying.has(aliasOf(value))) {
      if (value.culture !== null) values.push(value)
      else
        for (const culture of cultures)
          if (!item.values.some((v) => slot(v) === slot(value) && same(v.culture, culture)))
            values.push({ ...value, culture })
      continue
    }
    const held = shared.get(slot(value))
    if (held && JSON.stringify(held.value) !== JSON.stringify(value.value))
      return {
        refused: `has its own "${aliasOf(value)}" in each language, which its media type here has once for all of them`,
      }
    if (!held) shared.set(slot(value), { ...value, culture: null })
  }
  return { variants, values: [...values, ...shared.values()] }
}
