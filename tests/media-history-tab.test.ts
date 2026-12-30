/** Story 846: what a media item's History tab lists, compares, offers and says. */
import { describe, expect, test } from 'bun:test'
import {
  fileFates,
  firstVersion,
  mediaEntries,
  mediaGroups,
  mediaRestoreActions,
  mediaRestoreNotes,
  pictureOf,
  shortLanguage,
} from '../packages/backoffice-host/plugin/media-history-model.js'

const languages = [
  { culture: 'en-US', name: 'English' },
  { culture: 'de-DE', name: 'German (Germany)' },
]
const file = (name: string, kept = true, culture: string | null = 'de-DE') => ({
  src: `/media/1/${name}`,
  name,
  kept,
  culture,
})
const version = (id: string, date: string, files: unknown[], draft = false) => ({
  id,
  date,
  by: { key: 'u', name: 'Ada' },
  draft,
  where: 'main',
  changes: [{ property: 'umbracoFile', name: 'File', culture: 'de-DE' }],
  files,
})
const history = {
  varies: true,
  languages,
  versions: [
    version('3', '2026-12-12T10:42:00.000Z', [file('new.jpg')], true),
    version('2', '2026-12-11T10:42:00.000Z', [file('old.jpg')]),
    version('1', '2026-12-01T10:42:00.000Z', [file('gone.jpg', false)]),
  ],
  removed: [{ date: '2026-12-05T10:42:00.000Z', by: null, changes: [] }],
}

test('a picture is asked for at a width; a drawing whole; anything else, or a file gone, not at all', () => {
  expect(pictureOf(file('a.jpg'), 112)).toBe('/media/1/a.jpg?width=112')
  expect(pictureOf(file('a.svg'), 112)).toBe('/media/1/a.svg')
  expect(pictureOf(file('a.pdf'), 112)).toBeUndefined()
  expect(pictureOf(file('a.jpg', false), 112)).toBeUndefined()
  expect(pictureOf(undefined, 112)).toBeUndefined()
})

test('the list is newest first with those deleted in place, and starts at the one before the current', () => {
  const entries = mediaEntries(history)
  expect(entries.map((e) => [e.id, e.who, e.current, e.gone])).toEqual([
    ['3', 'Ada', true, false],
    ['2', 'Ada', false, false],
    [undefined, 'The site', undefined, undefined],
    ['1', 'Ada', false, true],
  ])
  expect(firstVersion(entries)?.id).toBe('2')
  const [published] = mediaEntries({
    ...history,
    versions: [{ ...history.versions[0], change: 'c1' }],
  })
  expect(published?.change).toBe('c1')
  expect(firstVersion(entries.slice(0, 1))?.id).toBe('3')
  expect(firstVersion([])).toBeUndefined()
})

test('in all languages a version is known by the file it changed, else by its first', () => {
  const both = [file('en.jpg', true, 'en-US'), file('de.jpg')]
  const thumb = (changes: unknown[]) =>
    mediaEntries({
      ...history,
      versions: [{ ...version('1', '2026-12-01T10:42:00.000Z', both), changes }],
      removed: [],
    })[0]?.thumb.name
  expect(thumb([{ property: 'umbracoFile', name: 'File', culture: 'de-DE' }])).toBe('de.jpg')
  expect(thumb([{ property: 'altText', name: 'Alternative text', culture: 'de-DE' }])).toBe(
    'de.jpg',
  )
  expect(thumb([])).toBe('en.jpg')
})

describe('a comparison', () => {
  const row = (property: string, name: string, from: unknown, to: unknown) => ({
    property,
    name,
    culture: 'de-DE',
    from,
    to,
    same: false,
  })
  const compared = (from: unknown) => ({
    rows: [
      row('altText', 'Alternative text', 'Der Laden am Abend', 'Der Laden bei Tag'),
      row('@crops', 'Crops', 'Wide, Square', 'Wide'),
      row('umbracoFile', 'File', from, file('new.jpg')),
    ],
  })

  test('the file is first, with both pictures and its changed name marked; crops are named plainly', () => {
    const [group] = mediaGroups(compared(file('old.jpg')), languages)
    expect(group?.name).toBe('German (Germany)')
    expect(group?.rows.map((r: { name: string }) => r.name)).toEqual([
      'File',
      'Alternative text',
      'Crops',
    ])
    const [first, words, crops] = group?.rows ?? []
    expect(first.files.map((f: { name: string }) => f.name)).toEqual(['old.jpg', 'new.jpg'])
    const text = (side: Array<{ t: string }>) => side.map((s) => s.t).join('')
    expect([text(first.from), text(first.to)]).toEqual(['old.jpg', 'new.jpg'])
    expect(words.from.some((s: { k: string }) => s.k !== '')).toBe(true)
    expect([crops.from, crops.to]).toEqual([[{ t: 'Wide, Square', k: '' }], [{ t: 'Wide', k: '' }]])
  })

  test('a file gone says so, and one added has nothing beside it', () => {
    const [gone] = mediaGroups(compared(file('old.jpg', false)), languages)
    expect(gone?.rows[0].from).toEqual([{ t: 'old.jpg, no longer kept', k: '' }])
    const [added] = mediaGroups(compared(null), languages)
    expect(added?.rows[0].files[0]).toBeNull()
    expect(added?.rows[0].from.map((s: { t: string }) => s.t).join('')).toBe('')
  })
})

describe('the buttons', () => {
  const [now, old, , gone] = mediaEntries(history)
  const on = (picked: unknown, over = {}) =>
    mediaRestoreActions(picked as never, {
      show: 'de-DE',
      varies: true,
      languages,
      may: true,
      busy: false,
      ...over,
    }).map((a) => [a.scope, a.label, a.look])

  test('one language or all; one button where languages share it', () => {
    expect(on(old)).toEqual([
      ['all', 'Restore all languages', 'outline'],
      ['language', 'Restore German', 'primary'],
    ])
    expect(on(old, { show: 'all' })).toEqual([['all', 'Restore all languages', 'primary']])
    expect(on(old, { varies: false, show: 'all' })).toEqual([['all', 'Restore', 'primary']])
  })

  test('a file no longer kept leaves one, saying it goes back without it', () => {
    expect(on(gone)).toEqual([['language', 'Restore German without the file', 'primary']])
  })

  test('none for the current version, or for who may not change it', () => {
    expect(on(now)).toEqual([])
    expect(on(old, { may: false })).toEqual([])
    expect(on(undefined)).toEqual([])
  })

  test('a language is named without its region unless two read alike', () => {
    expect(shortLanguage(languages, 'de-DE')).toBe('German')
    const two = [...languages, { culture: 'de-AT', name: 'German (Austria)' }]
    expect(shortLanguage(two, 'de-DE')).toBe('German (Germany)')
  })
})

test('a file no longer kept is said before restoring, unless the button said it', () => {
  const plan = {
    emptied: [],
    replaced: [],
    kept: [],
    refused: [],
    notRestored: [{ name: 'File', culture: 'de-DE', reason: 'file-gone' }],
  }
  const said = (files: unknown[]) => mediaRestoreNotes(plan, languages, { files } as never)
  expect(said([file('gone.jpg', false)])).toEqual([])
  expect(said([file('en.jpg', true, 'en-US'), file('gone.jpg', false)])).toEqual([
    'No longer kept: File (German (Germany))',
  ])
})

test('deleting says which files go for good, or, where none does, that they are still used', () => {
  const said = (...files: Array<{ src: string; goes: boolean }>) =>
    fileFates(files).map((f: { text: string }) => f.text)
  const goes = { src: '/media/1/laden%20abend.jpg', goes: true }
  const stays = { src: '/media/1/b.jpg', goes: false }
  expect(said(goes, stays)).toEqual(['laden abend.jpg is deleted for good.'])
  expect(said(stays)).toEqual(['b.jpg stays, as it is still used.'])
  expect(said()).toEqual([])
})
