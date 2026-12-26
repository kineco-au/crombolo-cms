/** Story 839: what the back office says before a language is deleted with what it holds. */
import { describe, expect, test } from 'bun:test'
import {
  languageDeletion,
  shortLanguage,
} from '../packages/backoffice-host/plugin/language-delete-model.js'
import { deletionLines } from '../packages/cli/src/support/language-deletion.ts'

const use = {
  pages: 212,
  pagesLive: 187,
  libraryItems: 14,
  libraryItemsLive: 14,
  media: 63,
  files: 41,
  words: 120,
  hostNames: 1,
  schedules: 2,
  groups: ['German editors', 'Shop'],
  takenDown: ['Datenschutz', 'Händlersuche', 'Impressum', 'Kontakt'],
  leftWithout: ['German editors'],
}
const view = { name: 'German (Germany)', inUse: true, use, seen: 's', heldBy: [] }

describe('the dialog', () => {
  test('counts what goes, and names what is taken down and who is left with no language', () => {
    expect(languageDeletion(view)).toEqual({
      title: 'Delete German (Germany)?',
      sections: [
        {
          label: 'Deleted for good',
          strong: true,
          rows: [
            { name: 'Pages in German', says: '212, 187 live' },
            { name: 'Library items in German', says: '14, 14 live' },
            { name: 'Media items in German', says: '63, 41 files' },
            { name: 'Dictionary words', says: '120' },
            { name: 'Host names', says: '1' },
            { name: 'Scheduled publishes', says: '2' },
            { name: 'User groups', says: '1' },
          ],
        },
        {
          label: 'Only in German, so taken down',
          rows: use.takenDown.map((name) => ({ name })),
          first: 2,
          more: 2,
        },
        {
          label: 'Left with no language',
          rows: [{ name: 'German editors', says: 'User group' }],
        },
      ],
      close: 'Cancel',
      action: 'Delete',
    })
  })

  test('says nothing of what there is none of', () => {
    const none = { ...use, pages: 0, media: 0, groups: [], takenDown: [], leftWithout: [] }
    const model = languageDeletion({ ...view, use: none })
    expect(model?.sections).toHaveLength(1)
    expect(model?.sections[0]?.rows.map((r: { name: string }) => r.name)).not.toContain(
      'Pages in German',
    )
  })

  test('names the workspaces that keep it, with nothing to do but close', () => {
    const model = languageDeletion({
      ...view,
      heldBy: [
        { key: 'a', name: 'Spring campaign', state: 'waiting' },
        { key: 'b', name: 'Winter prices', state: 'scheduled' },
      ],
    })
    expect(model?.title).toBe('German (Germany) can’t be deleted yet')
    expect(model?.action).toBeUndefined()
    expect(model?.sections[0]?.label).toBe('Workspaces with changes in German')
    expect(
      model?.sections[0]?.rows.map((r: { name: string; tag: string }) => [r.name, r.tag]),
    ).toEqual([
      ['Spring campaign', 'Waiting for approval'],
      ['Winter prices', 'Scheduled'],
    ])
  })

  test('is not asked for one nothing uses', () => {
    expect(languageDeletion({ ...view, inUse: false })).toBeUndefined()
    expect([shortLanguage('Welsh'), shortLanguage('English (US)')]).toEqual(['Welsh', 'English'])
  })
})

test('the command line says the same', () => {
  const lines = deletionLines(view)
  expect(lines).toContain('Pages in German: 212, 187 live')
  expect(lines).toContain('Left with no language:')
  expect(lines).toContain('  Kontakt')
})
