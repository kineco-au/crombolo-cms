/**
 * Story 697: where a workspace's approvals stand: the stages' columns in the graph, and the view's
 * words and layout from artboard 33.
 */
import { describe, expect, test } from 'bun:test'
import { stageColumns } from '@crombolo/server'
import {
  shortWhen,
  stageLayout,
  stageLine,
  standingModel,
} from '../packages/backoffice-host/plugin/workspace-standing-model.js'

const now = new Date('2026-12-19T12:00:00Z')

describe('a workflow as its graph (story 697)', () => {
  test("a stage's column is the longest run of stages before it", () => {
    const columns = stageColumns({
      stages: [
        { alias: 'draft', approvers: [], next: ['brand', 'legal'] },
        { alias: 'brand', approvers: [], next: ['marketing'] },
        { alias: 'legal', approvers: [], next: ['review'] },
        { alias: 'review', approvers: [], next: ['marketing'] },
        { alias: 'marketing', approvers: [] },
      ],
    } as never)
    expect(Object.fromEntries(columns)).toEqual({
      draft: 0,
      brand: 1,
      legal: 1,
      review: 2,
      marketing: 3,
    })
  })

  test('columns are centred on the tallest, and arrows coloured by the stage they leave', () => {
    const layout = stageLayout([
      { alias: 'a', column: 0, next: ['b', 'c'], state: 'approved' },
      { alias: 'b', column: 1, next: ['d'], state: 'waiting' },
      { alias: 'c', column: 1, next: ['d'], state: 'approved' },
      { alias: 'd', column: 2, next: [], state: 'to-come' },
    ])
    expect(layout.boxes.map((b) => [b.alias, b.x, b.y])).toEqual([
      ['a', 0, 49],
      ['b', 300, 0],
      ['c', 300, 98],
      ['d', 600, 49],
    ])
    expect([layout.width, layout.height]).toEqual([800, 160])
    expect(layout.arrows.map((a) => [a.from, a.to, a.approved])).toEqual([
      ['a', 'b', true],
      ['a', 'c', true],
      ['b', 'd', false],
      ['c', 'd', true],
    ])
    expect(layout.arrows[0]?.path).toBe('M200 80 C250 80 250 31 292 31')
    expect(layout.arrows[0]?.head).toBe('M291 26 L300 31 L291 36')
  })

  test("each stage's words, as the board says them", () => {
    const names = new Map([
      ['legal', 'Legal'],
      ['brand', 'Brand'],
    ])
    expect(
      stageLine(
        { state: 'approved', approvedBy: [{ name: 'Maya Ortiz', at: '2026-12-19T09:50:00Z' }] },
        names,
        now,
        'UTC',
      ),
    ).toBe('✓ Maya Ortiz, 09:50')
    expect(stageLine({ state: 'waiting', approvals: 1, needed: 2 }, names, now, 'UTC')).toBe(
      'Now · 1 of 2 approved',
    )
    expect(stageLine({ state: 'to-come', after: ['legal', 'brand'] }, names, now, 'UTC')).toBe(
      'Waits for Legal and Brand',
    )
    expect(
      stageLine(
        { state: 'sent-back', sentBack: { name: 'Kofi Mensah', at: '2026-12-18T11:20:00Z' } },
        names,
        now,
        'UTC',
      ),
    ).toBe('Sent back · Kofi Mensah, Friday 18 December, 11:20')
    expect(shortWhen('2026-12-19T09:48:00Z', now, 'UTC')).toBe('09:48')
  })

  test('items by stage, a rejection with its note, then what no workflow covers', () => {
    const model = standingModel(
      {
        workflows: [
          {
            key: 'p',
            workflow: { alias: 'signOff', name: 'Sign off' },
            state: 'waiting',
            stages: [
              {
                alias: 'legal',
                name: 'Legal',
                state: 'waiting',
                column: 0,
                next: [],
                after: [],
                approvals: 1,
                needed: 2,
                approvedBy: [],
                sentBack: null,
              },
            ],
            items: [
              {
                kind: 'page',
                key: 'k',
                name: 'Privacy notice',
                where: ['Home', 'About'],
                cells: [
                  {
                    stage: 'legal',
                    says: 'rejected',
                    by: { key: 'u', name: 'Kofi Mensah' },
                    at: '2026-12-19T11:20:00Z',
                    note: 'The refund period must say 30 days.',
                  },
                ],
              },
            ],
          },
        ],
        uncovered: [{ kind: 'library', key: 'l', name: 'Opening times', where: ['Snippets'] }],
      },
      now,
      'UTC',
    )
    const section = model.sections[0]
    expect(section?.tag).toEqual({ says: 'Waiting at Legal', color: 'warning' })
    expect(section?.columns).toEqual(['Legal'])
    expect(section?.rows[0]).toMatchObject({
      name: 'Privacy notice',
      where: 'Home › About',
      cells: [
        {
          says: 'rejected',
          words: '✕ Rejected',
          by: { key: 'u', name: 'Kofi Mensah', when: '11:20' },
        },
      ],
      rejected: true,
    })
    expect(model.uncovered).toEqual([
      { kind: 'library', key: 'l', name: 'Opening times', where: 'Snippets' },
    ])
  })
})
