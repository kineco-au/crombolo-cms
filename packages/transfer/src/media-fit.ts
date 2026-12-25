/**
 * Media from a bundle as this site's media types hold it (story 581): a file from before media
 * varied is the default language's, and one language too many for a type here stops the import
 * rather than being dropped. docs/data-model.md, "Media by language".
 */
import { fitMedia, type MediaTypeHere } from '@crombolo/core'
import { type Db, type Finding, LanguageRepository, mediaTypesHere } from '@crombolo/data'
import type { BundleNode, ContentSet } from './model.ts'

export async function fitSetMedia(
  db: Db,
  set: ContentSet,
  /** The media types as the import leaves them, by alias, where the bundle brings its own. */
  after?: ReadonlyMap<string, { varying?: ReadonlySet<string> }>,
): Promise<{ set: ContentSet; findings: Finding[] }> {
  const findings: Finding[] = []
  if (!set.nodes.some((node) => node.kind === 'media')) return { set, findings }
  const here = mediaTypesHere(db)
  const main = (await new LanguageRepository(db).all()).find((l) => l.isDefault)?.isoCode ?? null
  const typeOf = async (type: BundleNode['contentType']): Promise<MediaTypeHere | undefined> => {
    const coming = after?.get(type.alias)
    if (coming)
      return {
        varies: coming.varying !== undefined,
        varying: coming.varying ?? new Set(),
        default: main,
      }
    const found = await here(type)
    // A language the site lacks is said once for the whole bundle.
    return found && { ...found, languages: undefined }
  }
  const nodes: BundleNode[] = []
  for (const node of set.nodes) {
    const type = node.kind === 'media' ? await typeOf(node.contentType) : undefined
    const fitted = type && fitMedia(type, node, (value) => value.property)
    if (fitted && 'refused' in fitted) {
      const name = node.variants[0]?.name ?? node.key
      findings.push({
        kind: 'blocking',
        code: 'media-languages',
        subjectType: 'media',
        subjectKey: node.key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" ${fitted.refused}`,
        link: null,
      })
      nodes.push(node)
    } else nodes.push(fitted ? { ...node, ...fitted } : node)
  }
  return { set: { ...set, nodes }, findings }
}
