/**
 * Story 1349: *Edit in workspace* makes a workspace with one click, the arrow beside it lists those
 * there are, and a workspace is renamed beside its name.
 */
import { describe, expect, test } from 'bun:test'
import {
  buttonOf,
  existingOf,
  mayRename,
  oneAtATime,
  renameTo,
} from '../packages/backoffice-host/plugin/edit-in-workspace-model.js'
import { SETTINGS_FILES } from '../packages/backoffice-host/plugin/main-own-screens.js'
import {
  askedFor,
  EDIT_WORDS,
  HELD_SCREENS,
} from '../packages/backoffice-host/plugin/main-read-only-model.js'
import { inWorkspaceRows } from '../packages/backoffice-host/plugin/workspace-drafts-model.js'

describe('the button (story 1349)', () => {
  const edit = 'Edit in workspace'
  const arrow = 'Choose a workspace'
  const cases: Array<[string, Parameters<typeof buttonOf>[0], object | undefined]> = [
    ['in Main, with workspaces', { edit: true, into: true }, { edit, arrow, disabled: false }],
    ['in Main, with none', { edit: true, into: false }, { edit, disabled: false }],
    ['before it is known', { edit: true }, { edit, disabled: false }],
    ['while it opens one', { edit: true, into: true, busy: true }, { edit, arrow, disabled: true }],
    ['who may work in none, or in a workspace', { edit: false, into: true }, undefined],
  ]
  for (const kind of [...new Set(HELD_SCREENS.map((screen) => screen.kind)), 'settings'])
    for (const [name, at, shown] of cases)
      test(`${kind}: ${name}`, () => {
        expect(askedFor({ kind, unique: 'x' })).toEqual(
          kind === 'page' ? { page: 'x' } : { kind, item: 'x' },
        )
        expect(buttonOf(at)).toEqual(shown as never)
      })

  test('pages, media, the Library, types and code, and each setting a workspace holds', () => {
    expect([...new Set(HELD_SCREENS.map((screen) => screen.kind))].sort()).toEqual([
      'library',
      'media',
      'page',
      'types',
    ])
    expect(Object.keys(SETTINGS_FILES).sort()).toEqual(['mediaAccess', 'seo', 'synonyms'])
  })

  test('pressed again before it is done, it does nothing more', async () => {
    let made = 0
    let done = () => {}
    const press = oneAtATime(async () => {
      made += 1
      await new Promise<void>((resolve) => {
        done = resolve
      })
    })
    const first = press()
    await press()
    expect(made).toBe(1)
    done()
    await first
    const again = press()
    expect(made).toBe(2)
    done()
    await again
    const fails = oneAtATime(async () => {
      made += 1
      throw new Error('No')
    })
    for (const _ of [1, 2]) await expect(fails()).rejects.toThrow('No')
    expect(made).toBe(4)
  })
})

describe('its menu (story 1349)', () => {
  const at = (name: string, changesThis: boolean, mine = true, owner = 'Ana Silva') => ({
    key: name,
    name,
    changesThis,
    mine,
    owner,
  })

  test('those that change the item first, one’s own before others’, with who edited it', () => {
    const rows = existingOf([
      at('Easter menus', true, false, 'Tom Reyes'),
      at('Spring campaign', true),
      at('Price rise', true),
      at('Menu prices', false),
      at('Footer', false, false, 'Tom Reyes'),
    ])
    expect(rows.map(({ name, about }) => [name, about])).toEqual([
      ['Spring campaign', 'Edited · You'],
      ['Price rise', 'Edited · You'],
      ['Easter menus', 'Edited · Tom Reyes'],
      ['Menu prices', ''],
      ['Footer', ''],
    ])
    // Read out whole, however short it is cut.
    expect(rows.map(({ label }) => label).slice(2, 4)).toEqual([
      'Easter menus, Edited · Tom Reyes',
      'Menu prices',
    ])
  })

  test('in the words In workspaces has on the page', () => {
    const [mine, theirs] = inWorkspaceRows({
      mine: [
        { workspace: { key: 'a', name: 'A' }, owner: 'Ana Silva', owned: true },
        { workspace: { key: 'b', name: 'B' }, owner: 'Tom Reyes', owned: false },
      ],
    })
    expect(
      existingOf([at('A', true), at('B', true, false, 'Tom Reyes')]).map((r) => r.about),
    ).toEqual([mine?.about, theirs?.about] as string[])
  })

  test('none, or no answer, is an empty list', () => {
    expect(existingOf([])).toEqual([])
    expect(existingOf(undefined)).toEqual([])
    expect([EDIT_WORDS.create, EDIT_WORDS.existing]).toEqual([
      'New workspace',
      'Existing workspace',
    ])
  })
})

describe('renamed beside its name (story 1349)', () => {
  test('by its owner alone, and never Main', () => {
    const workspaces = [
      { key: 'a', mine: true },
      { key: 'b', mine: false },
    ]
    expect(mayRename({ key: 'a' }, workspaces)).toBe(true)
    expect(mayRename({ key: 'b' }, workspaces)).toBe(false)
    expect(mayRename({ key: 'gone' }, workspaces)).toBe(false)
    expect(mayRename(null, workspaces)).toBe(false)
  })

  test('to what is typed, and to nothing where it is the same; an empty one is the server’s to refuse', () => {
    expect(renameTo('Summer menu launch', 'Summer offer')).toBe('Summer menu launch')
    expect(renameTo('  Summer menu launch ', 'Summer offer')).toBe('Summer menu launch')
    expect(renameTo(' Summer offer ', 'Summer offer')).toBeUndefined()
    expect(renameTo('summer offer', 'Summer offer')).toBe('summer offer')
    expect(renameTo('   ', 'Summer offer')).toBe('')
  })
})
