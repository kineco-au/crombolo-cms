/**
 * Story 316: the `keys` commands in a site folder. Your own keys are listed from this
 * machine; the site's trusted signers are listed, and one is untrusted by its
 * fingerprint, repository or name, never the site's own key or one its config sets.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createKeyPair } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

let here: LocalSite
let home: string
const run = (...args: string[]) =>
  cli(here, args, { XDG_CONFIG_HOME: home, CROMBOLO_LOG_TO_CONSOLE: 'false' })
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
  return done
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json').out) as T

interface Trusted {
  id: string | null
  kind: string
  name: string
  fingerprint: string | null
  source: string | null
  locked: boolean
}

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  here = localSite('keys-cli')
  home = join(here.dir, 'home')
  writeFileSync(
    join(here.dir, 'crombolo.config.ts'),
    "export default { trustedSources: [{ name: 'Configured', source: 'acme/locked' }] }\n",
  )
})
afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

describe('keys list', () => {
  test('says how to make one when there are none, then lists each with its public line', () => {
    expect(ok('keys', 'list').out).toContain('No keys here: make one with `crombolo keys create')
    expect(json<unknown[]>('keys', 'list')).toEqual([])

    ok('keys', 'create', 'laptop')
    ok('keys', 'create', 'desktop')
    const listed = json<Array<{ name: string; publicKey: string; fingerprint: string }>>(
      'keys',
      'list',
    )
    expect(listed.map((k) => k.name).sort()).toEqual(['desktop', 'laptop'])
    for (const key of listed) {
      expect(key.publicKey).toMatch(/^crombolo-ed25519 \S+ /)
      expect(key.fingerprint).toMatch(/^SHA256:/)
    }
    const said = ok('keys', 'list').out
    expect(said).toContain(`laptop  ${listed.find((k) => k.name === 'laptop')?.fingerprint}`)
    expect(said).not.toContain('No keys here')
  }, 60_000)
})

describe('keys trusted and untrust', () => {
  const key = createKeyPair('teammate').publicKey

  test("lists the site's own key and what its config sets as locked, then what was trusted here", () => {
    ok('keys', 'trust', 'Teammate', key.line)
    ok('keys', 'trust', 'Releases', '--source', 'acme/site@v*')
    const items = json<Trusted[]>('keys', 'trusted')
    expect(items[0]).toMatchObject({ kind: 'site', id: null, locked: true })
    expect(items[0]?.name).toContain('(this site)')
    expect(items.slice(1)).toEqual([
      expect.objectContaining({ kind: 'source', name: 'Configured', id: null, locked: true }),
      expect.objectContaining({
        kind: 'user',
        name: 'Teammate',
        fingerprint: key.fingerprint,
        source: null,
        locked: false,
      }),
      expect.objectContaining({
        kind: 'source',
        name: 'Releases',
        source: 'acme/site@v*',
        fingerprint: null,
        locked: false,
      }),
    ])
    const said = ok('keys', 'trusted').out
    expect(said).toContain('(site key, this site)')
    expect(said).toContain('Configured  (CI build, in the config)  acme/locked')
    expect(said).toContain(`Teammate  (user key)  ${key.fingerprint}`)
  }, 60_000)

  test('untrust takes one off by its fingerprint, its repository, or its name', () => {
    const byFingerprint = json<{ removed: string; switchedOff: string[] }>(
      'keys',
      'untrust',
      key.fingerprint,
    )
    expect(byFingerprint).toEqual({ removed: 'Teammate', switchedOff: [] })
    expect(ok('keys', 'untrust', 'acme/site@v*').out).toContain('removed  Releases')
    ok('keys', 'trust', 'Again', key.line)
    expect(ok('keys', 'untrust', 'Again').out).toContain('removed  Again')
    expect(json<Trusted[]>('keys', 'trusted').map((t) => t.name)).not.toContainEqual(
      expect.stringMatching(/Teammate|Releases|Again/),
    )
  }, 60_000)

  test("untrust refuses the site's own key, one the config sets, and one not on the list", () => {
    const own = json<Trusted[]>('keys', 'trusted')[0] as Trusted
    const ownRun = run('keys', 'untrust', own.fingerprint as string)
    expect(ownRun.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(ownRun.out + ownRun.err).toContain('This site always trusts its own key.')

    const configured = run('keys', 'untrust', 'acme/locked')
    expect(configured.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(configured.out + configured.err).toContain(
      "Configured is set in the site's configuration",
    )

    const missing = run('keys', 'untrust', 'SHA256:nothing')
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(missing.out + missing.err).toContain('Nothing on the list is SHA256:nothing.')
    expect(json<Trusted[]>('keys', 'trusted')).toHaveLength(2)
  }, 60_000)
})
