/** Which media type a media item among the content files is of, and whether that varies by language. */
import { extname } from 'node:path'
import { ContentTypeRepository, currentSchemaState, type Db, mediaTypesHere } from '@crombolo/data'
import { createMediaPort } from '../adapters/media.ts'
import type { SeedItem } from './read.ts'
import { schemaLookup } from './values.ts'

export function mediaItemTypes(db: Db, lookup = schemaLookup(db)) {
  const types = new ContentTypeRepository(db, { kind: 'media' })
  const here = mediaTypesHere(db)
  let port: Promise<ReturnType<typeof createMediaPort>> | undefined
  const media = async () => {
    const { version, revision } = await currentSchemaState(db)
    return createMediaPort(db, { nodeState: { version, revision } })
  }
  const typeOf = async (item: SeedItem) => {
    const alias =
      typeof item.data.type === 'string' ? item.data.type : item.folder ? 'Folder' : undefined
    if (alias) return lookup.typeOf('media', alias)
    port ??= media()
    const choices = await (await port).typesForExtension(extname(item.path))
    const choice = choices.find((c) => c.matched) ?? choices[0]
    return choice ? types.byKey(choice.key) : undefined
  }
  return {
    here,
    typeOf,
    varies: async (item: SeedItem) => {
      const type = await typeOf(item)
      return type !== undefined && (await here(type))?.varies === true
    },
  }
}
