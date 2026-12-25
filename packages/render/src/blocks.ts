/**
 * Blocks render their own components (story 184). `<Blocks items={…} />` renders
 * each block of a Block List, Block Grid or Single Block with its element type's template,
 * the file of its alias under `components/content-types/` (story 520), so a new kind of block is one new file, not an edit to every
 * template that lists blocks. A grid renders Umbraco's block-grid markup, so its
 * default stylesheet and CSS written for it apply unchanged.
 */
import { blockComponentLoader, isPreview } from './context.ts'
import type { PropertiesFor } from './definitions.ts'
import { drawnMarkup, markedText, recordDrawn } from './developer-render.ts'
import { escapeHtml, RawHtml } from './html.ts'
import { type Child, renderChild } from './jsx-runtime.ts'
import type {
  BlockGridArea,
  BlockGridItem,
  BlockItem,
  PublishedElement,
  TypedElement,
} from './values.ts'

/** What a block's component is given. */
// biome-ignore lint/suspicious/noExplicitAny: an untyped block, as `TypedElement` defaults to.
export type BlockProps<Content = any, Settings = any> = BlockPropsOf<
  PropertiesFor<Content>,
  PropertiesFor<Settings>
>

/** `BlockProps`, by the block's properties. */
// biome-ignore lint/suspicious/noExplicitAny: as `BlockProps`.
export interface BlockPropsOf<Content = any, Settings = any> {
  content: TypedElement<Content>
  settings: TypedElement<Settings> | null
  /** The block itself: its keys, and in a grid its spans and areas. */
  block: BlockItem | BlockGridItem
  /** In a grid, the block's areas, rendered: put `{children}` where they go. */
  children?: RawHtml
}

// biome-ignore lint/suspicious/noExplicitAny: a block component takes whichever props it declares.
type BlockComponent = (props: BlockProps<any, any>) => Child | Promise<Child>

export interface BlocksProps {
  /**
   * A Block List or Block Grid property's value: `model.value('sections')`; or a
   * Single Block's, the one block or null (story 345).
   */
  items: readonly BlockItem[] | BlockItem | null | undefined
  /** Components for some element types, in place of their templates, here only. */
  components?: Readonly<Record<string, BlockComponent>>
  /** A grid's columns, when its value does not carry them; 12 otherwise. */
  columns?: number
}

const isGrid = (items: readonly BlockItem[]): items is readonly BlockGridItem[] =>
  items.some((item) => 'areas' in item && Array.isArray((item as BlockGridItem).areas))

const aliasOf = (element: PublishedElement) => element.contentType.alias ?? ''

const css = (vars: Record<string, number>) =>
  Object.entries(vars)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ')

/** Renders each block with its own component. */
export async function Blocks(props: BlocksProps): Promise<RawHtml> {
  const items = Array.isArray(props.items)
    ? (props.items as readonly BlockItem[])
    : props.items
      ? [props.items as BlockItem]
      : []
  if (items.length === 0) return new RawHtml('')
  if (!isGrid(items)) {
    const parts = await Promise.all(items.map((item) => renderBlock(item, props.components)))
    return drawnMarkup(parts.join(''))
  }
  const columns = props.columns ?? (items as Partial<{ gridColumns: number }>).gridColumns ?? 12
  return drawnMarkup(
    `<div class="umb-block-grid" data-grid-columns="${columns}" style="${css({ '--umb-block-grid--grid-columns': columns })}">${await layout(items, columns, props.components)}</div>`,
  )
}

/** One grid level: the container and its items, each with its areas. */
async function layout(
  items: readonly BlockGridItem[],
  columns: number,
  components: BlocksProps['components'],
): Promise<string> {
  const rendered = await Promise.all(
    items.map(async (item) => {
      const columnSpan = item.columnSpan ?? columns
      const rowSpan = item.rowSpan ?? 1
      const areaColumns = item.areaGridColumns ?? columns
      const areas =
        item.areas.length > 0
          ? `<div class="umb-block-grid__area-container" style="${css({ '--umb-block-grid--area-grid-columns': areaColumns })}">${(
              await Promise.all(item.areas.map((area) => areaHtml(area, areaColumns, components)))
            ).join('')}</div>`
          : ''
      const alias = escapeHtml(aliasOf(item.content))
      const inner = await renderBlock(item, components, areas ? drawnMarkup(areas) : undefined)
      return `<div class="umb-block-grid__layout-item" data-content-element-type-alias="${alias}" data-content-element-type-key="${escapeHtml(item.content.contentType.key)}" data-element-key="${escapeHtml(item.contentKey)}" data-col-span="${columnSpan}" data-row-span="${rowSpan}" style="${css({ '--umb-block-grid--item-column-span': columnSpan, '--umb-block-grid--item-row-span': rowSpan })}">${inner}</div>`
    }),
  )
  return `<div class="umb-block-grid__layout-container">${rendered.join('')}</div>`
}

async function areaHtml(
  area: BlockGridArea,
  columns: number,
  components: BlocksProps['components'],
): Promise<string> {
  const columnSpan = area.columnSpan ?? columns
  const rowSpan = area.rowSpan ?? 1
  const alias = area.alias === null ? '' : ` data-area-alias="${escapeHtml(area.alias)}"`
  return `<div class="umb-block-grid__area"${alias} data-area-col-span="${columnSpan}" data-area-row-span="${rowSpan}" style="${css({ '--umb-block-grid--grid-columns': columnSpan, '--umb-block-grid--area-column-span': columnSpan, '--umb-block-grid--area-row-span': rowSpan })}">${await layout(area.items, columnSpan, components)}</div>`
}

/** A block through its component, or nothing (a placeholder in preview) when it has none. */
async function renderBlock(
  item: BlockItem,
  components: BlocksProps['components'],
  children?: RawHtml,
): Promise<string> {
  const alias = aliasOf(item.content)
  const inside = children ? markedText(children) : ''
  const of = { kind: 'block' as const, key: item.contentKey, type: alias || null }
  const component =
    (alias ? components?.[alias] : undefined) ??
    (alias ? await blockComponentLoader()?.(alias) : undefined)
  if (!component) {
    if (!isPreview()) return inside
    const file = `components/content-types/${alias || '<element type>'}.tsx`
    const missing = `<div class="crombolo-block-missing" style="padding: 12px; border: 1px dashed #b45309; color: #b45309; font: 14px sans-serif;">No component renders the “${escapeHtml(alias || 'unknown')}” block. Create <code>${escapeHtml(file)}</code>. Visitors see nothing here.</div>${inside}`
    return recordDrawn(
      { kind: 'block', name: alias, alias, missing: true, props: {}, of, block: item },
      () => missing,
    )
  }
  const props: BlockProps = {
    content: item.content as BlockProps['content'],
    settings: item.settings as BlockProps['settings'],
    block: item,
    ...(children ? { children } : {}),
  }
  return recordDrawn(
    {
      kind: 'block',
      type: component,
      alias,
      props: props as unknown as Record<string, unknown>,
      of,
      block: item,
    },
    () => renderChild((component as BlockComponent)(props) as Child),
  )
}
