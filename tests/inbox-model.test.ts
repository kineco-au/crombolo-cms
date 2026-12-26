/** Story 632: what the Inbox's address holds, its old addresses, its pills and its rows. */
import { describe, expect, test } from 'bun:test'
import { formEntriesHref } from '../packages/backoffice-host/plugin/form-entries-client.js'
import {
  chosenIn,
  emptySays,
  inboxHref,
  itemId,
  itemNamed,
  listQuery,
  nextAfter,
  pageOptions,
  pillsFor,
  rowOf,
  stateTag,
  translationAbout,
  translationSays,
} from '../packages/backoffice-host/plugin/inbox-model.js'

const at = (path: string, side: 'here' | 'live' = 'here') => {
  const url = new URL(path, 'https://site.example/crombolo/')
  return chosenIn(url.pathname, url.search, side)
}

describe('the address', () => {
  test('holds what is chosen, and gives it back', () => {
    const chosen = {
      kind: 'entry',
      show: 'everything',
      page: 2,
      form: 'contact',
      search: 'a b',
      item: 'entry:1',
    }
    const href = inboxHref(chosen, 'here', '/crombolo')
    expect(href).toStartWith('/crombolo/section/inbox/view/items?kind=entry&show=everything')
    expect(at(href)).toEqual(chosen)
    expect(inboxHref({ kind: '', show: 'you', page: 1 }, 'live', '/crombolo')).toBe(
      '/crombolo/live/section/inbox/view/items',
    )
  })

  test.each([
    ['section/inbox', { kind: '', show: 'you' }],
    ['section/inbox/view/approvals', { kind: '', show: 'you' }],
    ['section/inbox/view/entries', { kind: 'entry', show: 'you' }],
    ['section/inbox/view/entries?review=1', { kind: 'entry', show: 'you' }],
    ['section/inbox/view/entries?form=news', { kind: 'entry', show: 'everything', form: 'news' }],
  ])('%s opens the same thing as before', (path, chosen) => {
    expect(at(path)).toEqual({ ...chosen, page: 1 })
  })

  test('the live side has entries and received files alone', () => {
    expect(at('live/section/inbox', 'live').kind).toBe('entry')
    expect(at('live/section/inbox/view/items?kind=approval', 'live').kind).toBe('entry')
    expect(at('live/section/inbox/view/received', 'live').kind).toBe('received')
    expect(at('section/inbox/view/items?kind=received').kind).toBe('')
  })

  test('filters of form entries are for them alone', () => {
    expect(at('section/inbox/view/items?kind=approval&form=news')).not.toHaveProperty('form')
    expect(listQuery({ kind: 'approval', show: 'done', page: 3, form: 'news' })).toEqual({
      kind: 'approval',
      show: 'done',
      skip: 50,
      take: 25,
    })
    expect(formEntriesHref('news', 'here', '/crombolo')).toBe(
      '/crombolo/section/inbox/view/items?kind=entry&show=everything&form=news',
    )
  })
})

test('a pill for each kind the reader may open, and All where there are several', () => {
  expect(
    pillsFor('here', { approval: 2, entry: 3, comment: 1 }).map((p) => [p.label, p.count]),
  ).toEqual([
    ['All', 6],
    ['Comments', 1],
    ['Form entries', 3],
    ['Approvals', 2],
  ])
  expect(pillsFor('here', { entry: 3 }).map((p) => p.label)).toEqual(['Form entries'])
  expect(pillsFor('live', { entry: 3 }).map((p) => p.label)).toEqual([
    'Form entries',
    'Received files',
  ])
})

test('a form’s entries are filtered by the page they were sent from (story 749)', () => {
  const pages = [
    { key: 'p1', name: 'Contact' },
    { key: 'p2', name: null },
    { key: null, name: null },
  ]
  expect(pageOptions(pages, 'p1').map(({ name, value }) => [value, name])).toEqual([
    ['', 'Any page'],
    ['p1', 'Contact'],
    ['p2', 'A deleted page'],
    ['none', 'No page'],
  ])
  expect(pageOptions(pages, 'p1').find((option) => option.selected)?.value).toBe('p1')
  expect(pageOptions(pages.slice(0, 1))).toEqual([])
  const chosen = { kind: 'entry', show: 'everything', page: 1, form: 'news', sentFrom: 'p1' }
  expect(at(inboxHref(chosen, 'here', '/crombolo'))).toEqual(chosen)
  expect(listQuery(chosen)).toMatchObject({ form: 'news', sentFrom: 'p1', skip: 0 })
  // An address from before narrows by no Library form.
  expect(at('section/inbox/view/items?kind=entry&form=news&library=x')).not.toHaveProperty(
    'library',
  )
})

test('once an item is decided the next opens, and the one before after the last', () => {
  const items = ['1', '2', '3'].map((key) => ({ kind: 'entry', key }))
  expect(nextAfter(items, 'entry:1')).toBe('entry:2')
  expect(nextAfter(items, 'entry:3')).toBe('entry:2')
  expect(nextAfter(items.slice(0, 1), 'entry:1')).toBeUndefined()
})

test('a comment is named with its thread, which is what opens', () => {
  const id = itemId({ kind: 'comment', thread: 't1', key: 'c1' })
  expect(itemNamed(id)).toEqual({ kind: 'comment', key: 't1' })
  expect(itemNamed('page:1')).toBeUndefined()
})

test('an entry nobody reviews has no state to say', () => {
  expect(stateTag({ kind: 'entry', state: 'submitted', reviewed: false })).toBeUndefined()
  expect(stateTag({ kind: 'entry', state: 'submitted', reviewed: true })?.[1]).toBe('Waiting')
  expect(emptySays({ show: 'you' })).toBe('No items to review')
  expect(emptySays({ show: 'you', search: 'x' })).toBe('Nothing to show.')
})

describe('a translation back for review (story 600)', () => {
  const back = {
    kind: 'translation',
    key: 'j1',
    name: 'Bakery pages, German (Germany)',
    service: 'DeepL',
    state: 'review',
    sentBy: { key: 'a', name: 'Ada Lovelace' },
    pages: 3,
    dictionary: 0,
    problems: 1,
    at: '2026-12-18T14:36:00Z',
  }

  test('has its own pill, after the others', () => {
    expect(
      pillsFor('here', { approval: 1, entry: 2, comment: 1, translation: 1 }).map((p) => [
        p.label,
        p.count,
      ]),
    ).toEqual([
      ['All', 5],
      ['Comments', 1],
      ['Form entries', 2],
      ['Approvals', 1],
      ['Translations', 1],
    ])
    expect(at('section/inbox/view/items?kind=translation').kind).toBe('translation')
    expect(at('section/inbox/view/items?kind=translation', 'live').kind).toBe('entry')
  })

  test('says where it came back from and what it holds', () => {
    expect(rowOf(back)).toEqual({
      title: 'Bakery pages, German (Germany)',
      says: 'Back from DeepL to review: 3 pages, 1 text that did not fit',
      who: { key: 'a', name: 'Ada Lovelace' },
    })
    expect(translationSays({ ...back, service: null, pages: 1, dictionary: 2, problems: 0 })).toBe(
      'Back to review: 1 page, 2 dictionary items',
    )
    expect(itemNamed(itemId(back))).toEqual({ kind: 'translation', key: 'j1' })
    expect(stateTag(back)?.[1]).toBe('In review')
    expect(stateTag({ ...back, state: 'done' })?.[1]).toBe('Published')
    expect(stateTag({ ...back, state: 'sent' })?.[1]).toBe('Discarded')
  })

  test('opened, says when, who sent it and whom it is shared with', () => {
    const job = {
      returnedAt: '2026-12-18T14:36:00Z',
      service: { name: 'DeepL' },
      sentBy: { name: 'Ada Lovelace' },
      sharedWith: [
        { kind: 'group', key: 'g', name: 'German editors' },
        { kind: 'user', key: 'u', name: 'Grace Hopper' },
      ],
    }
    expect(translationAbout(job, () => 'today, 14:36')).toBe(
      'Back from DeepL today, 14:36. Sent by Ada Lovelace, shared with German editors and Grace Hopper.',
    )
    expect(translationAbout({ ...job, service: null, sharedWith: [] }, () => 'today, 14:36')).toBe(
      'Back today, 14:36. Sent by Ada Lovelace.',
    )
  })
})
