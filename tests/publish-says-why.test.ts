/** Story 1343: a refused publish says each conflict, with Main or with a workspace scheduled before it. */
import { expect, test } from 'bun:test'
import {
  publishWorkspaces,
  type ScheduledConflictShown,
} from '../packages/cli/src/support/workspace-commands.ts'

const SAYS = '"Home": title was changed in both the workspace and Main.'
const WITH_MAIN = { key: 'k1', name: 'Home', field: 'title', mine: 'Mine', theirs: 'Theirs' }
const WITH_SCHEDULED: ScheduledConflictShown = {
  id: 'c1',
  name: 'Home',
  what: 'title',
  with: { at: '2027-03-01T09:00:00Z', by: 'Priya', workspace: { key: 'w2', name: 'Spring' } },
  mine: 'Mine',
  theirs: 'Theirs',
}

async function publishing(answer: object, settle?: string[], release?: string) {
  const said: string[] = []
  const sent: unknown[] = []
  const site = {
    call: async (_method: string, _path: string, asked: unknown) => {
      sent.push(asked)
      return Response.json(answer, { status: 409 })
    },
    json: async () => ({ pages: [] }),
  }
  const done = await publishWorkspaces(
    { say: (line: string) => said.push(line) } as never,
    site as never,
    ['k'],
    { yes: true, settle },
    undefined,
    release,
  )
  return { said: said.join('\n'), sent, done }
}

const refused = (conflicts: object[], more: object = {}) => ({
  message: 'It cannot be published as it is.',
  blockers: [SAYS],
  conflicts,
  ...more,
})

test('a conflict with Main is named, with how to resolve it', async () => {
  const { said, done } = await publishing(refused([WITH_MAIN]))
  expect(said).toContain(SAYS)
  expect(said).toContain('crombolo workspace conflicts')
  expect(said).toContain('crombolo workspace resolve')
  expect(done).toMatchObject({
    published: false,
    outcome: 'conflicts_found',
    blockers: [SAYS],
    scheduledConflicts: [],
  })
})

test('all=mine answers the conflicts with a scheduled workspace, and none with Main', async () => {
  const main = await publishing(refused([WITH_MAIN]), ['all=mine'])
  expect(main.sent).toHaveLength(1)
  const both = await publishing(refused([WITH_MAIN, WITH_SCHEDULED]), ['all=mine'])
  expect(both.sent[1]).toMatchObject({ answers: { c1: 'mine' } })
  expect(both.sent[1]).not.toHaveProperty('answers.undefined')
  expect(both.said).toContain(SAYS)
})

test('a conflict with a scheduled workspace is said with both its values', async () => {
  const { said, done } = await publishing(refused([WITH_SCHEDULED]))
  expect(said).toContain('conflict  Home: title  c1')
  expect(said).toContain('(Spring, 2027-03-01 09:00 UTC)')
  expect(said).not.toContain('crombolo workspace resolve')
  expect(done.scheduledConflicts).toEqual([WITH_SCHEDULED])
})

test('a release refused over what its workspaces both change says what the site says', async () => {
  const { said, done } = await publishing(
    { message: '2 conflicts', conflicts: [{ id: 'r1', name: 'Home', sides: [] }] },
    undefined,
    'May',
  )
  expect(said).toContain('2 conflicts')
  expect(done.published).toBe(false)
})
