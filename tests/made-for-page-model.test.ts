/**
 * Story 1118: which of *Publish…* and *Unpublish…* a page in Main has, by how it stands and what
 * the person may do; what each asks; and the rows of *In workspaces*.
 */
import { describe, expect, test } from 'bun:test'
import { backTo } from '../packages/backoffice-host/plugin/change-page-model.js'
import {
  dialogLabel,
  MADE_ACTIONS,
  madeForPageManifests,
  offers,
  toAsk,
} from '../packages/backoffice-host/plugin/made-for-page-model.js'
import { IN_WORKSPACE } from '../packages/backoffice-host/plugin/main-read-only-model.js'
import { inWorkspaceRows } from '../packages/backoffice-host/plugin/workspace-drafts-model.js'

const may = { unpublish: true, bringBack: true }
const language = (culture: string, live: boolean) => ({ culture, live })
const page = (live: boolean, more = {}) => ({ live, cultures: [], may, ...more })
const has = (stands?: { live: boolean }) =>
  MADE_ACTIONS.filter(({ action, asks }) => offers(stands, action, asks)).map(({ label }) => label)

describe('the buttons of a page in Main (story 1118)', () => {
  test('one that is live is taken down, and one that is down put up', () => {
    expect(has(page(true))).toEqual(['Unpublish…'])
    expect(has(page(false))).toEqual(['Publish…'])
  })

  test('one live in some languages and down in others has both', () => {
    const both = page(true, { cultures: [language('en-US', true), language('da-DK', false)] })
    expect(has(both)).toEqual(['Unpublish…', 'Publish…'])
    expect(has(page(true, { cultures: [language('en-US', true)] }))).toEqual(['Unpublish…'])
    expect(has(page(false, { cultures: [language('en-US', false)] }))).toEqual(['Publish…'])
  })

  test('neither for someone who may not, nor before it is known', () => {
    const barred = { unpublish: false, bringBack: false }
    expect(has(page(true, { may: barred }))).toEqual([])
    expect(has(page(false, { may: barred }))).toEqual([])
    expect(has(page(true, { may: { ...may, unpublish: false } }))).toEqual([])
    expect(has(undefined)).toEqual([])
  })

  test('someone who may only ask is offered to request it', () => {
    const barred = { unpublish: false, bringBack: false }
    const asks = { may: barred, asks: may }
    expect(has(page(true, asks))).toEqual(['Request to unpublish…'])
    expect(has(page(false, asks))).toEqual(['Request to publish…'])
    const both = { cultures: [language('en-US', true), language('da-DK', false)] }
    expect(
      has(page(true, { ...both, may: { ...may, unpublish: false }, asks: { unpublish: true } })),
    ).toEqual(['Publish…', 'Request to unpublish…'])
  })

  test('the dialog for the languages says the same', () => {
    expect(
      ['unpublish', 'bring-back'].flatMap((action) =>
        [false, true].map((asks) => dialogLabel(action, asks)),
      ),
    ).toEqual(['Unpublish', 'Request to unpublish', 'Publish', 'Request to publish'])
  })

  test('which languages is asked of a page in several, and not of one', () => {
    const several = page(true, {
      cultures: [language('en-US', true), language('da-DK', false), language('de-DE', true)],
    })
    expect(toAsk(several, 'unpublish')).toEqual({ ask: true, cultures: ['en-US', 'de-DE'] })
    expect(toAsk(several, 'bring-back')).toEqual({ ask: true, cultures: ['da-DK'] })
    const one = page(true, { cultures: [language('en-US', true)] })
    expect(toAsk(one, 'unpublish')).toEqual({ ask: false, cultures: ['en-US'] })
    expect(toAsk(page(true), 'unpublish')).toEqual({ ask: false, cultures: undefined })
  })

  test('in the bar and in the tree’s menu, in Main alone', () => {
    const manifests = madeForPageManifests({ bar: class {}, menu: class {} })
    expect(manifests.map(({ type, meta }) => [type, meta.label])).toEqual([
      ['workspaceAction', 'Unpublish…'],
      ['entityAction', 'Unpublish…'],
      ['workspaceAction', 'Publish…'],
      ['entityAction', 'Publish…'],
      ['workspaceAction', 'Request to unpublish…'],
      ['entityAction', 'Request to unpublish…'],
      ['workspaceAction', 'Request to publish…'],
      ['entityAction', 'Request to publish…'],
    ])
    expect(new Set(manifests.map(({ alias }) => alias)).size).toBe(manifests.length)
    for (const { conditions } of manifests)
      expect(conditions).toContainEqual({ alias: IN_WORKSPACE, match: false })
  })
})

describe('In workspaces, on an item (story 1118)', () => {
  const at = '2026-12-31T09:00:00.000Z'
  const timed = '2027-01-31T18:00:00.000Z'
  const answer = {
    mine: [
      {
        workspace: { key: 'a', name: 'Sale' },
        owned: true,
        owner: 'Me',
        does: 'edited',
        stands: 'open',
        at,
      },
      {
        workspace: { key: 'b', name: 'Shared' },
        owned: false,
        owner: 'Tom Reyes',
        does: 'deleted',
        stands: 'open',
        at,
      },
    ],
    items: [
      { owner: 'Ben Carter', does: 'moved', stands: 'open', at },
      {
        workspace: { key: 'c', name: 'Summer' },
        owner: 'Ann Lee',
        does: 'edited',
        stands: 'waiting',
        at,
      },
    ],
    changes: [
      {
        mine: true,
        owner: 'Me',
        change: { key: 'd', name: 'Home' },
        does: 'unpublished',
        stands: 'scheduled',
        goLive: { at: timed },
        at,
      },
      { mine: false, owner: 'Ann Lee', does: 'brought back', stands: 'open', at },
    ],
  }
  const rows = (here?: string) =>
    inWorkspaceRows(answer, { here, timeZone: 'UTC', now: Date.parse(at) }).map((row) => [
      row.name,
      row.about,
      row.tag?.says,
      row.time?.says,
      row.opens,
    ])

  test('each by its name, what it does, whose it is, its time and where it opens', () => {
    expect(rows()).toEqual([
      ['Sale', 'Edited · You', undefined, undefined, { workspace: 'a' }],
      ['Shared', 'Deleted · Tom Reyes', undefined, undefined, { workspace: 'b' }],
      ['Home', 'Unpublished · You', 'Scheduled', '31 Jan, 18:00', { change: 'd' }],
      ['Ben Carter’s workspace', 'Moved', undefined, undefined, undefined],
      ['Summer', 'Edited · Ann Lee', 'Waiting for approval', undefined, { workspace: 'c' }],
      ['Ann Lee’s change', 'Brought back', undefined, undefined, undefined],
    ])
  })

  test('leaves out the workspace the tab is in, and says nothing of an answer not read', () => {
    expect(rows('a').map(([name]) => name)).not.toContain('Sale')
    expect(inWorkspaceRows(null)).toEqual([])
    expect(inWorkspaceRows({ mine: [], items: [] })).toEqual([])
  })
})

test('a change’s page leads back to the page it was opened from, where it changes it', () => {
  const change = { pageChanges: [{ key: 'AB', kind: 'document', name: 'Summer offer' }] }
  expect(backTo(change, 'ab')).toEqual({
    label: 'Back to Summer offer',
    path: 'section/content/workspace/document/edit/AB',
  })
  expect([backTo(change, 'cd'), backTo(change), backTo(undefined, 'ab')]).toEqual([
    undefined,
    undefined,
    undefined,
  ])
})
