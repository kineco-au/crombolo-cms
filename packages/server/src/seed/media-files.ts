/**
 * A media item's files among a site's content files, one for each language it is in
 * (story 581): `bottle.jpg` is the default language's, `bottle.de-DE.jpg` German's, and
 * `bottle.jpg.ts` the sidecar of both. docs/bundles.md, "Media".
 */
import { extname } from 'node:path'
import type { SeedFinding, SeedItem } from './read.ts'

const TAGGED = [
  /^(.+)\.([a-z]{2,3}(?:-[a-z0-9]{2,8})*)(\.[^.]+)$/i,
  // One with no extension says its region or script, as any other would be read as a language's.
  /^(.+)\.([a-z]{2,3}(?:-[a-z0-9]{2,8})+)()$/i,
]
/** A language with its region or script, which no ordinary word in a file name is written as. */
const REGIONAL = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))$/

/** What a media item's own properties are, which its file stands for in a seed. */
export const FILE_PROPERTIES = new Set([
  'umbracoFile',
  'umbracoWidth',
  'umbracoHeight',
  'umbracoBytes',
  'umbracoExtension',
])

const nameIn = (path: string) => path.split('/').at(-1) as string
const stemOf = (name: string) => name.slice(0, name.length - extname(name).length)

/** The item and the language a file's name says it is of, if it reads as one. Pure. */
export function languageInName(
  name: string,
): { stem: string; base: string; culture: string } | undefined {
  const [, stem, culture, ext = ''] = TAGGED[0]?.exec(name) ?? TAGGED[1]?.exec(name) ?? []
  return stem && culture ? { stem, base: `${stem}${ext}`, culture } : undefined
}

/** A language's file as it is written beside the default's. Pure. */
export const languageFileName = (base: string, culture: string, ext = extname(base)) =>
  `${stemOf(base)}.${culture}${ext}`

/**
 * The items with each language's file put with the one it is of, where the media type varies.
 * A file with a sidecar of its own is an item of its own, whatever its name. Pure but for `varies`.
 */
export async function groupMediaLanguages(
  items: readonly SeedItem[],
  site: {
    /** Each of the site's languages by its code in lower case. */
    languages: ReadonlyMap<string, string>
    varies: (item: SeedItem) => Promise<boolean>
  },
): Promise<{ items: SeedItem[]; findings: SeedFinding[] }> {
  const findings: SeedFinding[] = []
  const shown = (item: SeedItem) => `content/media/${item.path}`
  const say = (item: SeedItem, code: string, message: string) =>
    findings.push({ file: item.file ?? shown(item), line: 1, code, message })
  const files = items.filter((item) => item.kind === 'media' && !item.folder)
  const inFolder = new Map<string, SeedItem[]>()
  for (const item of files) {
    const folder = item.parent ?? ''
    inFolder.set(folder, [...(inFolder.get(folder) ?? []), item])
  }
  const gone = new Set<SeedItem>()
  const made: SeedItem[] = []
  for (const item of files) {
    const tag = item.source && !item.file ? languageInName(nameIn(item.path)) : undefined
    if (!tag) continue
    const known = site.languages.get(tag.culture.toLowerCase())
    if (!known && !REGIONAL.test(tag.culture)) continue
    const beside = (inFolder.get(item.parent ?? '') ?? []).filter((i) => i !== item && !gone.has(i))
    const exact = beside.find((i) => nameIn(i.path) === tag.base)
    const owners = exact ? [exact] : beside.filter((i) => stemOf(nameIn(i.path)) === tag.stem)
    const varying: SeedItem[] = []
    for (const owner of owners) if (await site.varies(owner)) varying.push(owner)
    if (varying.length === 0 && (owners.length > 0 || !(await site.varies(item)))) continue
    if (!known) {
      say(item, 'language-missing', `there is no language "${tag.culture}" here`)
      gone.add(item)
      continue
    }
    if (varying.length > 1) {
      say(
        item,
        'which-item',
        `it could be ${varying.map((i) => nameIn(i.path)).join("'s or ")}'s: give it the extension of the one it is of`,
      )
      gone.add(item)
      continue
    }
    if (varying[0]?.languages?.some((each) => each.culture === known)) {
      say(item, 'duplicate-language', `${nameIn(varying[0].path)} has another file for ${known}`)
      gone.add(item)
      continue
    }
    let owner = varying[0]
    if (!owner) {
      owner = {
        ...item,
        path: item.parent ? `${item.parent}/${tag.base}` : tag.base,
        source: undefined,
      }
      made.push(owner)
      inFolder.set(item.parent ?? '', [...beside, owner])
    }
    owner.languages = [
      ...(owner.languages ?? []),
      { culture: known, source: item.source as string },
    ]
    gone.add(item)
  }
  for (const item of files)
    if (!item.source && !item.languages) {
      say(item, 'orphan-sidecar', `there is no ${nameIn(item.path)} beside this sidecar`)
      gone.add(item)
    }
  return { items: [...items.filter((item) => !gone.has(item)), ...made], findings }
}
