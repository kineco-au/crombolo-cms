/** What still uses a language, which deleting it would take or fail on (story 838). */
import { ContentVariation, ENVIRONMENT_VARIATION, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'

const PAGES = [
  ObjectTypes.Document,
  ObjectTypes.WorkspaceDocument,
  ObjectTypes.DocumentBlueprint,
  ObjectTypes.WorkspaceDocumentBlueprint,
]
const LIBRARY = [ObjectTypes.Element, ObjectTypes.WorkspaceElement]
const MEDIA = [ObjectTypes.Media, ObjectTypes.WorkspaceMedia]

export interface LanguageUse {
  pages: number
  libraryItems: number
  media: number
  words: number
  hostNames: number
  schedules: number
  groups: string[]
}

const count = (rows: ReadonlyArray<{ n: unknown }>) => Number(rows[0]?.n ?? 0)

/** Everything using a language, earlier versions, the recycle bin and open workspaces among it. */
export async function languageUse(db: Db, languageId: number): Promise<LanguageUse> {
  const named = async (table: 'domain' | 'content_schedule') =>
    count(
      await db.q
        .selectFrom(table)
        .select((eb) => eb.fn.countAll().as('n'))
        .where('language_id', '=', languageId)
        .execute(),
    )
  const items = async (kinds: string[]) =>
    count(
      await db.q
        .selectFrom('node as n')
        .select((eb) => eb.fn.countAll().as('n'))
        .where('n.node_object_type', 'in', kinds)
        .where((eb) =>
          eb.or([
            eb(
              'n.id',
              'in',
              eb
                .selectFrom('document_culture_variation')
                .select('node_id')
                .where('language_id', '=', languageId),
            ),
            eb(
              'n.id',
              'in',
              eb
                .selectFrom('property_value')
                .select('node_id')
                .where('language_id', '=', languageId),
            ),
            eb(
              'n.id',
              'in',
              eb
                .selectFrom('content_version_culture_variation as c')
                .innerJoin('content_version as v', 'v.id', 'c.version_id')
                .select('v.node_id')
                .where('c.language_id', '=', languageId),
            ),
          ]),
        )
        .execute(),
    )
  // Of a type that varies now: one that stopped keeps its languages for its return, uncounted.
  const media = count(
    await db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('content_type as t', 't.node_id', 'c.content_type_id')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('n.node_object_type', 'in', MEDIA)
      .where('t.variations', 'in', [
        ContentVariation.Culture,
        ContentVariation.Culture | ENVIRONMENT_VARIATION,
      ])
      .where((eb) =>
        eb.or([
          eb(
            'n.id',
            'in',
            eb
              .selectFrom('document_culture_variation')
              .select('node_id')
              .where('language_id', '=', languageId)
              .where('name', '<>', ''),
          ),
          eb(
            'n.id',
            'in',
            eb
              .selectFrom('workspace_document_culture')
              .select('node_id')
              .where('language_id', '=', languageId)
              .where('name', '<>', ''),
          ),
          eb(
            'n.id',
            'in',
            eb.selectFrom('property_value').select('node_id').where('language_id', '=', languageId),
          ),
        ]),
      )
      .execute(),
  )
  const words = count(
    await db.q
      .selectFrom('dictionary_text')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('language_id', '=', languageId)
      .where('value', '<>', '')
      .execute(),
  )
  const groups = await db.q
    .selectFrom('user_group_language as gl')
    .innerJoin('user_group as g', 'g.id', 'gl.user_group_id')
    .select('g.name')
    .where('gl.language_id', '=', languageId)
    .orderBy('g.name')
    .execute()
  return {
    pages: await items(PAGES),
    libraryItems: await items(LIBRARY),
    media,
    words,
    hostNames: await named('domain'),
    schedules: await named('content_schedule'),
    groups: groups.map((g) => String(g.name)),
  }
}

const some = (n: number, one: string, many = `${one}s`) =>
  n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]

const listed = (parts: readonly string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`

/** Why a language may not be deleted, or undefined where nothing uses it. Pure. */
export function languageUseWords(name: string, use: LanguageUse): string | undefined {
  const parts = [
    ...some(use.pages, 'page'),
    ...some(use.libraryItems, 'Library item'),
    ...some(use.media, 'media item'),
    ...some(use.words, 'dictionary word'),
    ...some(use.hostNames, 'host name'),
    ...some(use.schedules, 'schedule'),
    ...(use.groups.length > 0
      ? [
          `the user group${use.groups.length === 1 ? '' : 's'} ${listed(use.groups.map((g) => `"${g}"`))}`,
        ]
      : []),
  ]
  if (parts.length === 0) return undefined
  const versions = use.pages + use.libraryItems + use.media > 0
  return `${name} is used by ${listed(parts)}.${versions ? ' Earlier versions and the recycle bin count.' : ''}`
}
