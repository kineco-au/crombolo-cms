/** Story 744: what the Inbox says of an entry: its answers by their kind, and when it came. */
import { describe, expect, test } from 'bun:test'
import {
  answerSays,
  entryAbout,
  failedSays,
  receivedSays,
  sentFromWords,
} from '../packages/backoffice-host/plugin/form-entries-words.js'
import { chosenIn, isTable } from '../packages/backoffice-host/plugin/inbox-model.js'

const now = new Date(2026, 11, 22, 18, 30)
const locale = 'en-GB'
const says = (shows: string, values: string[], short = false) =>
  answerSays({ shows, values }, { short, now, locale })

describe('an answer', () => {
  test('is in words, by its kind', () => {
    expect(says('text', ['Window'])).toBe('Window')
    expect(says('text', ['Fish', 'Meat'])).toBe('Fish, Meat')
    expect(answerSays({ values: ['k-17'], labels: ['Sales team'] })).toBe('Sales team')
    expect(says('yesNo', ['true'])).toBe('Yes')
    expect(says('yesNo', ['false'])).toBe('No')
    expect(says('number', ['12'])).toBe('12')
  })

  test('not given says nothing', () => {
    for (const shows of ['text', 'number', 'date', 'yesNo'])
      for (const values of [[], ['']]) expect(says(shows, values), shows).toBe('')
  })

  test('a date is its day, with its time where it has one, and no year near by in a column', () => {
    expect(says('time', ['2026-12-24T19:00'])).toBe('24 December 2026, 19:00')
    expect(says('time', ['2026-12-24T19:00'], true)).toBe('24 Dec, 19:00')
    expect(says('time', ['2027-01-02T12:00'], true)).toBe('2 Jan, 12:00')
    expect(says('date', ['1990-06-01'], true)).toBe('1 Jun 1990')
    expect(says('date', ['2026-12-24'])).toBe('24 December 2026')
    expect(says('date', ['next week'])).toBe('next week')
  })
})

test('when an entry came', () => {
  const at = (...parts: [number, number, number, number, number]) =>
    receivedSays(new Date(...parts).toISOString(), now, locale)
  expect(at(2026, 11, 22, 18, 30)).toBe('Just now')
  expect(at(2026, 11, 22, 18, 29)).toBe('1 minute ago')
  expect(at(2026, 11, 22, 18, 18)).toBe('12 minutes ago')
  expect(at(2026, 11, 22, 17, 20)).toBe('1 hour ago')
  expect(at(2026, 11, 22, 0, 10)).toBe('18 hours ago')
  expect(at(2026, 11, 21, 23, 59)).toBe('Yesterday')
  expect(at(2026, 11, 20, 9, 0)).toBe('20 Dec')
  expect(at(2025, 11, 20, 9, 0)).toBe('20 Dec 2025')
})

test('an opened entry says when, in which language, and what more is given', () => {
  const createDate = new Date(2026, 11, 22, 18, 19).toISOString()
  expect(entryAbout({ createDate, culture: 'en' }, [undefined], locale)).toBe(
    '22 December 2026, 18:19, English',
  )
  expect(entryAbout({ createDate, culture: null }, ['Contact us'], locale)).toBe(
    '22 December 2026, 18:19, Contact us',
  )
  // Story 749: the page it was sent from, or an entry from before's Library form.
  for (const [place, says] of [
    [{ kind: 'page', name: 'Contact' }, 'Contact'],
    [{ kind: 'page', name: null }, 'A deleted page'],
    [{ kind: 'library', name: 'Contact – Sales' }, 'Contact – Sales'],
    [{ kind: 'library', name: null }, 'A deleted Library form'],
    [null, undefined],
  ] as const)
    expect(sentFromWords(place)).toBe(says)
})

test('one form’s entries are a table, and every form’s are not', () => {
  const at = (query: string) => chosenIn('/crombolo/section/inbox/view/items', query)
  expect(isTable(at('?kind=entry&form=tableBookings'))).toBe(true)
  expect(isTable(at('?kind=entry'))).toBe(false)
  expect(isTable(at('?form=tableBookings'))).toBe(false)
})

test('an entry whose next step failed says what was decided', () => {
  expect(failedSays({ state: 'approved' })).toBe('Approved, but the next step failed')
  expect(failedSays({ state: 'rejected' })).toBe('Rejected, but the next step failed')
})
