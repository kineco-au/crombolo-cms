/** Story 1267: a site whose signing key can't be opened is told so, and has two ways out. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, writeFileSync } from 'node:fs'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { sealSecret } from '../packages/server/src/secrets.ts'
import { type Settings, TwoSites } from './support/two-sites.ts'

setDefaultTimeout(180_000)

const secret = (site: string) => `the-secret-key-of-${site}-and-of-no-other-site`
const OTHERS = { CROMBOLO_SECRET_KEY: secret('a') }
const KEY_LINE = "This site's signing key was sealed with another secret key, so it can't be used."
const RESEAL = 'crombolo site key --reseal'
const NEW = 'crombolo site key --new'

let sites: TwoSites
const inB = (args: string[], shell: Settings = {}, typed?: string) =>
  sites.run('b', args, shell, typed)
const lineOf = (all: string) => /(crombolo-ed25519 \S+ \S+)/.exec(all)?.[1] ?? ''
const row = async (key: string) =>
  (await sites.rows('b', `SELECT value AS v FROM key_value WHERE key = '${key}'`))[0]?.v

let first: string

beforeAll(async () => {
  sites = await new TwoSites({ named: false }).make({
    a: { CROMBOLO_SECRET_KEY: secret('a') },
    b: { CROMBOLO_SECRET_KEY: secret('b') },
  })
  await sites.fill('a')
  await sites.fill('b')
  // As a command given b's folder from a's left it before story 1264.
  const made = await inB(['site', 'key'], OTHERS)
  expect(made.code, made.all).toBe(0)
  first = lineOf(made.all)
  await sites.ok('a', 'keys', 'trust', 'b', first, '--site')
  // In production, where a file is refused unless somebody the site trusts signed it.
  sites.env('a', {
    CROMBOLO_SECRET_KEY: secret('a'),
    NODE_ENV: 'production',
    CROMBOLO_CLI_ACCESS: 'open',
  })
})
afterAll(() => sites?.close())

describe('told what is wrong', () => {
  test.each([
    ['site key', ['site', 'key']],
    ['site export', ['site', 'export', '--out', 'never.tgz']],
    ['site export --subtree', ['site', 'export', '--subtree', '/Page b', '--out', 'never.tgz']],
  ])('%s says it, with both ways out', async (_, args) => {
    const { code, all } = await inB(args)
    expect(all).toContain(KEY_LINE)
    expect(all).toContain(RESEAL)
    expect(all).toContain(NEW)
    expect(all).not.toContain('authenticate data')
    expect(code).toBe(ERROR_KINDS.refused.exitCode)
    expect(existsSync(sites.at('b', 'never.tgz'))).toBe(false)
  })

  test.each([
    ['status', ['status']],
    ['health', ['health']],
    ['upgrade check', ['upgrade', 'check']],
  ])('%s names it', async (_, args) => {
    const { all } = await inB(args)
    expect(all).toContain("The signing key can't be opened with this site's secret key.")
    expect(all).toContain(RESEAL)
    expect(all).toContain(NEW)
  })
})

describe('sealed again with the secret it was sealed with', () => {
  test('a wrong secret, or none, changes nothing', async () => {
    const before = await row('Crombolo.Signing.SiteKey')
    const wrong = await inB(
      ['site', 'key', '--reseal'],
      {},
      'not-the-secret-it-was-sealed-with-01\n',
    )
    expect(wrong.all).toContain("That secret doesn't open the signing key. Nothing was changed.")
    expect(wrong.code).toBe(ERROR_KINDS.refused.exitCode)
    const none = await inB(['site', 'key', '--reseal'], {}, '')
    expect(none.code, none.all).toBe(ERROR_KINDS.usage.exitCode)
    const unset = await inB(['site', 'key', '--reseal', '--from-env', 'NOT_SET_HERE'])
    expect(unset.code, unset.all).toBe(ERROR_KINDS.usage.exitCode)
    expect(unset.all).toContain('NOT_SET_HERE')
    expect(await row('Crombolo.Signing.SiteKey')).toEqual(before)
  })

  test('the same key is kept, and a site that trusts it takes a new file', async () => {
    const done = await inB(['site', 'key', '--reseal', '--from-env', 'OLD_SECRET'], {
      OLD_SECRET: secret('a'),
    })
    expect(done.code, done.all).toBe(0)
    expect(done.all).toContain(
      "The signing key is sealed with this site's secret key again. It is the same key, so sites that trust it still do.",
    )
    expect(done.all).not.toContain(secret('a'))
    expect(lineOf(await sites.ok('b', 'site', 'key'))).toBe(first)
    expect(await sites.ok('b', 'status')).not.toContain('The signing key')
    await sites.ok('b', 'site', 'export', '--out', sites.at('again.tgz'))
    await sites.ok('a', 'site', 'import', sites.at('again.tgz'), '--replace')
  })

  test('a key that opens already is left as it is', async () => {
    const before = await row('Crombolo.Signing.SiteKey')
    const { code, all } = await inB(['site', 'key', '--reseal'], {}, `${secret('a')}\n`)
    expect(code, all).toBe(0)
    expect(all).toContain('Nothing was changed')
    expect(await row('Crombolo.Signing.SiteKey')).toEqual(before)
  })
})

describe('a new key', () => {
  test('is asked about first', async () => {
    const before = await row('Crombolo.Signing.SiteKey')
    const { code, all } = await inB(['site', 'key', '--new'])
    expect(code, all).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(all).toContain(
      "Sites that trust the old one refuse this site's files until they are given the new one.",
    )
    expect(await row('Crombolo.Signing.SiteKey')).toEqual(before)
  })

  test('is made, and what must trust it again is said', async () => {
    const { code, all } = await inB(['site', 'key', '--new', '--yes'])
    expect(code, all).toBe(0)
    const made = lineOf(all)
    expect(made).toStartWith('crombolo-ed25519 ')
    expect(made).not.toBe(first)
    expect(lineOf(await sites.ok('b', 'site', 'key'))).toBe(made)
    // Its own folder's profile isn't another site.
    expect(all).toMatch(/\n +a +/)
    expect(all).not.toMatch(/\n +b +/)
    expect(all).toContain(`crombolo keys trust "b.example" "${made}" --site`)
    expect(all).toContain("Other sites may trust this one too. This site can't tell which.")
    await sites.ok('b', 'site', 'export', '--out', sites.at('new.tgz'))
    const refused = await sites.run('a', ['site', 'import', sites.at('new.tgz'), '--replace'])
    expect(refused.code, refused.all).not.toBe(0)
    await sites.ok('a', 'keys', 'trust', 'b-new', made, '--site')
    await sites.ok('a', 'site', 'import', sites.at('new.tgz'), '--replace')
  })
})

describe('what else was sealed with the other secret', () => {
  test('a webhook typed in again is right, and one only edited is refused, saying why', async () => {
    const hook = ['webhooks', 'new', 'Hook', '--url', 'https://example.com/hook']
    const made = await inB(
      [...hook, '--event', 'Crombolo.ContentPublish', '--secret-header', 'X-Key'],
      OTHERS,
      'old\n',
    )
    expect(made.code, made.all).toBe(0)
    expect(await sites.ok('b', 'status')).toContain(
      'The webhook "Hook" can\'t be opened with this site\'s secret key. Type it again.',
    )
    const off = await inB(['webhooks', 'update', 'Hook', '--name', 'Other'])
    expect(off.code, off.all).not.toBe(0)
    expect(off.all).toContain(
      "This webhook's secret headers can't be opened with this site's secret key. Type them again.",
    )
    const typed = await inB(['webhooks', 'update', 'Hook', '--secret-header', 'X-Key'], {}, 'new\n')
    expect(typed.code, typed.all).toBe(0)
    expect(await sites.ok('b', 'status')).not.toContain("can't be opened")
  })

  test("a mail whose key can't be opened isn't sent, and the command says why", async () => {
    let got = 0
    const server = Bun.serve({ port: 0, fetch: () => Response.json({ id: String(++got) }) })
    try {
      const url = `http://127.0.0.1:${server.port}/mail`
      const stored = JSON.stringify({
        provider: 'custom',
        from: 'no-reply@b.example',
        url,
        keyFor: `custom|${url}|`,
        keySealed: sealSecret('mail-key', secret('a')),
      })
      await sites.rows(
        'b',
        `INSERT INTO key_value (key, value, update_date) VALUES ('crombolo:email', '${stored}', '2026-12-31T00:00:00.000Z') RETURNING key`,
      )
      writeFileSync(
        sites.at('b', 'crombolo.config.ts'),
        "export default { siteName: 'b.example', members: { resetPasswordPage: '/set-password' } }\n",
      )
      await sites.ok('b', 'members', 'new', 'sam@example.com', '--type', 'member')
      const { code, all } = await inB(['members', 'reset-password', 'sam@example.com'])
      expect(all).toContain(
        "The e-mail wasn't sent: its key can't be opened with this site's secret key. Enter the key again in Settings.",
      )
      expect(all).not.toContain('on its way')
      expect(code).not.toBe(0)
      expect(got).toBe(0)
      const health = await inB(['health'])
      expect(health.all).toContain("The e-mail key can't be opened with this site's secret key.")
      expect(health.code).toBe(20)
    } finally {
      server.stop(true)
    }
  })
})
