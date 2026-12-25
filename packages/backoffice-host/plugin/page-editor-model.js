/** The addresses and messages of the page's editor in Page tools (story 582). No DOM. */

/** The section the editor is in, below the back office's `section/`. */
export const PAGE_EDITOR_PATH = 'page-editor'

export const PAGE_EDITOR_MESSAGE = 'page-editor'

/** A tab's part of an address, as Umbraco's `encodeFolderName` writes it. */
export const tabPath = (name) =>
  `tab/${encodeURIComponent(name.toLowerCase().replace(/\s+/g, '-'))
    .replace(/[_.!~*()]/g, '-')
    .replace(/'/g, '')}`

/** A type's field by its id, as the panel names it, or by its alias. */
export const fieldOf = (types, field) =>
  types
    .flatMap((type) => type.properties)
    .find((one) => one.unique === field || one.alias === field)

/** The part of an address a type's field is under: its tab's, or the fields that are in none. */
export function placeOfField(types, field) {
  const property = fieldOf(types, field)
  if (!property) return undefined
  const containers = types.flatMap((type) => type.containers)
  let container = containers.find((one) => one.id === property.container?.id)
  while (container && container.type !== 'Tab')
    container = containers.find((one) => one.id === container.parent?.id)
  return container ? tabPath(container.name ?? '') : 'root'
}

/**
 * Where a block is in a field's value: what its list's address has before the block's, and the
 * key of its place in the list. A grid's areas are each a list of their own.
 */
export function placeOfBlock(value, contentKey, above = []) {
  const lists = Array.isArray(value)
    ? [value]
    : Object.values(value?.layout ?? value?.blocks?.layout ?? {})
  for (const list of lists)
    for (const entry of list) {
      if (entry.contentKey === contentKey) return { above, key: entry.key ?? entry.contentKey }
      for (const area of entry.areas ?? []) {
        const inside = placeOfBlock(area.items, contentKey, [...above, entry.contentKey, area.key])
        if (inside) return inside
      }
    }
  return undefined
}

/**
 * The address of a block's own fields, below the address of the fields it is in. `field` is the
 * field's alias, after the language where the field is the page's own.
 */
export const blockPath = (field, { above, key }) =>
  ['modal/umb-modal-workspace', ...field, ...above, 'block/edit', key].join('/')

const isKey = (value) => typeof value === 'string' && /^[0-9a-f-]{32,36}$/i.test(value)

/** Whether the panel asks to let go of what is unsaved. */
export const asksToLeave = (said) => said?.crombolo === PAGE_EDITOR_MESSAGE && said.does === 'leave'

/** What the panel asks the editor to show, or undefined for anything else. */
export function askedIn(said) {
  if (said?.crombolo !== PAGE_EDITOR_MESSAGE || said.does !== 'show') return undefined
  const { target } = said
  return isKey(target?.unique) && (target.blocks ?? []).every((block) => isKey(block.key))
    ? target
    : undefined
}
