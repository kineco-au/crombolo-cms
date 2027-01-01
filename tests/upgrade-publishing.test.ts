/** Story 1119: `crombolo upgrade check` names the site's code whose publishing calls are refused now. */
import { expect, test } from 'bun:test'
import {
  refusedCallsIn,
  refusedPublishing,
  refusedPublishingLine,
} from '../packages/cli/src/support/upgrade-publishing.ts'

const FROM = "from '@crombolo/crombolo/publishing'"

test.each([
  ['by name', `import { publish } ${FROM}`, ['publish']],
  [
    'among others, over lines',
    `import {\n  saveDraft,\n  schedule,\n  publish,\n} ${FROM}`,
    ['publish', 'schedule'],
  ],
  ['under another name', `import { publish as go } ${FROM}`, ['publish']],
  ['through the whole module', `import * as p ${FROM}\np.schedule(page)`, ['schedule']],
  ['the whole module, not called', `import * as p ${FROM}\np.saveDraft(page)`, []],
  ['what is still taken', `import { publishWorkspace, saveDraft, unpublish } ${FROM}`, []],
  ['another module’s', "import { publish } from './own.ts'", []],
] as const)('the refused calls of a file: %s', (_, text, calls) => {
  expect(refusedCallsIn(text)).toEqual([...calls])
})

test('each file is named with its calls and what to do', () => {
  const found = refusedPublishing(
    new Map([
      ['backoffice/hours.ts', `import { publish, schedule } ${FROM}`],
      ['backoffice/other.ts', `import { saveDraft } ${FROM}`],
    ]),
  )
  expect(found).toEqual([{ file: 'backoffice/hours.ts', calls: ['publish', 'schedule'] }])
  const line = refusedPublishingLine(found[0] as (typeof found)[number])
  expect(line).toContain('backoffice/hours.ts calls publish and schedule')
  expect(line).toContain('publishWorkspace')
})
