/** What no command leaves on a page in Main any more (story 1120): a draft, and times of its own. */
import { systemActor } from '@crombolo/content'
import { type Db, DocumentRepository } from '@crombolo/data'
import { type CromboloConfig, siteDocumentOperations } from '@crombolo/server'

/** Saves values of a page, each by its property or `property@culture`, leaving what is live. */
export async function draftInMain(
  db: Db,
  config: CromboloConfig,
  key: string,
  values: Record<string, unknown>,
): Promise<void> {
  const { operations } = await siteDocumentOperations(db, config)
  const page = await operations.repository.byKey(key)
  if (!page) throw new Error(`There is no page ${key}.`)
  const changed = Object.entries(values).map(([named, value]) => {
    const [alias, culture = null] = named.split('@') as [string, string?]
    return { alias, culture, segment: null, value }
  })
  const same = (a: { alias: string; culture: string | null }) => (b: typeof a) =>
    a.alias === b.alias && a.culture === b.culture
  const saved = await operations.save(
    systemActor('test'),
    key,
    {
      key,
      contentTypeKey: page.contentTypeKey,
      parentKey: page.parentKey,
      values: [...page.values.filter((v) => !changed.some(same(v))), ...changed],
      variants: page.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
    },
    { overwrite: true },
  )
  if (!saved.ok) throw new Error(saved.reason)
}

/** Gives a page times to be published and taken down at. */
export async function timesInMain(
  db: Db,
  key: string,
  { at, until, culture = null }: { at?: string; until?: string; culture?: string | null },
): Promise<void> {
  const date = (time?: string) => (time ? new Date(time) : null)
  await new DocumentRepository(db).setSchedule(key, [
    { culture, publishTime: date(at), unpublishTime: date(until) },
  ])
}
