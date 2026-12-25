/** What the Marketplace and Installed say of a host's jobs (story 824), each state as it was drawn. */
import { expect, test } from 'bun:test'
import {
  clock,
  endedSince,
  giveUpWords,
  jobTag,
  jobWords,
} from '../packages/backoffice-host/plugin/bundles-jobs-words.js'

const NOW = new Date(2026, 9, 5, 10, 30)
const at = (hour: number, minute: number, day = 5) =>
  new Date(2026, 9, day, hour, minute).toISOString()
const job = (more: object = {}) => ({
  job: 'a',
  kind: 'install',
  id: 'shop',
  packageName: '@acme/shop',
  name: 'Shop',
  version: '2.0.0',
  from: null,
  state: 'working',
  restarting: false,
  message: 'Copying files to 3 servers',
  reasons: [],
  askedBy: 'Maya Lind',
  askedAt: at(10, 0),
  silentSince: null,
  endedAt: null,
  endedBy: null,
  ...more,
})
const said = (more: object) => {
  const { look, headline, lines } = jobWords(job(more), NOW)
  return [look, headline, ...lines]
}

test('while it is under way', () => {
  expect(said({})).toEqual(['working', 'Installing', 'Copying files to 3 servers'])
  expect(said({ kind: 'upgrade', version: '3.2.0', message: null })).toEqual([
    'working',
    'Upgrading to 3.2.0',
  ])
  expect(said({ kind: 'remove' })[1]).toBe('Removing')
  expect(said({ silentSince: at(10, 1) })).toEqual([
    'silent',
    `No answer since ${clock(at(10, 1), NOW)}`,
    'Copying files to 3 servers',
  ])
  expect(jobWords(job(), NOW).who).toBe(`Maya Lind, ${clock(at(10, 0), NOW)}`)
  expect(clock(at(10, 0, 4), NOW)).toContain('4')
  expect(['install', 'upgrade', 'remove'].map((kind) => jobTag(job({ kind })))).toEqual([
    'Installing',
    'Upgrading',
    'Removing',
  ])
})

test('once it did not work', () => {
  const reasons = ['Server 2 has no space left.']
  expect(said({ state: 'refused', reasons })).toEqual(['failed', 'Refused', ...reasons])
  expect(said({ state: 'failed', reasons })[1]).toBe('Not installed')
  expect(said({ state: 'failed', kind: 'upgrade', reasons })[1]).toBe('Not upgraded')
  expect(said({ state: 'failed', kind: 'upgrade', restarting: true })[1]).toBe('Not restarted')
  expect(said({ state: 'failed', kind: 'remove', reasons })[1]).toBe('Not removed')
  expect(said({ state: 'not-started', reasons })[1]).toBe('Not started')
  expect(said({ state: 'given-up', endedBy: 'Ola Berg' })).toEqual([
    'failed',
    'Not installed',
    'Given up by Ola Berg.',
  ])
})

test('what giving up asks', () => {
  expect(giveUpWords(job())).toMatchObject({
    headline: 'Give up on installing Shop?',
    content: 'If it arrives later, it stays off.',
  })
  expect(giveUpWords(job({ kind: 'remove' }))).toMatchObject({
    headline: 'Give up on removing Shop?',
    content: 'It stays off. Its data is kept.',
  })
  expect(giveUpWords(job({ kind: 'upgrade' })).content).toBe('')
})

test('what ended since the last read is said once', () => {
  const removed = job({ kind: 'remove', state: 'done', message: 'Shop was removed.' })
  expect(endedSince([job({ kind: 'remove' })], [removed]).says).toBe('Shop was removed.')
  expect(endedSince([removed], [removed])).toEqual({ ended: [], says: '' })
  expect(endedSince(undefined, undefined)).toEqual({ ended: [], says: '' })
  expect(endedSince([job()], [job({ state: 'failed' })])).toMatchObject({ says: '' })
})
