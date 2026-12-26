/** A page type in two languages for `content-site.ts` (story 862): a title and blocks of each language's own, and a footer and blocks they share. */
import { systemActor } from '@crombolo/content'
import { ContentTypeRepository, type Db, LanguageRepository } from '@crombolo/data'
import { type CromboloConfig, siteDocumentOperations } from '@crombolo/server'

export const EN = 'en-US'
export const DE = 'de-DE'
const S = "from '@crombolo/crombolo/schema'"

export const BULLETIN: Record<string, string> = {
  'components/content-types/quote.type.ts': `import { blockType, textstring } ${S}
export const quote = blockType({ name: 'Quote', allowInLibrary: true, variesByCulture: true, properties: { words: { type: textstring, name: 'Words', variesByCulture: true }, colour: { type: textstring, name: 'Colour' } } })
`,
  'components/data-types/quotes.type.ts': `import { dataType } ${S}
import { quote } from '../../components/content-types/quote.type.ts'
export const quotes = dataType({ name: 'Quotes', editor: 'Umbraco.BlockList', blocks: [{ element: quote }] })
`,
  'components/content-types/bulletin.type.ts': `import { pageType, textstring } ${S}
import { quotes } from '../../components/data-types/quotes.type.ts'
export const bulletin = pageType({ name: 'Bulletin', allowAtRoot: true, variesByCulture: true, properties: { title: { type: textstring, name: 'Title', variesByCulture: true }, footer: { type: textstring, name: 'Footer' }, own: { type: quotes, name: 'Own', variesByCulture: true }, all: { type: quotes, name: 'All' } } })
`,
}

const KEYS: Record<string, string> = {
  own: '11111111-1111-4111-8111-111111111111',
  all: '22222222-2222-4222-8222-222222222222',
  type: '',
}

/** A block list of one block called "one", with its words in each language. */
export const quote = (where: 'own' | 'all', words: Record<string, string>) => ({
  layout: { 'Umbraco.BlockList': [{ contentKey: KEYS[where], alias: 'one' }] },
  contentData: [
    {
      key: KEYS[where],
      contentTypeKey: KEYS.type,
      values: Object.entries(words).map(([culture, value]) => ({
        alias: 'words',
        culture,
        segment: null,
        value,
      })),
    },
  ],
  settingsData: [],
})

/** A bulletin as a save takes it, with a title in each language. */
export async function bulletinInput(db: Db) {
  const types = new ContentTypeRepository(db)
  const contentTypeKey = (await types.byAlias('bulletin'))?.key as string
  KEYS.type = (await types.byAlias('quote'))?.key as string
  const key = crypto.randomUUID()
  return (titles: { en: string; de: string }, over: { all?: unknown } = {}) => {
    const each = [
      [EN, titles.en, 'One'],
      [DE, titles.de, 'Eins'],
    ] as const
    return {
      key,
      contentTypeKey,
      parentKey: null,
      values: [
        ...each.map(([culture, value]) => ({ alias: 'title', culture, segment: null, value })),
        ...each.map(([culture, , words]) => ({
          alias: 'own',
          culture,
          segment: null,
          value: quote('own', { [culture]: words }),
        })),
        { alias: 'footer', culture: null, segment: null, value: 'Footer' },
        {
          alias: 'all',
          culture: null,
          segment: null,
          value: over.all ?? quote('all', { [EN]: 'One', [DE]: 'Eins' }),
        },
      ],
      variants: each.map(([culture]) => ({ culture, segment: null, name: `Bulletin ${culture}` })),
    }
  }
}

/** A bulletin live in both languages, "Hello" and "Hallo", with an English draft that is not. */
export async function bulletinLive(db: Db, config: CromboloConfig, drafted = true) {
  await new LanguageRepository(db).save({
    isoCode: DE,
    cultureName: 'German',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const { operations } = await siteDocumentOperations(db, config)
  const input = await bulletinInput(db)
  const system = systemActor('test')
  const made = await operations.createAndPublish(system, input({ en: 'Hello', de: 'Hallo' }), null)
  if (!made.ok) throw new Error(made.reason)
  if (!drafted) return { key: made.key, input, operations }
  const draft = await operations.save(
    system,
    made.key,
    input({ en: 'English draft', de: 'Hallo' }),
    { overwrite: true },
  )
  if (!draft.ok) throw new Error(draft.reason)
  return { key: made.key, input, operations }
}

/** Values by property and language, `title@de-DE`. */
export const valuesSaid = (
  values: ReadonlyArray<{ alias: string; culture: string | null; value: unknown }> = [],
): Record<string, unknown> =>
  Object.fromEntries(values.map((v) => [`${v.alias}${v.culture ? `@${v.culture}` : ''}`, v.value]))
