/** Story 833: what the back office says and offers before a published workspace is undone. */
import { describe, expect, test } from 'bun:test'
import {
  UNDO_WORDS,
  undoDialog,
  undoneLine,
} from '../packages/backoffice-host/plugin/change-undo-model.js'

const preview = {
  items: [
    { name: 'Home', becomes: 'back' },
    { name: 'Offers', becomes: 'bin' },
    { name: 'stylesheets/sale.css', becomes: 'removed' },
  ],
  covered: [],
  inWorkspace: true,
  inTheWay: [],
  says: [],
}
const labels = (model: { close: string; actions: Array<{ label: string }> }) => [
  model.close,
  ...model.actions.map((a) => a.label),
]

describe('the undo dialog', () => {
  test('what becomes of each thing, in a change to publish', () => {
    const model = undoDialog('Spring sale', preview)
    expect(model.title).toBe('Revert Spring sale?')
    expect(model.rows.map((r: { says: string }) => r.says)).toEqual([
      'Goes back',
      'To the recycle bin',
      'Removed',
    ])
    expect(model.lines).toEqual([UNDO_WORDS.held])
    expect(labels(model)).toEqual(['Cancel', 'Revert'])
    expect(model.actions[0]?.body).toEqual({})
  })

  test('what is not put back, and nothing where there is none', () => {
    expect(undoDialog('Spring sale', { ...preview, notBack: [] }).notBack).toBeUndefined()
    const notBack = [{ name: 'About', what: 'draft' }]
    const made = [{ name: 'Offers', becomes: 'unpublished' }]
    const once = undoDialog('Spring sale', { ...preview, items: made, notBack })
    expect(once.rows).toEqual([{ name: 'Offers', says: 'Unpublished' }])
    expect(once.notBack).toEqual({
      line: 'Not put back:',
      rows: [{ name: 'About', says: 'Its draft' }],
    })
    const back = undoDialog('No Danish', {
      ...preview,
      items: [{ name: 'Danish', becomes: 'empty' }],
      emptied: [{ name: 'Danish' }],
    })
    expect(back.rows).toEqual([])
    expect(back.notBack?.rows).toEqual([{ name: 'Danish', says: 'What was in it' }])
  })

  test('how many come back below what was deleted, and what is left (story 931)', () => {
    const left = ['Left in the recycle bin: "Old".']
    const items = [{ name: 'Offers', becomes: 'back', below: 12 }]
    const model = undoDialog('Tidy up', { ...preview, items, left })
    expect(model.rows).toEqual([{ name: 'Offers', says: 'Goes back, with 12 below it' }])
    expect(model.lines).toEqual([UNDO_WORDS.held, ...left])
  })

  test('what is live again, and in which languages (story 1162)', () => {
    const items = [
      { name: 'Guide', becomes: 'back', live: ['Danish', 'Dutch'] },
      { name: 'Home', becomes: 'back', live: [] },
    ]
    expect(undoDialog('Tidy up', { ...preview, items }).rows).toEqual([
      { name: 'Guide', says: 'Goes back, live again in Danish and Dutch' },
      { name: 'Home', says: 'Goes back, live again' },
    ])
  })

  test('a language that goes: what is in it is said, and what was said is accepted', () => {
    const atOnce = 'member-types/member.type.ts is changed in Main.'
    const goes = [{ says: 'Dutch is used by 1 page.', accept: 'language-values-dropped:nl@1' }]
    const items = [{ name: 'Dutch', becomes: 'removed' }]
    const model = undoDialog('Dutch', { ...preview, items, goes, atOnce })
    expect(model.lines).toEqual([atOnce, 'Dutch is used by 1 page.'])
    expect(model.rows).toEqual([{ name: 'Dutch', says: 'Removed' }])
    expect(model.actions.map((a: { body: object }) => a.body)).toEqual([
      { accept: ['language-values-dropped:nl@1'] },
    ])
  })

  test('covered: named, for an administrator as for anyone', () => {
    const covered = [{ workflow: 'Editorial review', items: ['Home', 'Offers'] }]
    const model = undoDialog('Spring sale', { ...preview, covered })
    expect(model.lines).toEqual([UNDO_WORDS.held, 'Editorial review covers Home and Offers.'])
    expect(labels(model)).toEqual(['Cancel', 'Revert'])
  })

  test('at once, where no workspace holds something in it: why, and all that changes', () => {
    const atOnce = 'member-types/member.type.ts is changed in Main.'
    const model = undoDialog('Spring sale', { ...preview, inWorkspace: false, atOnce })
    expect(model.lines).toEqual([atOnce])
    expect(model.rows).toHaveLength(3)
    expect(labels(model)).toEqual(['Cancel', 'Revert now'])
    expect(model.actions[0]?.kind).toBe('danger')
  })

  test('changed again since: what by, and nothing but Close', () => {
    const model = undoDialog('Spring sale', {
      ...preview,
      inTheWay: [
        { name: 'Home', by: 'Opening hours' },
        { name: 'Offers', by: null },
      ],
    })
    expect(model.title).toBe("Spring sale can't be reverted")
    expect(model.lines).toEqual(['Changed again since:'])
    expect(model.rows).toEqual([
      { name: 'Home', says: 'Opening hours' },
      { name: 'Offers', says: '' },
    ])
    expect(labels(model)).toEqual(['Close'])
  })

  test('undone: by whom and when, as far as it is known', () => {
    const at = (iso: string) => `at ${iso}`
    expect(undoneLine({ by: { name: 'Sam Reid' }, at: 'noon' }, at)).toBe(
      'Reverted by Sam Reid, at noon',
    )
    expect(undoneLine({ by: null, at: 'noon' }, at)).toBe('Reverted, at noon')
    expect(undoneLine(null, at)).toBe('Reverted')
  })
})
