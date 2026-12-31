/** Story 601: which releases a candidate is tried beside, and what its notes say of it. */
import { describe, expect, test } from 'bun:test'
import {
  besideLine,
  besideVersions,
  lastReleases,
  notedBeside,
  type Published,
  withBesideLine,
} from '../scripts/beside-versions.ts'
import { words } from '../scripts/lived-in-site.ts'
import { serversNamed } from '../scripts/release-beside.ts'

const all = (versions: string[], over: Record<string, string | undefined> = {}): Published =>
  new Map(versions.map((v) => [v, v in over ? over[v] : 'compatible']))
const beside = (
  candidate: string,
  published: Published,
  declares: string | undefined = 'compatible',
) => besideVersions(candidate, declares, published)

describe('the releases a candidate is tried beside', () => {
  test('are the newest, and the newest patch of the minor before its own', () => {
    expect(beside('0.101.1', all(['0.101.0', '0.100.0', '0.100.1', '0.99.3']))).toEqual({
      newest: { version: '0.101.0' },
      'previous-minor': { version: '0.100.1' },
    })
  })

  test('are one where they are the same, and none for a first release', () => {
    expect(beside('0.101.0', all(['0.99.3', '0.100.1']))).toEqual({
      newest: { version: '0.100.1' },
    })
    expect(beside('0.1.0', all([]))).toEqual({})
  })

  test('are ordered as numbers, with prereleases and anything not older left out', () => {
    const published = all(['0.9.0', '0.10.0', '0.11.0-rc.1', '0.11.0', '0.12.0'])
    expect(beside('0.11.0', published)).toEqual({ newest: { version: '0.10.0' } })
    expect(beside('1.0.0', all(['0.9.0', '0.12.4'])).newest?.version).toBe('0.12.4')
  })

  test('are skipped, and say why, across a release that breaks or declares nothing', () => {
    const versions = ['0.99.3', '1.0.0']
    expect(beside('1.0.1', all(versions, { '1.0.0': 'breaking' }))).toEqual({
      newest: { version: '1.0.0' },
      'previous-minor': { version: '0.99.3', skipped: '1.0.0 declares breaking migrations' },
    })
    expect(beside('1.0.0', all(['0.99.3']), 'breaking').newest?.skipped).toBe(
      '1.0.0 declares breaking migrations',
    )
    expect(besideVersions('1.0.0', undefined, all(['0.99.3'])).newest?.skipped).toBe(
      '1.0.0 declares nothing',
    )
  })

  test('a candidate that is no release version is refused', () => {
    expect(() => beside('1.0.0-rc.1', all([]))).toThrow('not a release version')
  })
})

describe('what a release says of it', () => {
  test('names the versions, the ones not tried, and a server that cannot restart', () => {
    expect(besideLine(beside('0.102.1', all(['0.102.0', '0.101.3'])))).toBe(
      'Tried beside 0.102.0 and 0.101.3.',
    )
    expect(besideLine(beside('0.101.0', all(['0.100.1'])))).toBe(
      'Tried beside 0.100.1. The server of 0.100.1 cannot restart on the upgraded database.',
    )
    expect(besideLine(beside('1.0.0', all(['0.102.0']), 'breaking'))).toBe(
      'Not tried beside 0.102.0: 1.0.0 declares breaking migrations.',
    )
    expect(besideLine({})).toContain('no earlier release')
  })

  test('is written under its own heading, once, and read back', () => {
    const notes =
      '# Notes\n\n## Unreleased\n\n## v1.0.1 — today\n\n### Fixed\n\n## v1.0.0 — then\n\nTried beside 0.9.0.\n'
    const noted = withBesideLine(notes, '1.0.1', 'Tried beside 1.0.0.') as string
    expect(noted).toContain('## v1.0.1 — today\n\nTried beside 1.0.0.\n\n### Fixed')
    expect(notedBeside(noted, '1.0.1')).toBe('Tried beside 1.0.0.')
    expect(notedBeside(noted, '1.0.0')).toBe('Tried beside 0.9.0.')
    const again = withBesideLine(noted, '1.0.1', 'Not tried beside 1.0.0: why.') as string
    expect(notedBeside(again, '1.0.1')).toBe('Not tried beside 1.0.0: why.')
    expect(again.split('\n')).toHaveLength(noted.split('\n').length)
  })

  test('has nowhere to go before the notes have the version', () => {
    expect(withBesideLine('## Unreleased\n', '1.0.1', 'x')).toBeUndefined()
    expect(notedBeside('## v1.0.10 — x\n\nTried beside 1.0.9.\n', '1.0.1')).toBeUndefined()
  })
})

test('a lived-in site is upgraded from the two newest releases below the candidate', () => {
  const published = all(['0.99.3', '0.100.0', '0.101.0-rc.1', '0.101.0', '0.100.1'])
  expect(lastReleases('0.101.0', published)).toEqual(['0.100.1', '0.100.0'])
  expect(lastReleases('0.99.3', published)).toEqual([])
})

test('its commands are read as they are typed', () => {
  expect(words('content update "/Events/Spring fair" --set "title=Ten to four"')).toEqual([
    'content',
    'update',
    '/Events/Spring fair',
    '--set',
    'title=Ten to four',
  ])
})

test('the servers `crombolo status` names are told by role and release, and one not said to be older is told (1111)', () => {
  const server = (role: string, release: string, older: boolean) => ({
    nodeId: 'a',
    role,
    release,
    older,
  })
  expect(
    serversNamed(
      JSON.stringify({
        servers: [server('web', '0.116.0', true), server('api', '0.116.0', true)],
      }),
    ),
  ).toEqual(['api 0.116.0', 'web 0.116.0'])
  expect(serversNamed(JSON.stringify({ servers: [server('all', '0.118.0', false)] }))).toEqual([
    'all 0.118.0, not as older',
  ])
})
