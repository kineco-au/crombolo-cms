/** Story 793: what a page's bar holds in a workspace, and what publishing one says it does. */
import { describe, expect, test } from 'bun:test'
import * as model from '../packages/backoffice-host/plugin/workspace-bar-model.js'

const {
  alsoWords,
  barShows,
  LIVE_CONDITION,
  LIVE_WORDS,
  PUBLISHES_ONE,
  publishRows,
  shortNames,
  standingOf,
  workspaceBarManifests,
} = model

const may = { unpublish: true, bringBack: true }
const at = (live: boolean, was: boolean, more = {}) => ({
  made: false,
  live,
  was,
  cultures: [],
  workspace: 'Spring sale',
  may,
  ...more,
})

describe("a page's bar in a workspace (story 793)", () => {
  test('a page that will be live is unpublished; one that will not is brought back', () => {
    expect(standingOf(at(true, true))).toMatchObject({ menu: 'unpublish', tag: false })
    expect(standingOf(at(true, true)).line).toBeUndefined()
    expect(standingOf(at(false, true))).toMatchObject({
      menu: 'bring-back',
      tag: false,
      line: 'Comes down when Spring sale is published',
    })
    expect(standingOf(at(false, false))).toMatchObject({ menu: 'bring-back', tag: true })
    expect(standingOf(at(false, false)).line).toBeUndefined()
    expect(standingOf(at(true, false))).toMatchObject({
      menu: 'unpublish',
      tag: true,
      line: 'Goes live when Spring sale is published',
    })
  })

  test('one made in the workspace has no menu, nor a tag; nor has a page in Main', () => {
    for (const answer of [at(true, false, { made: true }), undefined]) {
      const stands = standingOf(answer)
      expect(stands).toMatchObject({ tag: false, schedule: false })
      expect(barShows(stands, 'menu')).toBe(false)
    }
  })

  test('someone who may not is offered neither', () => {
    const stands = standingOf(at(false, false, { may: { unpublish: true, bringBack: false } }))
    expect(stands).toMatchObject({ menu: undefined, tag: true, schedule: false })
    expect(barShows(stands, 'menu')).toBe(false)
  })

  test('the language open stands by itself', () => {
    const cultures = [
      { culture: 'en-US', live: true, was: true, made: false },
      { culture: 'da-DK', live: false, was: false, made: false },
      { culture: 'de-DE', live: true, was: false, made: true },
    ]
    const page = at(true, true, { cultures })
    expect(standingOf(page, 'en-US')).toMatchObject({ menu: 'unpublish', tag: false })
    expect(standingOf(page, 'da-dk')).toMatchObject({ menu: 'bring-back', tag: true })
    expect(standingOf(page, 'de-DE')).toMatchObject({ menu: undefined, tag: false })
    expect(standingOf(page, 'fr-FR')).toMatchObject({ menu: undefined, tag: false })
  })

  test('Save is the one main button, last; nothing there publishes', () => {
    const manifests = workspaceBarManifests({}) as Array<{
      type: string
      alias: string
      weight?: number
      overwrites?: string[]
      meta?: { label: string; look?: string; color?: string }
      conditions?: Array<{ alias: string; match?: unknown }>
    }>
    const actions = manifests.filter((m) => m.type === 'workspaceAction')
    expect(actions.map((a) => a.meta?.label)).toEqual(['More', 'Save', 'More', 'Save'])
    for (const action of actions)
      expect(action.conditions).toContainEqual({
        alias: 'Crombolo.Condition.InWorkspace',
        match: true,
      })
    const save = actions.filter((a) => a.meta?.label === 'Save')
    expect(save.map((a) => a.overwrites)).toEqual([
      ['Umb.WorkspaceAction.Document.Save'],
      ['Umb.WorkspaceAction.Element.Save'],
    ])
    expect(save.every((a) => a.meta?.look === 'primary' && a.meta.color === 'positive')).toBe(true)
    expect(Math.max(...save.map((a) => a.weight as number))).toBeLessThan(
      Math.min(...actions.filter((a) => a.meta?.label === 'More').map((a) => a.weight as number)),
    )
    const items = manifests.filter((m) => m.type === 'workspaceActionMenuItem')
    expect(new Set(items.map((i) => i.meta?.label))).toEqual(
      new Set(['Unpublish', 'Bring back', 'Schedule publish']),
    )
    expect(items.every((i) => i.conditions?.[0]?.alias === LIVE_CONDITION)).toBe(true)
    expect(PUBLISHES_ONE).toContain('Umb.WorkspaceAction.Document.SaveAndPublish')
    expect(PUBLISHES_ONE).toContain('Umb.EntityBulkAction.Element.Publish')
  })
})

describe('what publishing a workspace says (story 793)', () => {
  const all = { cultures: null }
  const page = (name: string, goes: object, more = {}) => ({
    name,
    kind: 'document',
    publish: null,
    unpublish: null,
    stays: null,
    scheduled: null,
    ...goes,
    ...more,
  })

  test('a row for each way that has any', () => {
    const plan = {
      pages: [
        page('Home', { publish: all }),
        page('Offers', { publish: all }),
        page('Hours', { publish: all }, { kind: 'element' }),
        page('About us', { unpublish: all }),
        page('Old menu', { stays: all }),
        page('Launch', { scheduled: all }),
        page('Banner', {}, { kind: 'media', image: true }),
        page('Logo', {}, { kind: 'media', image: true }),
        page('Prices', { publish: { cultures: ['en-US'] }, unpublish: { cultures: ['da-DK'] } }),
      ],
      pending: [{ kind: 'move' }, { kind: 'trash' }],
    }
    const files = [{ path: 'components/content-types/offer.type.ts' }]
    expect(publishRows(plan, files)).toEqual([
      { label: 'Go live', says: '3 pages, 1 Library item' },
      { label: 'Comes down', says: 'About us, Prices (da-DK)' },
      { label: 'Stays down', says: 'Old menu' },
      { label: 'Scheduled', says: 'Launch' },
      { label: 'Also', says: '2 images, 1 content type, 1 moved, 1 deleted' },
    ])
    expect(publishRows({ pages: [], pending: [] })).toEqual([])
    expect(alsoWords({ files: 1 })).toBe('1 file')
  })

  test('its words', () => {
    expect(shortNames(['Home', 'Easter offers', 'A', 'B', 'C', 'D', 'E'])).toBe(
      'Home, Easter offers and 5 more',
    )
    expect(shortNames(['Home', 'About us'])).toBe('Home, About us')
    expect(LIVE_WORDS.nowLive(3, 'Spring sale')).toBe('3 pages now go live with Spring sale')
    expect(LIVE_WORDS.nowLive(1, 'Spring sale')).toBe('1 page now goes live with Spring sale')
    expect(LIVE_WORDS.arrives(['Easter offers', 'Delivery FAQ'])).toBe(
      '2 arrive not live: Easter offers, Delivery FAQ',
    )
  })
})
