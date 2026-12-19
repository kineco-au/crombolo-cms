/** Story 583: what the Comments panel, the marks on fields and the Inbox's rows work out. */
import { describe, expect, test } from 'bun:test'
import {
  commentCount,
  commentSays,
  listed,
  markLabel,
  mentionAt,
  openOn,
  partsOf,
  placeOf,
  startsThread,
  stillMentioned,
  withMention,
} from '../packages/backoffice-host/plugin/comments-model.js'

const thread = (id: string, at: string, more: Record<string, unknown> = {}) => ({
  id,
  property: null as { alias: string; name: string } | null,
  culture: null as string | null,
  resolved: null as object | null,
  comments: [{ at }],
  ...more,
})

describe('mentioning someone', () => {
  test('is offered after an @ that starts a word, and finished at the caret', () => {
    expect(mentionAt('Ask @sa', 7)).toEqual({ from: 4, query: 'sa' })
    expect(mentionAt('@', 1)).toEqual({ from: 0, query: '' })
    expect(mentionAt('me@example', 10)).toBeUndefined()
    expect(mentionAt('@sam done', 9)).toBeUndefined()
    expect(withMention('Ask @sa about it', 7, 'Sam Lee')).toEqual({
      text: 'Ask @Sam Lee about it',
      caret: 13,
    })
  })

  test('counts only those still named, each once', () => {
    const sam = { key: 's', name: 'Sam Lee' }
    const kit = { key: 'k', name: 'Kit' }
    expect(stillMentioned('Over to @Sam Lee', [sam, kit, sam])).toEqual([sam])
  })

  test('marks their names in the text, the longest first', () => {
    expect(partsOf('@Sam Lee and @Sam', [{ name: 'Sam' }, { name: 'Sam Lee' }])).toEqual([
      { text: '@Sam Lee', mention: true },
      { text: ' and ', mention: false },
      { text: '@Sam', mention: true },
    ])
    expect(partsOf('a (b)', [])).toEqual([{ text: 'a (b)', mention: false }])
  })
})

test('a field counts its open threads in the language shown', () => {
  const title = { alias: 'title', name: 'Title' }
  const threads = [
    thread('1', '2026-12-01', { property: title, culture: 'en-US' }),
    thread('2', '2026-12-01', { property: title, culture: 'fr-FR' }),
    thread('3', '2026-12-01', { property: title, culture: 'en-US', resolved: {} }),
    thread('4', '2026-12-01'),
  ]
  expect(openOn(threads, 'title', 'en-US')).toBe(1)
  expect(openOn(threads, 'code', null)).toBe(0)
  expect(placeOf(threads[0])).toBe('Title (en-US)')
  expect(placeOf(threads[3])).toBe('The page')
  expect([0, 1, 2].map((n) => markLabel('Title', n))).toEqual([
    'Comment on Title',
    '1 open comment on Title',
    '2 open comments on Title',
  ])
})

test('threads are listed open or resolved, the last said first', () => {
  const threads = [
    thread('old', '2026-12-01'),
    thread('done', '2026-12-03', { resolved: {} }),
    thread('new', '2026-12-02'),
  ]
  expect(listed(threads, false).map((t: { id: string }) => t.id)).toEqual(['new', 'old'])
  expect(listed(threads, true).map((t: { id: string }) => t.id)).toEqual(['done'])
})

test('the Inbox says whether it names the reader or answers them', () => {
  expect(commentSays({ reason: 'mention', text: 'Look' })).toBe('Mentioned you: Look')
  expect(commentSays({ reason: 'reply', text: 'Done' })).toBe('Replied: Done')
})

test('story 675: the page’s own thread is answered, and a list counts each page’s comments', () => {
  expect(startsThread([])).toBe(true)
  expect(
    startsThread([{ ...thread('a', '2026-01-01'), property: { alias: 'title', name: 'Title' } }]),
  ).toBe(true)
  expect(startsThread([thread('b', '2026-01-01', { resolved: {} })])).toBe(false)
  expect(commentCount(1)).toBe('1 comment')
  expect(commentCount(3)).toBe('3 comments')
})
