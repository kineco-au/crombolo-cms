/** Story 1257: what is said of a job, and which requests are waited for as one. No site is needed. */
import { describe, expect, test } from 'bun:test'
import { changeJobKind, endsAs, jobStands, wantsJob } from '../packages/server/src/job-decisions.ts'

const NOW = Date.UTC(2027, 0, 4, 12)
const ago = (seconds: number) => new Date(NOW - seconds * 1000)

describe('how a job stands (story 1257)', () => {
  const cases: Array<
    [string, Partial<Parameters<typeof jobStands>[0]>, boolean, ReturnType<typeof jobStands>]
  > = [
    ['it ended', { state: 'done', heartbeatAt: ago(9000) }, false, 'as-it-says'],
    [
      'it waits for approval',
      { state: 'approval-required', heartbeatAt: ago(9000) },
      false,
      'as-it-says',
    ],
    ['heard from a moment ago', { heartbeatAt: ago(59) }, false, 'running'],
    ['silent for a minute', { heartbeatAt: ago(61) }, false, 'stopped'],
    ['silent, its work committed', { heartbeatAt: ago(61), markedAt: ago(90) }, false, 'happened'],
    ['committed and heard from', { heartbeatAt: ago(5), markedAt: ago(6) }, false, 'running'],
    ['silent, and in hand here', { heartbeatAt: ago(9000) }, true, 'running'],
    ['queued, and silent', { state: 'queued', heartbeatAt: ago(61) }, false, 'stopped'],
    [
      'of an older server, in one long step',
      { heartbeatAt: ago(599), beatSeconds: null },
      false,
      'running',
    ],
    [
      'of an older server that stopped',
      { heartbeatAt: ago(601), beatSeconds: null },
      false,
      'stopped',
    ],
  ]
  for (const [name, job, runsHere, stands] of cases)
    test(name, () => {
      expect(
        jobStands(
          { state: 'running', heartbeatAt: ago(0), beatSeconds: 10, ...job },
          { runsHere, now: NOW },
        ),
      ).toBe(stands)
    })
})

const KEY = '0f8b5c1e-4a55-4b7e-9d3e-3f1c2b4a5d6e'

test('the requests waited for as a job, by what they do', () => {
  const kinds = (
    [
      ['PUT', 'changes/from-site'],
      ['PUT', 'changes'],
      ['PUT', 'changes?stage=true'],
      ['PUT', 'changes?check=true'],
      ['POST', `workspaces/${KEY}/publish`],
      ['POST', 'workspaces/publish'],
      ['POST', `workspaces/${KEY}/without-approval`],
      ['POST', `releases/${KEY}/publish`],
      ['POST', `workspaces/${KEY}/send`],
      ['POST', `approvals/workspace/${KEY}/approve`],
      ['POST', 'approvals/workspaces/Spring%20sale/approve'],
      ['POST', `changes/${KEY}/revert`],
      ['GET', `workspaces/${KEY}/publish`],
      ['GET', `changes/${KEY}/revert`],
      ['PUT', 'changes/expected'],
      ['POST', `workspaces/${KEY}/update`],
      ['POST', 'changes/check'],
      ['POST', `approvals/workspace/${KEY}/send-back`],
    ] as const
  ).map(([method, asked]) => {
    const [path = '', query] = asked.split('?')
    return changeJobKind(method, path, new URLSearchParams(query))
  })
  expect(kinds).toEqual([
    'stage',
    'publish',
    'stage',
    'stage',
    ...Array(7).fill('publish'),
    'undo',
    ...Array(6).fill(undefined),
  ])
})

test('only a request that prefers it is answered before its work is done', () => {
  const asks = (prefer?: string) =>
    wantsJob(new Request('http://site.test', { headers: prefer ? { prefer } : {} }))
  expect(asks()).toBe(false)
  expect(asks('return=minimal')).toBe(false)
  expect(asks('respond-async')).toBe(true)
  expect(asks('return=minimal, Respond-Async; wait=5')).toBe(true)
})

test('a job whose work was committed never ends as failed', () => {
  expect(endsAs(200, true)).toEqual({ state: 'done', answered: true })
  expect(endsAs(200, false)).toEqual({ state: 'done', answered: true })
  expect(endsAs(409, false)).toEqual({ state: 'refused', answered: true })
  expect(endsAs(503, false)).toEqual({ state: 'refused', answered: true })
  expect(endsAs(500, false)).toEqual({ state: 'failed', answered: true })
  expect(endsAs(500, true)).toEqual({ state: 'done', answered: false })
})
