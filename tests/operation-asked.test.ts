/**
 * Story 1138: requesting a publish, withdrawing it, sending it back, publishing and deleting, each
 * before each other, on a workspace that is open and on one that is requested; and sequences of
 * operations whose workspaces are asked for before they go live.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import {
  ASKED_OPERATIONS,
  type AskedOperation,
  type AskedState,
  askedNext,
} from './support/operation-asked.ts'
import { settled } from './support/operation-pairs.ts'
import { fromWords, played, type SequenceTree } from './support/operation-sequences.ts'
import { theirs } from './support/publish-requests.ts'
import {
  closeSites,
  type Site,
  site,
  sitesUndamaged,
  WORKSPACES,
} from './support/waiting-workspaces.ts'

setDefaultTimeout(120_000)
afterEach(async () => {
  await sitesUndamaged().finally(closeSites)
})

/** The writer owns it and asks; the editor is a member, and may publish. */
const doing = (s: Site, key: string): Record<AskedOperation, () => Promise<Response>> => {
  const { writer, editor } = s.people
  const at = `${WORKSPACES}/${key}`
  return {
    request: () => s.call(writer, 'POST', `${at}/request-publish`, {}),
    withdraw: () => s.call(writer, 'POST', `${at}/withdraw`, {}),
    'send back': () => s.call(editor, 'POST', `${at}/decline`, { note: 'Not yet' }),
    publish: () => s.call(editor, 'POST', `${at}/publish`, {}),
    delete: () => s.call(writer, 'DELETE', at),
  }
}

const stateOf = async (s: Site, key: string): Promise<AskedState> => {
  const read = await s.call(s.people.writer, 'GET', `${WORKSPACES}/${key}`)
  if (read.status === 404) return 'deleted'
  const { state, asks } = (await read.json()) as { state: string; asks?: unknown }
  if (state === 'open') return asks ? 'requested' : 'open'
  return state === 'published' ? 'published' : 'deleted'
}

describe(`a workspace requested, and what is done to it next (${dialectUnderTest}, story 1138)`, () => {
  for (const began of ['open', 'requested'] as const)
    test(`each two operations on one that is ${began}`, async () => {
      const s = await site()
      const wrong: string[] = []
      for (const first of ASKED_OPERATIONS)
        for (const then of ASKED_OPERATIONS) {
          const name = `${began} ${first} ${then}`
          const page = await s.page('note', name)
          const key = await theirs(s, name, [[page, 'Changed text']])
          await s.ok(
            await s.call(s.people.writer, 'POST', `${WORKSPACES}/${key}/members`, {
              userKey: await s.keyOf(s.people.editor),
            }),
          )
          const does = doing(s, key)
          let state: AskedState = 'open'
          let live = false
          if (began === 'requested') {
            await s.ok(await does.request(), 201)
            state = 'requested'
          }
          for (const operation of [first, then]) {
            const next = askedNext(state, operation)
            const answer = await does[operation]()
            const said = `${name}: ${operation} answered ${answer.status} ${await answer.text()}`
            if (next ? !answer.ok : answer.status < 400 || answer.status >= 500) wrong.push(said)
            state = next ?? state
            live ||= state === 'published'
            const is = await stateOf(s, key)
            if (is !== state) wrong.push(`${said}, and it is ${is}, not ${state}`)
          }
          const { body } = await s.inMain(page)
          const main = live ? 'Changed text' : `${name} first`
          if (body !== main) wrong.push(`${name}: Main has "${body}"`)
        }
      expect(wrong).toEqual([])
    })
})

describe(`sequences with their workspaces requested first (${dialectUnderTest}, story 1138)`, () => {
  const holds = (name: string, tree: SequenceTree, steps: readonly string[], until = false) =>
    test(name, async () => {
      const { steps: did, faults } = await played({
        tree,
        steps: fromWords(steps),
        asked: true,
        until,
      })
      const left = settled(`asked: ${name}`, faults)
      expect(left.length === 0 ? '' : [...did, ...left].join('\n')).toBe('')
      expect(did.join('\n')).toContain('one workspace, requested')
      expect(did.join('\n')).toMatch(/one workspace, publish: done/)
    })
  const PAGES = [
    'one workspace: make Item',
    'one workspace: publish what step 1 made',
    'one workspace: change Spare',
    'one workspace: go live',
  ]
  holds('pages made, published and changed', 'pages', PAGES)
  holds('the same, up until a time', 'pages', PAGES, true)
  holds('pages changed, and the publish undone', 'pages', [
    'one workspace: change Spare',
    'one workspace: change Item',
    'one workspace: go live',
    'published: undo step 3',
  ])
  holds('two workspaces, one after the other', 'pages', [
    'one workspace: change Item',
    'another: change Spare',
    'one workspace: go live',
    'another: go live',
  ])
  holds('one language of a page', 'mixed', [
    'published: unpublishDanish About',
    'one workspace: publish About',
    'one workspace: go live',
  ])
})
