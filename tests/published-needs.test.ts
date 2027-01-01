/** Story 1119: what the event of a workspace's publish says its change needs, and who approved it. */
import { describe, expect, test } from 'bun:test'
import {
  approverOf,
  neededByPublish,
  typesNamedIn,
} from '../packages/server/src/published-needs.ts'
import type { ServedView } from '../packages/server/src/served-schema.ts'

const EVENT = '00000000-0000-4000-8000-0000000000e1'
const CARD = '00000000-0000-4000-8000-0000000000c1'
const PLAIN = '00000000-0000-4000-8000-0000000000a1'

const view: ServedView = {
  pending: new Map([
    [
      EVENT,
      {
        key: EVENT,
        made: false,
        kind: 'documentType',
        alias: 'event',
        changes: [{ key: 'c-event', name: 'Events' }],
      },
    ],
    [
      CARD,
      {
        key: CARD,
        made: false,
        kind: 'elementType',
        alias: 'card',
        changes: [{ key: 'c-card', name: 'Cards' }],
      },
    ],
  ]),
  hiddenTypes: new Set(),
  hiddenTemplates: new Set(),
}
const item = (contentTypeKey: string) => ({ contentTypeKey, values: [] })
const typeFile = (path: string, after: string | null) => ({
  path,
  kind: 'schema',
  class: 'schema',
  before: null,
  after,
})
const usesCard = `import { card } from '../blocks/card.type.ts'\nexport const page = pageType({})\n`
const event = { key: 'c-event', name: 'Events', items: [{ kind: 'documentType', alias: 'event' }] }
const card = { key: 'c-card', name: 'Cards', items: [{ kind: 'elementType', alias: 'card' }] }

describe('the changes a publish needs', () => {
  test.each([
    ['nothing that waits', { items: [item(PLAIN)], files: [] }, []],
    ['a page of a type that waits', { items: [item(EVENT)], files: [] }, [event]],
    ['two pages of it, said once', { items: [item(EVENT), item(EVENT)], files: [] }, [event]],
    [
      'a type built from one that waits',
      { items: [], files: [typeFile('components/content-types/pages/page.type.ts', usesCard)] },
      [card],
    ],
    [
      'a type deleted, and a file that is no type',
      {
        items: [],
        files: [
          typeFile('components/content-types/page.type.ts', null),
          typeFile('components/page.tsx', usesCard),
        ],
      },
      [],
    ],
  ])('%s', (_what, published, needs) => {
    expect(neededByPublish(view, { change: 'own', ...published })).toEqual(needs as never)
  })

  test('its own change is not one of them', () => {
    const published = { change: 'c-event', items: [item(EVENT), item(CARD)], files: [] }
    expect(neededByPublish(view, published)).toEqual([card] as never)
  })

  test('the types a definition names', () => {
    expect(typesNamedIn(`${usesCard}import { card as c } from "../blocks/card.type.ts"`)).toEqual([
      'card',
    ])
  })

  test('its approver is the last to approve it', () => {
    const by = (name: string) => ({ key: name, name })
    expect(approverOf([])).toBeUndefined()
    expect(approverOf([{ workflow: 'A', approvedBy: [] }])).toBeUndefined()
    expect(
      approverOf([
        { workflow: 'A', approvedBy: [by('Ana'), by('Ben')] },
        { workflow: 'B', approvedBy: [by('Cy')] },
      ]),
    ).toEqual(by('Cy'))
  })
})
