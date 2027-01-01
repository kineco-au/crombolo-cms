/** When an approval publishes, and which request a server that stopped left to publish (story 1262). */
import { expect, test } from 'bun:test'
import { approvesWhole, leftApproved } from '../packages/server/src/left-approved.ts'

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 31, 12, minutes))
const part = (state: string, finished: number | null) => ({
  state,
  finishedAt: finished === null ? null : at(finished),
})

test('a request is left where its last approval was given a while ago, and it was approved', () => {
  const left = (
    parts: ReturnType<typeof part>[],
    { publishAt = null, inRelease = false }: { publishAt?: Date | null; inRelease?: boolean } = {},
  ) => leftApproved({ sentAt: at(1), publishAt }, parts, { inRelease, before: at(10) })
  expect({
    nothing: left([]),
    waiting: left([part('approved', 2), part('waiting', null)]),
    approved: left([part('approved', 2), part('skipped', 1)]),
    skippedAsSent: left([part('skipped', null)]),
    justNow: left([part('approved', 2), part('approved', 11)]),
    withoutApproval: left([part('not-approved', 2)]),
    withATime: left([part('not-approved', 2)], { publishAt: at(30) }),
    inARelease: left([part('not-approved', 2)], { inRelease: true }),
  }).toEqual({
    nothing: false,
    waiting: false,
    approved: true,
    skippedAsSent: true,
    justNow: false,
    withoutApproval: false,
    withATime: true,
    inARelease: true,
  })
})

test('an approval is the last where nothing but its own stage is left, and enough have approved', () => {
  const stage = (state: string, approvals = 0, needed = 1) => ({ state, approvals, needed })
  const one = { state: 'waiting', stages: [stage('approved'), stage('waiting')] }
  const two = { state: 'waiting', stages: [stage('waiting', 0, 2)] }
  const nearly = { state: 'waiting', stages: [stage('waiting', 1, 2)] }
  const early = { state: 'waiting', stages: [stage('waiting'), stage('pending')] }
  const done = { state: 'approved', stages: [stage('approved')] }
  expect({
    alone: approvesWhole([one], [one]),
    besideDone: approvesWhole([one, done, { state: 'skipped', stages: [] }], [one]),
    besideWaiting: approvesWhole([one, nearly], [one]),
    both: approvesWhole([one, nearly], [one, nearly]),
    twoNeeded: approvesWhole([two], [two]),
    stagesLeft: approvesWhole([early], [early]),
  }).toEqual({
    alone: true,
    besideDone: true,
    besideWaiting: false,
    both: true,
    twoNeeded: false,
    stagesLeft: false,
  })
})
