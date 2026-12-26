/**
 * What the fields of a page say, for a page an app draws (story 827): every value it may have drawn
 * read as a developer render reads it, with no template. docs/delivery-api.md, "Click to edit in an app".
 */
import type { ReportData, ReportFields } from '@crombolo/common'
import { developerRender } from './component-tracker.ts'
import type { FieldHolder, SaidField } from './developer-fields.ts'
import { heldByShop } from './developer-reads.ts'
import { currentFields, headSays } from './developer-render.ts'
import { drawnData } from './developer-report.ts'
import { PublishedContent } from './model.ts'
import { type BlockGridItem, type BlockItem, PublishedElement, RichTextValue } from './values.ts'

/** A field an app names: of a page, a Library item or a block by its key, or of the page itself. */
export interface NamedField {
  item: string | null
  field: string | null
}

export interface FieldsSaid {
  data: ReportData
  fields: ReportFields
  said: SaidField[]
  /** The mark of the whole of each block, other page and Library item read, by its key. */
  wholes: Map<string, number>
  /** The mark of each field named; undefined for one of something not read here. */
  named: Array<number | undefined>
}

/** How many pages and Library items are read for one page. */
const MOST_ITEMS = 200

const lower = (key: string) => key.toLowerCase()
const isBlock = (value: object): value is BlockItem => 'contentKey' in value && 'content' in value

export async function fieldsSaid(
  page: PublishedContent,
  /** The other pages and Library items it may show something of. */
  others: readonly (PublishedContent | PublishedElement)[],
  { named = [], head = [] }: { named?: readonly NamedField[]; head?: readonly string[] } = {},
): Promise<FieldsSaid> {
  const holders = new Map<string, FieldHolder>()
  const read = new Set<object>()
  /** What is still to be read: what the page picks is added as it is found, and what that picks is not. */
  const waiting: Array<PublishedContent | PublishedElement> = [page, ...others]
  let items = 0

  const element = async (one: PublishedElement, follows: boolean) => {
    if (read.has(one) || (one.name !== null && ++items > MOST_ITEMS)) return
    read.add(one)
    const holder = currentFields()?.fields.holderOf(one)
    if (holder && !holder.settings) holders.set(lower(holder.key), holder)
    await values(one, follows)
  }
  const visit = async (value: unknown, follows: boolean): Promise<void> => {
    if (typeof value !== 'object' || value === null) return
    if (Array.isArray(value)) {
      for (const one of value) await visit(one, follows)
    } else if (value instanceof RichTextValue) await visit(value.blocks, follows)
    else if (value instanceof PublishedElement) await element(value, follows)
    else if (value instanceof PublishedContent) {
      if (follows) waiting.push(value)
    } else if (isBlock(value)) {
      await element(value.content, follows)
      if (value.settings) await element(value.settings, follows)
      for (const area of (value as Partial<BlockGridItem>).areas ?? [])
        await visit(area.items, follows)
    }
  }
  async function values(of: PublishedContent | PublishedElement, follows: boolean) {
    const held = new Map(of.properties.map((property) => [property.alias, property]))
    for (const [alias, property] of held) {
      // The shop is not asked for what no field of the page says.
      if (heldByShop(property)) continue
      try {
        await visit(await of.value(alias), follows)
      } catch {
        // A value that cannot be read is said by nobody.
      }
    }
  }

  const { result, drawing } = await developerRender(async () => {
    const pages = new Set<string>()
    for (const one of waiting) {
      if (one instanceof PublishedElement) {
        await element(one, false)
        continue
      }
      if (pages.has(lower(one.key)) || ++items > MOST_ITEMS) continue
      pages.add(lower(one.key))
      holders.set(lower(one.key), {
        kind: 'page',
        key: one.key,
        type: one.contentType.alias,
        culture: one.culture,
      })
      await values(one, one === page)
    }
    for (const text of head) headSays(text)
    const { fields } = currentFields() as NonNullable<ReturnType<typeof currentFields>>
    return {
      said: fields.everySaid(),
      wholes: new Map(
        [...holders].flatMap(([key, holder]) =>
          key === lower(page.key) ? [] : [[key, fields.named(holder)] as const],
        ),
      ),
      named: named.map(({ item, field }) => {
        const holder = holders.get(lower(item ?? page.key))
        return holder && fields.named(holder, field ?? undefined)
      }),
    }
  })
  return { ...result, data: await drawnData(page, drawing), fields: drawing.fields.report }
}
