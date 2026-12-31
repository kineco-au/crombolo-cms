/** Story 1227: a component or an asset made in a workspace from the command line is asked of a person. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { fileAudit } from '../packages/cli/src/support/file-audit.ts'
import { ADMIN, signInAsGroup } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'

const SIGN_IN = { CROMBOLO_CLI_ACCESS: 'sign-in' }
const MAKES = [
  ['components', 'new', 'shared/card'],
  ['assets', 'new', 'stylesheet', 'more.css'],
]
const WAYS: Array<[string, string[], Record<string, string>]> = [
  ['--workspace', ['--workspace', 'Shop'], SIGN_IN],
  ['CROMBOLO_WORKSPACE', [], { ...SIGN_IN, CROMBOLO_WORKSPACE: 'Shop' }],
]

let site: LocalSite
beforeAll(async () => {
  site = localSite('files-in-a-workspace')
  const h = await serveSite(site)
  try {
    await signInAsGroup(h, 'writer', 'writer@example.com')
  } finally {
    await h.db.close()
  }
  await keepSignIn(site, await sessionFor(site, ADMIN.username))
  const opened = cli(site, ['workspace', 'open', 'Shop'], SIGN_IN)
  expect(opened.code, opened.err).toBe(0)
}, 60_000)
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

const signOut = () => rmSync(site.credentials, { force: true })
const changed = () => {
  const run = cli(site, ['workspace', 'diff', 'Shop', '-o', 'json'], SIGN_IN)
  expect(run.code, run.err).toBe(0)
  return run.out
}
const entries = () =>
  withSiteDb(site, (db) =>
    db.q.selectFrom('audit_entry').selectAll().orderBy('id', 'desc').limit(2).execute(),
  )

test.each([
  ['components/shared/card.tsx', null, 'a', 'Create', 'PartialView', '/shared/card.tsx'],
  ['stylesheets/site.css', 'a', 'b', 'Save', 'Stylesheet', '/site.css'],
  ['scripts/a/b.js', 'a', null, 'Delete', 'Script', '/a/b.js'],
] as const)('%s in the audit log', (key, was, next, action, entityType, entityKey) => {
  expect(fileAudit(key, was, next, 'Shop')).toMatchObject({ action, entityType, entityKey })
})

describe('a file made in a workspace from the command line (story 1227)', () => {
  for (const [way, args, env] of WAYS)
    for (const make of MAKES) {
      const name = `${make.slice(0, 2).join(' ')}, by ${way}`

      test(`${name}, is refused where nobody is signed in`, async () => {
        signOut()
        const run = cli(site, [...make, ...args], env)
        expect(run.code, run.out + run.err).toBe(ERROR_KINDS.auth.exitCode)
        expect(run.err).toContain('needs you signed in')
        expect(run.err).toContain('crombolo login')
      })

      test(`${name}, is refused to a person without the Code section`, async () => {
        await keepSignIn(site, await sessionFor(site, 'writer@example.com'))
        const run = cli(site, [...make, ...args], env)
        expect(run.code, run.out + run.err).toBe(ERROR_KINDS.refused.exitCode)
        expect(run.err).toContain('needs the Code section')
      })
    }

  test('neither put anything in it; signed in, each does, as that person', async () => {
    await keepSignIn(site, await sessionFor(site, ADMIN.username))
    expect(changed()).not.toMatch(/card|more\.css/)
    for (const make of MAKES) {
      const run = cli(site, [...make, '--workspace', 'Shop'], SIGN_IN)
      expect(run.code, run.out + run.err).toBe(0)
    }
    const administrator = { user_name: 'Administrator', source: 'cli', category: 'schema' }
    const made = { ...administrator, action: 'Create', detail: 'In the workspace "Shop"' }
    const [asset, component] = await entries()
    expect(asset).toMatchObject({ ...made, entity_type: 'Stylesheet', entity_key: '/more.css' })
    expect(component).toMatchObject({ ...made, entity_key: '/shared/card.tsx' })
    expect(asset?.user_key).toBe(component?.user_key as string)
    expect(changed()).toContain('shared/card')
    expect(changed()).toContain('more.css')
    expect(existsSync(join(site.config.componentsDir, 'shared', 'card.tsx'))).toBe(false)
  }, 60_000)
})
