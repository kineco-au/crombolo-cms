/** What this site's media types say of languages, for media arriving from elsewhere (story 581). */
import type { MediaTypeHere } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { WorkspaceScope } from '../workspace-keys.ts'
import { ContentTypeRepository } from './content-types.ts'
import { LanguageRepository } from './languages.ts'

export type MediaTypesHere = (type: {
  key: string
  alias: string
}) => Promise<MediaTypeHere | undefined>

/** Looks a media type up by its key, or else its alias, as Main or a workspace has it. */
export function mediaTypesHere(db: Db, workspace?: WorkspaceScope): MediaTypesHere {
  const types = new ContentTypeRepository(db, {
    kind: 'media',
    ...(workspace ? { workspace } : {}),
  })
  const found = new Map<string, Promise<MediaTypeHere | undefined>>()
  let languages: ReturnType<LanguageRepository['all']> | undefined
  const read = async (key: string, alias: string): Promise<MediaTypeHere | undefined> => {
    const type = (key ? await types.byKey(key) : undefined) ?? (await types.byAlias(alias))
    if (!type) return undefined
    languages ??= new LanguageRepository(db).all()
    const all = await languages
    const varies = type.variesByCulture
    return {
      varies,
      varying: new Set(
        varies
          ? (await types.resolveProperties(type.key)).flatMap((p) =>
              p.variesByCulture ? p.alias : [],
            )
          : [],
      ),
      default: all.find((l) => l.isDefault)?.isoCode ?? null,
      languages: all.map((l) => l.isoCode),
    }
  }
  return ({ key, alias }) => {
    const at = `${key} ${alias}`
    const held = found.get(at) ?? read(key, alias)
    found.set(at, held)
    return held
  }
}
