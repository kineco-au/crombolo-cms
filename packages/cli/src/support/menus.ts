/** What the `content menu` commands take and say (story 361). */
import type { MenuItemChanged, MenuShownItem } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { acceptFlag } from './accept.ts'
import { goneFlags } from './gone-flags.ts'
import { changeFlags, heldIn, workspaceField } from './in-workspace.ts'
import { profileFlags } from './remote.ts'
import type { Io } from './site.ts'

/** What was done to a menu's item, or would be. */
export function sayChanged(io: Io, menu: MenuItemChanged, said: string): void {
  const line = `${menu.name} (${menu.alias}): ${said}`
  if (!menu.changed) {
    io.say(`  would change  ${line}`)
    io.say('\nNothing was changed (--dry-run).')
    return
  }
  io.say(`  changed  ${line}`)
  if (menu.workspace !== null) io.say(heldIn({ name: menu.workspace }))
}

/** The items that went with one, for a sentence. */
export const andBelow = (below: number): string =>
  below > 0 ? ` and the ${below} item(s) below it` : ''

/** What a change answers as JSON. */
export const changedJson = ({ key, alias, path, item, changed, workspace }: MenuItemChanged) => ({
  key,
  alias,
  path,
  item,
  changed,
  workspace,
})

/** The tree as text: each item's label and where it goes, the items below it indented. */
export function sayItems(io: Io, items: readonly MenuShownItem[], depth = 1): void {
  for (const entry of items) {
    const goes = entry.link ? `  → ${entry.link.to}` : '  (a heading)'
    io.say(`${'  '.repeat(depth)}${entry.label}${goes}${entry.target ? `  (${entry.target})` : ''}`)
    sayItems(io, entry.items, depth + 1)
  }
}

export const menuArgs = {
  alias: Args.string({ required: true, description: 'the menu, by the alias templates use' }),
}

export const placeFlags = {
  under: Flags.string({ summary: 'put it under this item', helpValue: '<item>' }),
  first: Flags.boolean({ summary: 'put it first in its list' }),
  before: Flags.string({ summary: 'put it before this item', helpValue: '<item>' }),
  after: Flags.string({ summary: 'put it after this item', helpValue: '<item>' }),
}

export const menuWriteFlags = {
  accept: acceptFlag,
  'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
  ...changeFlags,
  ...goneFlags('publish'),
  ...profileFlags,
}

export const menuWriteSpec = {
  effects: 'non_idempotent',
  cardinality: 'single',
  outputFields: [
    { name: 'key', type: 'string', description: 'the menu' },
    { name: 'alias', type: 'string' },
    { name: 'path', type: 'string' },
    { name: 'item', type: 'string', nullable: true, description: "the item's key" },
    { name: 'changed', type: 'boolean' },
    workspaceField,
  ],
  errors: ['not_found', 'usage', 'refused'],
} as const
