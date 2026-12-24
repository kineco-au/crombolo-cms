/**
 * Story 703: *Publish to Main* in the back office, by its model: the button, the one step (story
 * 785: one publishing request, with what is typed), and what a failed step leaves.
 */
import { describe, expect, test } from 'bun:test'
import { coveredPrompt } from '../packages/backoffice-host/plugin/covered-prompt-model.js'
import {
  afterAnswer,
  culturesOf,
  keptRequest,
  PUBLISH_TO_MAIN_ACTION,
  PUBLISH_TO_MAIN_CONDITION,
  PUBLISH_TO_MAIN_WORDS,
  publishRequest,
  publishToMainManifests,
  reasonOf,
  schedulesOf,
  UMBRACO_SAVE_AND_PUBLISH,
} from '../packages/backoffice-host/plugin/publish-to-main-model.js'
import { COVERED } from '../packages/server/src/workspaces.ts'

describe('the button (story 703)', () => {
  test('takes the place of Save and publish, its menu its own', () => {
    const apis = { condition: 'C', action: 'A', item: 'I', element: 'E' }
    const manifests = publishToMainManifests(apis)
    expect(manifests.map((m) => [m.type, m.alias])).toEqual([
      ['condition', PUBLISH_TO_MAIN_CONDITION],
      ['workspaceAction', PUBLISH_TO_MAIN_ACTION],
      ['workspaceActionMenuItem', `${PUBLISH_TO_MAIN_ACTION}:Schedule`],
      ['workspaceActionMenuItem', `${PUBLISH_TO_MAIN_ACTION}:Descendants`],
      ['workspaceActionMenuItem', `${PUBLISH_TO_MAIN_ACTION}:Unpublish`],
    ])
    const action = manifests[1] as { overwrites: string[]; meta: { label: string } }
    expect(action.overwrites).toEqual([UMBRACO_SAVE_AND_PUBLISH])
    expect(action.meta.label).toBe('Publish to Main')
    // Umbraco's own items, which write to Main, stay out of its menu (story 778).
    expect(manifests[1]).toMatchObject({ element: 'E' })
  })
})

describe('the rest of its menu (story 778)', () => {
  type Item = {
    type: string
    weight: number
    forWorkspaceActions: string
    meta: { label: string; does?: string }
    conditions?: unknown[]
  }
  const menu = (
    publishToMainManifests({ condition: 'C', action: 'A', item: 'I', element: 'E' }) as Item[]
  ).filter((m) => m.type === 'workspaceActionMenuItem')

  test('schedules, publishes with descendants and unpublishes', () => {
    expect(menu.map((i) => i.meta.label)).toEqual([
      'Schedule publish',
      'Publish with descendants',
      'Unpublish',
    ])
    const weights = menu.map((i) => i.weight)
    expect(weights).toEqual([...weights].sort((a, b) => b - a))
    expect(menu.map((i) => i.meta.does)).toEqual(['schedule', 'descendants', 'unpublish'])
    for (const item of menu) expect(item.forWorkspaceActions).toBe(PUBLISH_TO_MAIN_ACTION)
  })

  test('Unpublish shows only where the server says the person may', () => {
    expect(menu.map((i) => i.conditions)).toEqual([
      undefined,
      undefined,
      [{ alias: PUBLISH_TO_MAIN_CONDITION, match: 'unpublish' }],
    ])
  })
})

describe('the one step, one request (stories 703, 785)', () => {
  const values = {
    id: 'abc',
    documentType: { id: 'note' },
    template: null,
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Open every day' }],
    variants: [{ culture: null, segment: null, name: 'Summer opening hours' }],
  }
  const merged = {
    outcome: 'done',
    route: 'to-main',
    name: 'Summer opening hours',
    workspace: { key: 'ws', name: 'Summer opening hours' },
    pages: [{ key: 'abc', name: 'Summer opening hours', changed: true }],
  }

  test('the page and what is typed in it, published in one request, and the tab stays', () => {
    expect(publishRequest(undefined, { page: 'abc', values })).toEqual({
      action: 'publish',
      body: { page: 'abc', send: false, values },
    })
    expect(afterAnswer(merged)).toEqual({ next: 'stay' })
  })

  test('a failed merge keeps the change in its workspace, switches there and says why', () => {
    expect(
      afterAnswer({
        outcome: 'refused',
        stage: 'publish',
        reasons: ['Main changed this page since'],
        keptIn: { key: 'ws', name: 'Summer opening hours' },
      }),
    ).toEqual({
      next: 'move',
      to: 'ws',
      said: 'Not published to Main: Main changed this page since. Your change is kept here.',
    })
  })

  test('what a workflow covers is kept in its workspace, switched to, in the words of the merge', () => {
    expect(PUBLISH_TO_MAIN_WORDS.covered).toBe(COVERED)
    expect(
      afterAnswer({
        outcome: 'needs-approval',
        name: 'Summer opening hours',
        workflow: { name: 'Sign-off' },
        workflows: ['Sign-off'],
        workspace: { key: 'ws', name: 'Summer opening hours' },
        pages: [],
      }),
    ).toEqual({
      next: 'move',
      to: 'ws',
      said: 'Not published to Main: A workflow covers this workspace: send it for approval. Your change is kept here.',
    })
    for (const does of [undefined, 'schedule', 'descendants', 'unpublish'])
      expect(publishRequest(does, { page: 'abc', values }).body).toMatchObject({ send: false })
  })

  test('refused before anything was saved, nothing is kept; refused after, it is, switched to', () => {
    expect(
      afterAnswer({
        outcome: 'refused',
        stage: 'work',
        reasons: ['body: Value cannot be empty'],
        keptIn: null,
      }),
    ).toEqual({ next: 'nothing', told: 'body: Value cannot be empty.' })
    expect(
      afterAnswer({
        outcome: 'refused',
        stage: 'check',
        reasons: ['You may not do that to this page.'],
        keptIn: null,
      }),
    ).toEqual({ next: 'nothing', told: 'You may not do that to this page.' })
    const kept = afterAnswer({
      outcome: 'refused',
      stage: 'work',
      reasons: ['It could not be published.'],
      keptIn: { key: 'ws', name: 'Summer opening hours' },
    })
    expect(kept).toEqual({ next: 'move', to: 'ws', told: 'It could not be published.' })
    expect(kept).not.toHaveProperty('said')
  })

  test('a publish its checks stop is saved as typed in a workspace named after the page (story 778)', () => {
    expect(keptRequest({ page: 'abc', values, name: 'Summer opening hours' })).toEqual({
      action: 'save-draft',
      body: { page: 'abc', values, into: { name: 'Summer opening hours' } },
    })
  })

  test('each item of the menu is its own request; only with descendants do the pages below go (story 778)', () => {
    const schedules = [{ culture: null, publishAt: '2027-01-01T09:00:00.000Z', unpublishAt: null }]
    expect(publishRequest('schedule', { page: 'abc', values, schedules })).toEqual({
      action: 'schedule',
      body: { page: 'abc', send: false, values, schedules },
    })
    expect(
      publishRequest('descendants', {
        page: 'abc',
        values,
        cultures: ['en-GB'],
        includeUnpublished: true,
      }),
    ).toEqual({
      action: 'publish',
      body: {
        page: 'abc',
        send: false,
        cultures: ['en-GB'],
        values,
        below: true,
        includeUnpublished: true,
      },
    })
    expect(publishRequest('unpublish', { page: 'abc', cultures: ['en-GB'] })).toEqual({
      action: 'unpublish',
      body: { page: 'abc', send: false, cultures: ['en-GB'] },
    })
    for (const does of ['schedule', 'unpublish', undefined])
      expect(publishRequest(does, { page: 'abc', values }).body).not.toHaveProperty('below')
  })

  test("the schedule dialog's times, and the languages named", () => {
    expect(
      schedulesOf([
        { culture: 'en-GB', schedule: { publishTime: '2027-01-01T09:00:00Z', unpublishTime: '' } },
        { culture: null, schedule: { publishTime: 'not a date', unpublishTime: null } },
      ]),
    ).toEqual([
      { culture: 'en-GB', publishAt: '2027-01-01T09:00:00.000Z', unpublishAt: null },
      { culture: null, publishAt: null, unpublishAt: null },
    ])
    expect(culturesOf([{ culture: 'en-GB' }, { culture: null }, { culture: 'en-GB' }])).toEqual([
      'en-GB',
    ])
  })

  test('the reason is the refusals, as sentences', () => {
    expect(reasonOf(['You may not make these changes.'])).toBe('You may not make these changes.')
    expect(reasonOf(['Covered'])).toBe('Covered.')
    expect(reasonOf(['Offline', 'Try again'])).toBe('Offline Try again.')
    expect(reasonOf([])).toBe('')
  })
})

describe("the covered prompt's interceptors carry a save into a workspace (stories 703, 716)", () => {
  const API = 'http://site.test/admin/management/api/v1/document/abc'
  const prompt = () =>
    coveredPrompt({
      ask: async () => undefined,
      open: async () => ({ key: 'x' }),
      send: async () => new Response(null),
      switchTo: async () => {},
      chosen: () => null,
      settle: async () => {},
    })

  test('what runs inside goes to the workspace, and whether it wrote or failed is answered', async () => {
    const p = prompt()
    const done = await p.inWorkspace('ws', async () => {
      const save = p.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
      expect(save.headers.get('Crombolo-Workspace')).toBe('ws')
      await p.onResponse(new Response(null, { status: 200 }), save)
      const publish = p.onRequest(new Request(`${API}/publish`, { method: 'PUT', body: '{}' }))
      await p.onResponse(new Response(null, { status: 400 }), publish)
    })
    expect(done).toEqual({ wrote: true, failed: true, saved: true })
    const after = p.onRequest(new Request(API, { method: 'PUT', body: '{}' }))
    expect(after.headers.get('Crombolo-Workspace')).toBeNull()
    expect(await p.inWorkspace('ws', async () => {})).toEqual({
      wrote: false,
      failed: false,
      saved: false,
    })
  })
})
