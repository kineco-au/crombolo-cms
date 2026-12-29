/**
 * A page's blocks as the commands change them (story 253): the stored block
 * value edited in place, so what a command does not touch stays exactly as it
 * was. A block is named by its alias or its key. A block list, a single block, and a block
 * grid's top level; a grid's areas and blocks inside a block are not reached.
 */
import {
  BLOCK_VALUE_EDITORS,
  type ContentTypeAggregate,
  type DocumentValue,
  normaliseUuid,
  SINGLE_BLOCK_EDITOR_ALIAS,
} from '@crombolo/core'
import type { NameTaken } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import { BLOCK_ALIAS, typedValue } from '../seed/values.ts'
import type { ContentAsked } from './asked.ts'
import { needSection } from './library.ts'
import { chosenKey } from './made.ts'
import {
  type FoundPage,
  findPage,
  languageNamed,
  languagesPublished,
  type PageSite,
  type Sets,
  savePage,
  withPages,
} from './pages.ts'

type Data = Record<string, unknown>
const isRecord = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

interface BlockList {
  page: FoundPage
  property: string
  editor: string
  culture: string | null
  value: { layout: Data; contentData: Data[]; settingsData: Data[]; expose?: Data[] }
  /** The list's own entries, in order. */
  layout: Data[]
  /** What the data type offers: each block's element type and its settings type. */
  offered: Array<{ content: string; settings: string | null }>
}

/** The site's pages, for whoever holds the section their blocks are changed in. */
async function withBlocks<T>(asked: ContentAsked, work: (site: PageSite) => Promise<T>) {
  needSection(asked.person, false)
  return withPages(asked, work)
}

/** A page's block list or grid, by its property's alias, as it is stored. */
async function blockListOf(
  site: PageSite,
  ref: string,
  property: string,
  culture: string | null,
): Promise<BlockList> {
  const page = await findPage(site, ref)
  const editor = page.editors.get(property)
  if (!editor)
    throw new CommandRefusal(
      'not_found',
      `"${page.type.alias}" has no property "${property}".`,
      `\`crombolo types show ${page.type.alias}\` lists its properties.`,
    )
  if (!BLOCK_VALUE_EDITORS.has(editor.editor))
    throw new CommandRefusal('refused', `"${property}" is not a block list, grid or single block.`)
  const at = editor.variesByCulture ? (culture ?? site.languages[0] ?? null) : null
  const stored = page.doc.values.find(
    (v) => v.alias === property && v.culture === at && v.segment === null,
  )?.value
  const raw = isRecord(stored) ? stored : {}
  const layoutAlias = editor.editor
  const layouts = isRecord(raw.layout) ? raw.layout : {}
  const layout = Array.isArray(layouts[layoutAlias]) ? (layouts[layoutAlias] as Data[]) : []
  const blocks = Array.isArray(editor.config.blocks) ? (editor.config.blocks as Data[]) : []
  return {
    page,
    property,
    editor: editor.editor,
    culture: at,
    value: {
      layout: { ...layouts, [layoutAlias]: layout },
      contentData: Array.isArray(raw.contentData) ? (raw.contentData as Data[]) : [],
      settingsData: Array.isArray(raw.settingsData) ? (raw.settingsData as Data[]) : [],
      ...(Array.isArray(raw.expose) ? { expose: raw.expose as Data[] } : {}),
    },
    layout,
    offered: blocks.flatMap((b) =>
      typeof b.contentElementTypeKey === 'string'
        ? [
            {
              content: normaliseUuid(b.contentElementTypeKey),
              settings:
                typeof b.settingsElementTypeKey === 'string'
                  ? normaliseUuid(b.settingsElementTypeKey)
                  : null,
            },
          ]
        : [],
    ),
  }
}

/** Whether the property is a Single Block, which holds one block (story 345). */
const isSingle = (list: BlockList): boolean => list.editor === SINGLE_BLOCK_EDITOR_ALIAS

/**
 * Takes a block and its data out of the list; what `remove` does, and what `add`
 * does first on a Single Block, whose new block replaces the one there.
 */
function takeOut(list: BlockList, index: number): Record<string, unknown> | undefined {
  const [item] = list.layout.splice(index, 1)
  list.value.contentData = list.value.contentData.filter((d) => d.key !== item?.contentKey)
  list.value.settingsData = list.value.settingsData.filter((d) => d.key !== item?.settingsKey)
  if (list.value.expose)
    list.value.expose = list.value.expose.filter((e) => e.contentKey !== item?.contentKey)
  return item
}

/** Where in the list a block an alias or key names is; refused, listing them, when none is. */
function indexOfBlock(list: BlockList, ref: string): number {
  const wanted = ref.toLowerCase()
  const index = list.layout.findIndex(
    (item) =>
      (typeof item.alias === 'string' && item.alias.toLowerCase() === wanted) ||
      (typeof item.contentKey === 'string' && item.contentKey.toLowerCase() === wanted),
  )
  if (index < 0)
    throw new CommandRefusal(
      'not_found',
      `"${list.property}" has no block "${ref}".`,
      `\`crombolo content show ${list.page.path}\` lists its blocks, with their aliases and keys.`,
    )
  return index
}

/** An alias for a block, checked against the list's others; "" for none. */
function checkedAlias(list: BlockList, alias: string, except?: number): string | undefined {
  if (alias === '') return undefined
  if (!BLOCK_ALIAS.test(alias))
    throw new CommandRefusal(
      'usage',
      `"${alias}" is not a block alias: letters, digits, - and _, starting with a letter.`,
    )
  if (
    list.layout.some(
      (item, i) =>
        i !== except &&
        typeof item.alias === 'string' &&
        item.alias.toLowerCase() === alias.toLowerCase(),
    )
  )
    throw new CommandRefusal(
      'refused',
      `Nothing was changed: another block here is called "${alias}".`,
    )
  return alias
}

/** An element's values from `--set`, each read by its property's editor. */
async function elementValuesOf(
  site: PageSite,
  element: ContentTypeAggregate,
  sets: Sets,
  owner: string,
): Promise<Array<{ alias: string; value: unknown }>> {
  const editors = await site.lookup.editorsOf('document', element)
  const raw: Data = {}
  for (const [alias, text] of sets) {
    const property = editors.get(alias)
    if (!property)
      throw new CommandRefusal(
        'refused',
        `Nothing was changed: "${element.alias}" has no property "${alias}".`,
      )
    raw[alias] = typedValue(property.editor, text)
  }
  const converted = await site.writer.elementValues(element, raw, owner, element.alias)
  if (!converted.ok)
    throw new CommandRefusal('refused', `Nothing was changed: ${converted.message}.`)
  return converted.value as Array<{ alias: string; value: unknown }>
}

/** Values merged into a block's own: each set replaces its alias's, each unset is taken away. */
function mergedValues(
  existing: unknown,
  set: ReadonlyArray<{ alias: string; value: unknown }>,
  unset: readonly string[] = [],
): Data[] {
  const out = (Array.isArray(existing) ? (existing as Data[]) : []).filter(
    (v) => !unset.includes(String(v.alias)) && !set.some((s) => s.alias === v.alias),
  )
  return [...out, ...set]
}

/** Where a block goes in its list: before or after another, first or last. */
function placeIn(list: BlockList, place: BlockPlace, moving?: number): number {
  // A Single Block has one place (story 345).
  if (isSingle(list)) return 0
  const length = list.layout.length - (moving === undefined ? 0 : 1)
  if (place.first) return 0
  if (place.before || place.after) {
    const other = indexOfBlock(list, (place.before ?? place.after) as string)
    if (other === moving)
      throw new CommandRefusal('usage', 'A block cannot be placed before or after itself.')
    const at = moving !== undefined && other > moving ? other - 1 : other
    return place.before ? at : at + 1
  }
  return length
}

/** Where a block goes: before or after another, by its alias or key, first, or last. */
export interface BlockPlace {
  before?: string
  after?: string
  first?: boolean
  last?: boolean
}

/** The blocks to change: a page's property, in the language named or the site's first. */
interface BlockWrite {
  page: string
  property: string
  culture?: string
  publish?: boolean
  dryRun?: boolean
}

export interface BlocksChanged {
  /** The page. */
  key: string
  path: string
  changed: boolean
  published: boolean
  /** The languages published; none for a page the same in every language. */
  cultures: string[]
  workspace: string | null
  /** The names the page took for want of its own. */
  named: NameTaken[]
}

const listFor = (site: PageSite, input: BlockWrite) =>
  blockListOf(
    site,
    input.page,
    input.property,
    input.culture === undefined ? null : languageNamed(site, input.culture),
  )

const publishedOf = (site: PageSite, { page }: BlockList, input: BlockWrite) =>
  input.publish
    ? languagesPublished(
        page.type,
        page.doc.variants,
        input.culture === undefined ? undefined : languageNamed(site, input.culture),
      )
    : []

/** The list saved back into the page's values, and the page saved; a dry run saves nothing. */
async function saveBlockList(
  asked: ContentAsked,
  site: PageSite,
  list: BlockList,
  input: BlockWrite,
): Promise<BlocksChanged> {
  const { doc, path } = list.page
  const answer = { key: doc.key, path, workspace: site.place.name }
  const value = {
    ...list.value,
    layout: { ...list.value.layout, [list.editor]: list.layout },
  }
  const values: DocumentValue[] = doc.values
    .filter((v) => !(v.alias === list.property && v.culture === list.culture && v.segment === null))
    .map(({ alias, culture, segment, environment, value }) => ({
      alias,
      culture,
      segment,
      ...(environment ? { environment } : {}),
      value,
    }))
  values.push({ alias: list.property, culture: list.culture, segment: null, value })
  const publish = input.publish === true
  const cultures = publishedOf(site, list, input)
  const named = await savePage(
    asked,
    site,
    doc.key,
    {
      key: doc.key,
      contentTypeKey: doc.contentTypeKey,
      parentKey: doc.parentKey,
      values,
      variants: doc.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
    },
    publish,
    input.culture === undefined ? [] : cultures,
    input.dryRun,
  )
  if (input.dryRun) return { ...answer, changed: false, published: false, cultures: [], named: [] }
  return { ...answer, changed: true, published: publish, cultures, named }
}

/** `content block add`: a block of a type the property offers, last unless the place says. */
export const addBlock = (
  asked: ContentAsked,
  input: BlockWrite & {
    /** The block's key: one the list has already was added by the same request before. */
    key?: string
    type: string
    alias?: string
    sets: Sets
    settings: Sets
    place: BlockPlace
  },
): Promise<BlocksChanged & { block: { key: string; alias: string | null }; type: string }> =>
  withBlocks(asked, async (site) => {
    const list = await listFor(site, input)
    const element = await site.lookup.typeOf('document', input.type)
    const offered = element
      ? list.offered.find((o) => o.content === normaliseUuid(element.key))
      : undefined
    if (!element || !offered)
      throw new CommandRefusal(
        'refused',
        `Nothing was changed: "${input.property}" offers no "${input.type}" block.`,
        `\`crombolo types show ${list.page.type.alias}\` and the data type's blocks say what it offers.`,
      )
    const key = input.key === undefined ? crypto.randomUUID() : chosenKey(input.key)
    const there = list.value.contentData.find((data) => data.key === key)
    if (there) {
      const at = list.layout.find((item) => item.contentKey === key)
      if (!at || normaliseUuid(String(there.contentTypeKey)) !== normaliseUuid(element.key))
        throw new CommandRefusal('refused', 'Nothing was changed: that key is taken.')
      const { key: page, path } = { key: list.page.doc.key, path: list.page.path }
      return {
        key: page,
        path,
        changed: true,
        published: input.publish === true,
        cultures: publishedOf(site, list, input),
        workspace: site.place.name,
        named: [],
        block: { key, alias: typeof at.alias === 'string' ? at.alias : null },
        type: element.alias,
      }
    }
    const alias = input.alias === undefined ? undefined : checkedAlias(list, input.alias)
    const contentData = {
      key,
      contentTypeKey: element.key,
      values: await elementValuesOf(site, element, input.sets, list.page.doc.key),
    }
    const item: Record<string, unknown> = { contentKey: key, ...(alias ? { alias } : {}) }
    if (input.settings.length > 0) {
      const settingsType = offered.settings
        ? await site.lookup.typeByKey('document', offered.settings)
        : undefined
      if (!settingsType)
        throw new CommandRefusal(
          'refused',
          `Nothing was changed: a "${input.type}" block here has no settings.`,
        )
      const settingsKey = crypto.randomUUID()
      list.value.settingsData.push({
        key: settingsKey,
        contentTypeKey: settingsType.key,
        values: await elementValuesOf(site, settingsType, input.settings, list.page.doc.key),
      })
      item.settingsKey = settingsKey
    }
    if (list.editor === 'Umbraco.BlockGrid')
      Object.assign(item, { columnSpan: 12, rowSpan: 1, areas: [] })
    // A Single Block holds one: the new block replaces the one there (story 345).
    if (isSingle(list)) while (list.layout.length > 0) takeOut(list, 0)
    list.value.contentData.push(contentData)
    list.layout.splice(placeIn(list, input.place), 0, item)
    return {
      ...(await saveBlockList(asked, site, list, input)),
      block: { key, alias: alias ?? null },
      type: element.alias,
    }
  })

/** `content block move`: a block to another place in its list. */
export async function moveBlock(
  asked: ContentAsked,
  input: BlockWrite & { block: string; place: BlockPlace },
): Promise<BlocksChanged> {
  const { before, after, first, last } = input.place
  if (!before && !after && !first && !last)
    throw new CommandRefusal('usage', 'Say where: --before, --after, --first or --last.')
  return withBlocks(asked, async (site) => {
    const list = await listFor(site, input)
    if (isSingle(list))
      throw new CommandRefusal(
        'refused',
        `Nothing was changed: "${input.property}" holds one block, so there is nowhere to move it.`,
      )
    const from = indexOfBlock(list, input.block)
    const to = placeIn(list, input.place, from)
    const [item] = list.layout.splice(from, 1)
    list.layout.splice(to, 0, item as Record<string, unknown>)
    return saveBlockList(asked, site, list, input)
  })
}

/** `content block remove`: a block and its values taken off the page. */
export const removeBlock = (
  asked: ContentAsked,
  input: BlockWrite & { block: string },
): Promise<BlocksChanged> =>
  withBlocks(asked, async (site) => {
    const list = await listFor(site, input)
    takeOut(list, indexOfBlock(list, input.block))
    return saveBlockList(asked, site, list, input)
  })

/** `content block update`: a block's values, its settings or its alias, "" for none. */
export async function updateBlock(
  asked: ContentAsked,
  input: BlockWrite & {
    block: string
    alias?: string
    sets: Sets
    unset?: readonly string[]
    settings: Sets
  },
): Promise<BlocksChanged> {
  const { sets, settings: settingsSets, unset = [] } = input
  if (
    sets.length === 0 &&
    settingsSets.length === 0 &&
    unset.length === 0 &&
    input.alias === undefined
  )
    throw new CommandRefusal(
      'usage',
      'Say what to change: --set, --unset, --settings-set or --alias.',
    )
  return withBlocks(asked, async (site) => {
    const list = await listFor(site, input)
    const index = indexOfBlock(list, input.block)
    const item = { ...(list.layout[index] as Record<string, unknown>) }
    const data = list.value.contentData.find((d) => d.key === item.contentKey)
    const element = data
      ? await site.lookup.typeByKey('document', String(data.contentTypeKey))
      : undefined
    if (!data || !element)
      throw new CommandRefusal(
        'refused',
        `Nothing was changed: block "${input.block}" has no content.`,
      )
    if (sets.length > 0 || unset.length > 0)
      data.values = mergedValues(
        data.values,
        await elementValuesOf(site, element, sets, list.page.doc.key),
        unset,
      )
    if (settingsSets.length > 0) {
      const settings = list.value.settingsData.find((d) => d.key === item.settingsKey)
      const settingsType = settings
        ? await site.lookup.typeByKey('document', String(settings.contentTypeKey))
        : undefined
      if (!settings || !settingsType)
        throw new CommandRefusal(
          'refused',
          `Nothing was changed: block "${input.block}" has no settings to change.`,
        )
      settings.values = mergedValues(
        settings.values,
        await elementValuesOf(site, settingsType, settingsSets, list.page.doc.key),
      )
    }
    if (input.alias !== undefined) {
      const alias = checkedAlias(list, input.alias, index)
      if (alias) item.alias = alias
      else delete item.alias
    }
    list.layout[index] = item
    return saveBlockList(asked, site, list, input)
  })
}
