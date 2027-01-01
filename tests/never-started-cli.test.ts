/** Story 1278: a command on a site that was never started says so, and makes no database. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { cromboloPlan, MIGRATION_STATE_KEY } from '@crombolo/data'
import { commands, least, nameOf } from './support/changing-commands.ts'
import { dialectUnderTest } from './support/db.ts'
import { cli, localSite } from './support/local-site.ts'
import { TwoSites } from './support/two-sites.ts'

const SAYS = 'This site has no database yet.'
const HOW = 'Run `crombolo start` once to create it.'

describe('a site that was never started', () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: {}, b: {} })
  })
  afterAll(() => sites.close())

  for (const args of [
    ['workspace', 'list'],
    ['workspace', 'open', 'Spring'],
    ['changes'],
    ['changes', 'check'],
    ['release', 'list'],
    ['webhooks', 'list'],
    ['search', 'Home'],
    ['synonyms', 'list'],
    ['site-searches', 'list'],
    ['translation', 'list'],
    ['analytics', 'show'],
  ])
    test(args.slice(0, 2).join(' '), async () => {
      const ran = await sites.run('a', args)
      expect(ran.all).toContain(SAYS)
      expect(ran.all).toContain(HOW)
      expect(ran.code, ran.all).toBe(5)
      if (dialectUnderTest === 'sqlite') expect(existsSync(sites.database('a'))).toBe(false)
      expect((await sites.run('a', ['status'])).all).not.toContain('a deploy is pending')
    }, 30_000)

  test('a command is tried on an empty site in memory', async () => {
    mkdirSync(sites.at('a', 'components', 'actions'), { recursive: true })
    writeFileSync(
      sites.at('a', 'components', 'actions', 'notes.ts'),
      `import { ok } from '@crombolo/crombolo/routes'
import { interceptable } from '@crombolo/crombolo/server'

export const join = interceptable(async (form: FormData, { site }: any) => {
  const made = await site().members.register({ email: String(form.get('email')), name: 'Ada' })
  return made.isOk() ? ok('joined') : made
})
`,
    )
    const ran = await sites.run('a', [
      'components',
      'intercept',
      'notes.join',
      'email=ada@example.test',
    ])
    expect(ran.all).not.toContain('migration')
    expect(ran.code, ran.all).toBe(0)
  }, 30_000)

  test('once started, they answer', async () => {
    await sites.ok('a', 'types', 'sync')
    await sites.ok('a', 'workspace', 'list')
    await sites.ok('a', 'changes')
  }, 30_000)

  test('one that waits for an upgrade is still said to', async () => {
    const before = cromboloPlan.migrations.at(-2)?.to
    await sites.rows(
      'a',
      `UPDATE key_value SET value = '${before}' WHERE key = '${MIGRATION_STATE_KEY}' RETURNING key`,
    )
    const ran = await sites.run('a', ['workspace', 'list'])
    expect(ran.all).toContain('1 migration(s) pending')
    expect(ran.all).not.toContain(SAYS)
    expect(ran.code).not.toBe(0)
  }, 30_000)
})

/** Those that go on running, or ask the person at the terminal. */
const STAYS = /^(start|mcp|dev|login|logout|test|host|create|update|autocomplete)\b/

describe('no command speaks of migrations on such a site', () => {
  for (const one of commands.filter((one) => !STAYS.test(nameOf(one))))
    test(nameOf(one), () => {
      const here = localSite('never-started')
      try {
        const args = [
          ...least(one),
          ...('workspace' in (one.flags ?? {}) ? ['--workspace', 'Spring'] : []),
        ]
        const { out, err } = cli(here, args)
        expect(out + err).not.toMatch(/does not migrate|migration\(s\) pending/)
      } finally {
        rmSync(here.dir, { recursive: true, force: true })
      }
    }, 30_000)
})
