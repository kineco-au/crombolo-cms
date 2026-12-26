/** Story 583: what the Comments panel, the marks on fields and the Inbox's rows work out. */
import { describe, expect, test } from 'bun:test'
import {
  commentCount,
  commentSays,
  itemPlaceOf,
  itemTalk,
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
import { handleProblem, handleTyped } from '../packages/backoffice-host/plugin/handle-model.js'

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
    expect(mentionAt('@sam ', 5)).toBeUndefined()
    expect(mentionAt('@Sam Le', 7)).toEqual({ from: 0, query: 'Sam Le' })
    expect(mentionAt('@one two three four', 19)).toBeUndefined()
    expect(mentionAt('@samlee thanks', 14, [{ handle: 'samlee' }])).toBeUndefined()
    const sam = { name: 'Sam Lee', handle: 'samlee' }
    expect(withMention('Ask @sa about it', 7, sam)).toEqual({
      text: 'Ask @samlee about it',
      caret: 12,
    })
    expect(withMention('Ask @Sam L', 10, sam).text).toBe('Ask @samlee ')
  })

  test('counts only those still named, each once', () => {
    const sam = { key: 's', name: 'Sam Lee', handle: 'samlee' }
    const kit = { key: 'k', name: 'Kit', handle: 'kit' }
    expect(stillMentioned('Over to @samlee', [sam, kit, sam])).toEqual([sam])
    expect(stillMentioned('Over to @Sam Lee', [sam, kit])).toEqual([sam])
    expect(stillMentioned('@kitty, me@kit', [kit])).toEqual([])
  })

  test('marks who is named in the text, by handle or, from before, by name', () => {
    const sam = { name: 'Sam', handle: null }
    const lee = { name: 'Sam Lee', handle: 'samlee' }
    expect(partsOf('@Sam Lee and @Sam', [sam, lee])).toEqual([
      { text: '@Sam Lee', person: lee },
      { text: ' and ' },
      { text: '@Sam', person: sam },
    ])
    expect(partsOf('(@samlee) not @samleeds', [lee])).toEqual([
      { text: '(' },
      { text: '@samlee', person: lee },
      { text: ') not @samleeds' },
    ])
    expect(partsOf('a (b)', [])).toEqual([{ text: 'a (b)' }])
  })
})

test('a handle is letters, two at least, before the server is asked', () => {
  expect(['kit', '@Kit', ' kit '].map(handleProblem)).toEqual(['', '', ''])
  expect(handleProblem('kit2')).toBe('Use letters only')
  expect(handleProblem('kít')).toBe('Use letters only')
  expect(handleProblem('k')).toBe('Use at least 2 letters')
  expect(handleTyped(' @Kit')).toBe('kit')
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

test('an item’s comments in a workspace: how many, how many new, and where they open', () => {
  const said = (id: string, unread = false) => ({ id, at: '2026-01-01', unread })
  const story = { kind: 'page', key: 'aa', name: 'Our story' }
  const long = `property-retired:${'x'.repeat(300)}`
  const loss = { kind: 'loss', key: `${long.slice(0, 200)}#abc`, name: 'Subtitle removed' }
  const title = { alias: 'title', name: 'Title' }
  const talk = {
    mayReply: true,
    threads: [
      { id: 'r', item: story, rejection: true, resolved: null, comments: [said('1')] },
      {
        ...{ id: 't', item: story, rejection: false, resolved: null, property: title },
        ...{ culture: 'en-US', comments: [said('2'), said('3', true)] },
      },
      { id: 'l', item: loss, rejection: true, resolved: {}, comments: [said('4')] },
    ],
    rejected: [{ kind: 'media', key: 'BB', name: 'Beach' }],
  }
  expect(itemTalk(talk, { key: 'AA' })).toMatchObject({ count: 3, fresh: 1, thread: { id: 'r' } })
  expect(itemTalk(talk, { kind: 'loss', key: long })).toMatchObject({
    count: 1,
    thread: { id: 'l' },
    asks: false,
  })
  // Rejected with nothing said: asked about, by whoever may write here.
  expect(itemTalk(talk, { kind: 'media', key: 'bb' })).toMatchObject({ count: 0, asks: true })
  expect(itemTalk({ ...talk, mayReply: false }, { key: 'bb' }).asks).toBe(false)
  expect(itemTalk(undefined, { key: 'aa' })).toMatchObject({ count: 0, asks: false })
  expect(commentCount(2, 1)).toBe('2 comments, 1 new')
  expect(itemPlaceOf(talk.threads[0])).toBe('Our story')
  expect(itemPlaceOf(talk.threads[1])).toBe('Our story, Title (en-US)')
  // A rejection is not the page's own thread, which can still be started.
  expect(startsThread([{ ...thread('a', '2026-01-01'), rejection: true }])).toBe(true)
})
