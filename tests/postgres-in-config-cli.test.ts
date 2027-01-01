/** Story 1289: a site that says Postgres in its config file, and not in the environment. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { TwoSites } from './support/two-sites.ts'

setDefaultTimeout(120_000)

test('a database opened for a site is opened by the dialect its config says', () => {
  const found: string[] = []
  for (const dir of ['packages/cli/src', 'packages/server/src'])
    for (const file of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (!file.endsWith('.ts')) continue
      const text = readFileSync(join(ROOT, dir, file), 'utf8')
      for (const [call] of text.matchAll(/\bconnect\(\{[^}]*\bfile:[^}]*\}/g))
        if (!/\bdialect\b/.test(call)) found.push(`${dir}/${file}: ${call}`)
    }
  expect(found).toEqual([])
})

describe.skipIf(dialectUnderTest !== 'postgres')('the dialect said in the config alone', () => {
  let sites: TwoSites
  const paused = async () =>
    (await sites.rows('a', "SELECT value FROM key_value WHERE key LIKE '%WritesPaused'"))[0]?.value
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: {}, b: {} })
    await sites.fill('a')
    writeFileSync(
      sites.at('a', 'crombolo.config.ts'),
      "export default { siteName: 'a.example', dialect: 'postgres' }\n",
    )
    writeFileSync(sites.at('a', '.env'), `CROMBOLO_POSTGRES_URL=${sites.database('a')}\n`)
  })
  afterAll(() => {
    try {
      const made = readdirSync(sites.at('a')).filter((name) => name.includes('.sqlite'))
      expect(made, 'a SQLite file was made').toEqual([])
    } finally {
      sites?.close()
    }
  })

  test('status', async () => {
    const { all } = await sites.run('a', ['status'])
    expect(all).not.toContain('not installed')
    expect(all).toContain('no migration pending')
  })

  test('audit list', async () => {
    expect(await sites.ok('a', 'audit', 'list')).toContain('Page a')
  })

  test('upgrade, by its check and its plan', async () => {
    expect(await sites.ok('a', 'upgrade', 'check')).not.toContain('will run at upgrade')
    expect(await sites.ok('a', 'upgrade', '--plan')).not.toContain('CREATE TABLE')
  })

  test('editing paused and resumed', async () => {
    await sites.ok('a', 'maintenance', 'pause', '--reason', 'A move')
    expect(String(await paused())).toContain('A move')
    await sites.ok('a', 'maintenance', 'resume')
    expect(await paused()).toBe('')
  })
})
