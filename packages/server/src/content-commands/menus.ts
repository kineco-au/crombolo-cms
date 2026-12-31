/**
 * A menu's items as the commands change them (story 361). The Menu element's `items`
 * tree is edited in place, so each item keeps its key and what a command does
 * not touch stays exactly as it was; the whole value is saved back to the draft.
 * An item is named by its labels from the top, `About/Our team`, as `menu show`
 * prints them, or by its key. docs/rendering.md, "Menus".
 */
import {
  BLOCK_LIST_EDITOR_ALIAS,
  type DocumentAggregate,
  keyFromReference,
  MENU_ALIAS_PROPERTY,
  normaliseUuid,
  SYSTEM_CONTENT_TYPE_KEYS,
} from '@crombolo/core'
import { looksLikeKey, NodeRepository } from '@crombolo/data'
import { menuByAlias, menuKeys } from '../adapters/elements.ts'
import { CommandRefusal } from '../command-refusal.ts'
import { namedPath } from '../undo.ts'
import type { ContentAsked } from './asked.ts'
import { refusePublishThere } from './content.ts'
import {
  type LibrarySite,
  libraryPathOf,
  needLibraryVerb,
  needSection,
  refusedInLibrary,
  withLibrary,
} from './library.ts'
import { chosenKey } from './made.ts'
import { mayOpen } from './reach.ts'

type Data = Record<string, unknown>
const isRecord = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const BLOCK_LIST = BLOCK_LIST_EDITOR_ALIAS

/** What an item links to, as `menu show` says it. */
export interface MenuLink {
  kind: 'page' | 'media' | 'address'
  key: string | null
  /** The page's or media item's path, or the address. */
  to: string
}

interface MenuEntry {
  /** The item's entry in its list's layout: its key and anything else kept there. */
  layout: Data
  /** The item's own values. */
  content: Data
  children: MenuList
  label: string
  link: MenuLink | null
  target: string | null
}

/** One level of the tree: its items, and the rest of the stored value, kept as it was. */
interface MenuList {
  rest: Data
  entries: MenuEntry[]
}

interface FoundMenu {
  key: string
  alias: string
  name: string
  /** `library:/Menus/Main` */
  path: string
  doc: DocumentAggregate
  items: MenuList
}

const parsed = (value: unknown): unknown => {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const valuesOf = (content: Data): Data[] =>
  Array.isArray(content.values) ? (content.values as Data[]) : []

const own = (content: Data, alias: string): unknown =>
  valuesOf(content).find((v) => v.alias === alias)?.value

/** The stored link as `menu show` says it, with the name a label falls back to. */
async function linkOf(
  site: LibrarySite,
  stored: unknown,
): Promise<{ link: MenuLink | null; name: string; target: string | null }> {
  const links = parsed(stored)
  const link = Array.isArray(links) ? (links[0] as Data | undefined) : undefined
  if (!isRecord(link)) return { link: null, name: '', target: null }
  const target = text(link.target) || null
  const key = keyFromReference(link.unique ?? link.udi)
  if (key) {
    const media = link.type === 'media'
    const workspace = site.workspace?.id
    if (!(await mayOpen(site.db, site.person, key, { gone: true, workspace })))
      return {
        link: { kind: media ? 'media' : 'page', key, to: '(one you may not open)' },
        name: text(link.name),
        target,
      }
    const node = await new NodeRepository(site.db, { workspace }).byKey(key)
    const path = await namedPath(site.db, key, media ? 'media' : 'content', workspace)
    return {
      link: { kind: media ? 'media' : 'page', key, to: path ? `/${path}` : '(no longer there)' },
      name: text(link.name) || node?.text || '',
      target,
    }
  }
  const url = text(link.url)
  return { link: { kind: 'address', key: null, to: url }, name: text(link.name) || url, target }
}

/** A stored list of menu items, read into the tree the commands edit. */
async function readList(site: LibrarySite, stored: unknown): Promise<MenuList> {
  const raw = parsed(stored)
  const rest = isRecord(raw) ? raw : {}
  const layouts = isRecord(rest.layout) ? rest.layout : {}
  const layout = Array.isArray(layouts[BLOCK_LIST]) ? (layouts[BLOCK_LIST] as Data[]) : []
  const contentData = Array.isArray(rest.contentData) ? (rest.contentData as Data[]) : []
  const entries: MenuEntry[] = []
  for (const item of layout) {
    const content = contentData.find((d) => d.key === item.contentKey)
    if (!content) continue
    const { link, name, target } = await linkOf(site, own(content, 'link'))
    entries.push({
      layout: item,
      content,
      children: await readList(site, own(content, 'children')),
      label: text(own(content, 'label')) || name || '(no label)',
      link,
      target,
    })
  }
  return { rest, entries }
}

/** The tree as the block list stores it; settings no item names any longer are left out. */
function writeList(list: MenuList): Data {
  const layout = list.entries.map((entry) => entry.layout)
  const settingsKeys = new Set(layout.map((item) => item.settingsKey).filter(Boolean))
  const layouts = isRecord(list.rest.layout) ? list.rest.layout : {}
  const settings = Array.isArray(list.rest.settingsData) ? (list.rest.settingsData as Data[]) : []
  return {
    ...list.rest,
    layout: { ...layouts, [BLOCK_LIST]: layout },
    contentData: list.entries.map((entry) => {
      const children = writeList(entry.children)
      const values = valuesOf(entry.content)
      const at = values.findIndex((v) => v.alias === 'children')
      const next =
        at >= 0
          ? values.map((v, i) => (i === at ? { ...v, value: children } : v))
          : [...values, { alias: 'children', editorAlias: BLOCK_LIST, value: children }]
      return { ...entry.content, values: next }
    }),
    settingsData: settings.filter((d) => settingsKeys.has(d.key)),
  }
}

const aliasOf = (doc: DocumentAggregate): string =>
  text(doc.values.find((v) => v.alias === MENU_ALIAS_PROPERTY)?.value)

/** The key of the menu with an alias, as the place asked for has it. */
async function menuHere(site: LibrarySite, alias: string): Promise<string | undefined> {
  const workspace = site.workspace?.id
  if (workspace === undefined) return menuByAlias(site.db, alias)
  const nodes = new NodeRepository(site.db, { workspace })
  for (const key of await menuKeys(site.db)) {
    const doc = await site.elements.byKey(key)
    if (!doc || aliasOf(doc).toLowerCase() !== alias.toLowerCase()) continue
    const node = await nodes.byKey(key)
    if (node && !node.trashed && !node.gone) return key
  }
  return undefined
}

/** The menu a template names by `alias`: its draft, and its items as a tree. */
async function findMenu(site: LibrarySite, alias: string): Promise<FoundMenu> {
  const workspace = site.workspace?.id
  const key = await menuHere(site, alias)
  const open = key !== undefined && (await mayOpen(site.db, site.person, key, { workspace }))
  const doc = open ? await site.elements.byKey(key) : undefined
  if (!key || !doc)
    throw new CommandRefusal(
      'not_found',
      `There is no menu "${alias}".`,
      '`crombolo content find --under library:/ --type menu` lists the menus.',
    )
  const node = await new NodeRepository(site.db, { workspace: site.workspace?.id }).byKey(key)
  const stored = doc.values.find((v) => v.alias === 'items' && v.segment === null)?.value
  return {
    key,
    alias: aliasOf(doc) || alias,
    name: doc.variants[0]?.name ?? alias,
    path: await libraryPathOf(site.db, node ?? null, site.workspace?.id),
    doc,
    items: await readList(site, stored),
  }
}

interface Located {
  list: MenuList
  entry: MenuEntry
  /** Its labels from the top: `About/Our team`. */
  path: string
}

/** Every item, depth first, with the list it is in and its label path. */
function everyItem(list: MenuList, prefix = ''): Located[] {
  return list.entries.flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.label}` : entry.label
    return [{ list, entry, path }, ...everyItem(entry.children, path)]
  })
}

/** The item a reference names: its label path or its key; an ambiguous one refused. */
function findItem(menu: FoundMenu, ref: string): Located {
  const all = everyItem(menu.items)
  const wanted = ref.trim()
  const byKey = looksLikeKey(wanted)
    ? all.filter(
        (item) =>
          typeof item.entry.layout.contentKey === 'string' &&
          normaliseUuid(item.entry.layout.contentKey) === normaliseUuid(wanted),
      )
    : []
  const path = wanted
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/')
    .toLowerCase()
  const found = byKey.length > 0 ? byKey : all.filter((item) => item.path.toLowerCase() === path)
  if (found.length === 0)
    throw new CommandRefusal(
      'not_found',
      `The menu "${menu.alias}" has no item "${ref}".`,
      `\`crombolo content menu show ${menu.alias}\` lists its items.`,
    )
  if (found.length > 1)
    throw new CommandRefusal(
      'refused',
      `More than one item in "${menu.alias}" is "${ref}".`,
      `\`crombolo content menu show ${menu.alias} -o json\` gives each one's key: name it by that.`,
    )
  return found[0] as Located
}

/** How many items an item is, with the ones below it. */
const countOf = (entry: MenuEntry): number =>
  1 + entry.children.entries.reduce((sum, child) => sum + countOf(child), 0)

/** Whether `list` is the item's own list of children, or one below it. */
const isWithin = (entry: MenuEntry, list: MenuList): boolean =>
  entry.children === list || entry.children.entries.some((child) => isWithin(child, list))

/** Where an item goes. */
export interface MenuPlace {
  under?: string
  top?: boolean
  first?: boolean
  before?: string
  after?: string
}

/**
 * Puts an item in the tree where the place says: under another, at the top,
 * first, or before or after another. With none, an item moved stays in its list
 * and one added goes last at the top. Answers the label path of where it went.
 */
function placeItem(
  menu: FoundMenu,
  entry: MenuEntry,
  place: MenuPlace,
  moving?: Located,
): string | null {
  const places = [place.first, place.before, place.after].filter(
    (f) => f !== undefined && f !== false,
  )
  if (places.length > 1)
    throw new CommandRefusal('usage', 'Say one of --first, --before or --after.')
  if (place.under !== undefined && place.top)
    throw new CommandRefusal('usage', 'Say one of --under or --top.')
  const sibling = place.before ?? place.after
  const parent = place.under !== undefined ? findItem(menu, place.under) : undefined
  const next = sibling !== undefined ? findItem(menu, sibling) : undefined
  if (moving && (parent?.entry === entry || next?.entry === entry))
    throw new CommandRefusal(
      'refused',
      'Nothing was changed: an item cannot go under, before or after itself.',
    )
  const list = parent
    ? parent.entry.children
    : place.top
      ? menu.items
      : next
        ? next.list
        : (moving?.list ?? menu.items)
  if (next && next.list !== list)
    throw new CommandRefusal(
      'usage',
      `"${sibling}" is not ${parent ? `under "${parent.path}"` : 'at the top of the menu'}.`,
    )
  if (moving && isWithin(entry, list))
    throw new CommandRefusal('refused', 'Nothing was changed: an item cannot go under itself.')
  if (moving) moving.list.entries.splice(moving.list.entries.indexOf(entry), 1)
  const at = next
    ? list.entries.indexOf(next.entry) + (place.after !== undefined ? 1 : 0)
    : place.first
      ? 0
      : list.entries.length
  list.entries.splice(at, 0, entry)
  return parent ? parent.path : null
}

/** A new item: a link and its label, or a label alone, which makes a heading. */
async function newItem(
  site: LibrarySite,
  menu: FoundMenu,
  key: string,
  link: string | undefined,
  label: string | undefined,
  target: string | undefined,
): Promise<MenuEntry> {
  if (link === undefined && !label?.trim())
    throw new CommandRefusal(
      'usage',
      'Say what the item links to, or give it a --label to make a heading.',
    )
  const type = await site.lookup.typeByKey('document', SYSTEM_CONTENT_TYPE_KEYS.MenuItem)
  if (!type) throw new CommandRefusal('not_found', 'This site has no menu item type.')
  const raw: Data = {
    link: link === undefined ? [] : [target ? { path: link, target } : link],
    label: label ?? '',
    children: [],
  }
  const converted = await site.writer.elementValues(type, raw, menu.key, 'items')
  if (!converted.ok)
    throw new CommandRefusal('refused', `Nothing was changed: ${converted.message}.`)
  const content = {
    key,
    contentTypeKey: type.key,
    values: converted.value,
  }
  const shown = await linkOf(site, own(content, 'link'))
  return {
    layout: { contentKey: content.key },
    content,
    children: await readList(site, own(content, 'children')),
    label: label?.trim() || shown.name || '(no label)',
    link: shown.link,
    target: shown.target,
  }
}

/** A menu saved with its items changed; with `publish`, published too. A dry run saves nothing. */
async function saveMenu(
  asked: ContentAsked,
  site: LibrarySite,
  menu: FoundMenu,
  input: MenuWrite,
): Promise<MenuChanged> {
  const changed = input.dryRun !== true
  if (changed) {
    const { doc } = menu
    const values = doc.values
      .filter((v) => !(v.alias === 'items' && v.segment === null))
      .map(({ alias, culture, segment, value }) => ({ alias, culture, segment, value }))
    values.push({ alias: 'items', culture: null, segment: null, value: writeList(menu.items) })
    const next = {
      key: doc.key,
      contentTypeKey: doc.contentTypeKey,
      componentKey: null,
      parentKey: doc.parentKey,
      values,
      variants: doc.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
    }
    const saved = input.publish
      ? await site.items.saveAndPublish(asked.libraryActor(), doc.key, next, null)
      : await site.items.save(asked.libraryActor(), doc.key, next)
    if (!saved.ok) throw refusedInLibrary(saved)
  }
  return {
    key: menu.key,
    alias: menu.alias,
    name: menu.name,
    path: menu.path,
    changed,
    published: changed && input.publish === true,
    workspace: site.place.name,
  }
}

interface MenuWrite {
  /** The menu, by the alias templates use. */
  menu: string
  publish?: boolean
  dryRun?: boolean
}

export interface MenuChanged {
  key: string
  alias: string
  name: string
  path: string
  changed: boolean
  published: boolean
  workspace: string | null
}

/** What was changed of a menu's item. */
export interface MenuItemChanged extends MenuChanged {
  /** The item's key; null for one a dry run did not add. */
  item: string | null
  /** The item's label, or its labels from the top where it was there already. */
  label: string
  /** The labels of the item it was put under; null at the top, or where it was. */
  under: string | null
  /** How many items below it went with it. */
  below: number
}

/** `content menu add`: a link, or a label alone, which makes a heading. */
export async function addMenuItem(
  asked: ContentAsked,
  input: MenuWrite & {
    /** The item's key: one the menu has already was added by the same request before. */
    key?: string
    link?: string
    label?: string
    target?: string
    place: MenuPlace
  },
): Promise<MenuItemChanged> {
  refusePublishThere(asked, input.publish, true)
  needSection(asked.person, true)
  needLibraryVerb(asked.person, 'save')
  return withLibrary(asked, async (site) => {
    const menu = await findMenu(site, input.menu)
    const key = input.key === undefined ? crypto.randomUUID() : chosenKey(input.key)
    const there = everyItem(menu.items).find(({ entry }) => entry.layout.contentKey === key)
    if (there) {
      const { key: menuKey, alias, name, path } = menu
      const above = there.path.slice(0, -(there.entry.label.length + 1))
      return {
        ...{ key: menuKey, alias, name, path, changed: true },
        published: input.publish === true,
        workspace: site.place.name,
        item: key,
        label: there.entry.label,
        under: above || null,
        below: 0,
      }
    }
    const entry = await newItem(site, menu, key, input.link, input.label, input.target)
    const under = placeItem(menu, entry, input.place)
    const saved = await saveMenu(asked, site, menu, input)
    return {
      ...saved,
      item: saved.changed ? (entry.layout.contentKey as string) : null,
      label: entry.label,
      under,
      below: 0,
    }
  })
}

/** `content menu move`: an item, with the items below it. */
export async function moveMenuItem(
  asked: ContentAsked,
  input: MenuWrite & { item: string; place: MenuPlace },
): Promise<MenuItemChanged> {
  const { place } = input
  if (
    place.under === undefined &&
    !place.top &&
    !place.first &&
    place.before === undefined &&
    place.after === undefined
  )
    throw new CommandRefusal('usage', 'Say where: --under, --top, --first, --before or --after.')
  refusePublishThere(asked, input.publish, true)
  needSection(asked.person, true)
  needLibraryVerb(asked.person, 'save')
  return withLibrary(asked, async (site) => {
    const menu = await findMenu(site, input.menu)
    const moving = findItem(menu, input.item)
    const under = placeItem(menu, moving.entry, place, moving)
    return {
      ...(await saveMenu(asked, site, menu, input)),
      item: moving.entry.layout.contentKey as string,
      label: moving.path,
      under,
      below: countOf(moving.entry) - 1,
    }
  })
}

/** `content menu remove`: an item, and the items below it. */
export async function removeMenuItem(
  asked: ContentAsked,
  input: MenuWrite & { item: string },
): Promise<MenuItemChanged> {
  refusePublishThere(asked, input.publish, true)
  needSection(asked.person, true)
  needLibraryVerb(asked.person, 'save')
  return withLibrary(asked, async (site) => {
    const menu = await findMenu(site, input.menu)
    const found = findItem(menu, input.item)
    found.list.entries.splice(found.list.entries.indexOf(found.entry), 1)
    return {
      ...(await saveMenu(asked, site, menu, input)),
      item: found.entry.layout.contentKey as string,
      label: found.path,
      under: null,
      below: countOf(found.entry) - 1,
    }
  })
}

export interface MenuShownItem {
  key: string | null
  label: string
  link: MenuLink | null
  target: string | null
  items: MenuShownItem[]
}

export interface MenuShown {
  key: string
  alias: string
  name: string
  path: string
  state: string
  published: boolean
  changes: boolean
  items: MenuShownItem[]
}

/** `content menu show`: a menu's items as a tree, as Main or the workspace has them. */
export async function showMenu(asked: ContentAsked, input: { menu: string }): Promise<MenuShown> {
  needSection(asked.person, true)
  needLibraryVerb(asked.person, 'read')
  const read = async (site: LibrarySite): Promise<MenuShown> => {
    const menu = await findMenu(site, input.menu)
    const state = menu.doc.variants[0]?.state ?? 'Draft'
    return {
      key: menu.key,
      alias: menu.alias,
      name: menu.name,
      path: menu.path,
      state,
      published: state !== 'Draft',
      changes: state !== 'Published',
      items: itemsJson(menu.items),
    }
  }
  return withLibrary(asked, read, { reading: true })
}

/** The tree as `menu show` gives it, with each item's key. */
function itemsJson(list: MenuList): MenuShownItem[] {
  return list.entries.map((entry) => ({
    key:
      typeof entry.layout.contentKey === 'string' ? normaliseUuid(entry.layout.contentKey) : null,
    label: entry.label,
    link: entry.link,
    target: entry.target,
    items: itemsJson(entry.children),
  }))
}
