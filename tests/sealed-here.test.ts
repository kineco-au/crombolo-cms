/** Story 1267: what can't be opened with this site's secret key, of every kind kept sealed. */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  CustomerSignInRepository,
  type Db,
  ExtensionSettingRepository,
  readKeyValue,
  TwoFactorRepository,
  UserRepository,
  WebhookRepository,
  writeKeyValue,
} from '@crombolo/data'
import {
  CommandRefusal,
  loadConfig,
  notOpenedWith,
  oidc,
  openedKey,
  resealed,
  resealSiteKey,
  SEALED_UNREAD,
  SEALED_WITH_ANOTHER,
  type Sealed,
  SITE_KEY,
  siteSigningKey,
  unopenedHere,
  unopenedOf,
  unopenedSays,
  unreadRefusal,
} from '@crombolo/server'
import { knownSites, trustCommand } from '../packages/cli/src/support/site-key.ts'
import { openSecret, sealSecret } from '../packages/server/src/secrets.ts'
import { migratedDb } from './support/db.ts'

const OWN = 'the-secret-key-of-this-site-and-no-other'
const OTHER = 'the-secret-key-of-another-site-altogether'
const CANT = "can't be opened with this site's secret key."

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
})
const database = async () => {
  const db = await migratedDb()
  dbs.push(db)
  return db
}

describe('what a secret opens', () => {
  const kept = (ref: string, ...with_: string[]): Sealed => ({
    kind: 'webhook',
    ref,
    sealed: with_.map((secret) => sealSecret('x', secret)),
  })

  test('a thing is listed where any of its values stays shut', () => {
    const all = [kept('own', OWN), kept('other', OTHER), kept('both', OWN, OTHER), kept('none')]
    expect(notOpenedWith(all, OWN).map(({ ref }) => ref)).toEqual(['other', 'both'])
    expect(notOpenedWith([{ kind: 'webhook', ref: 'torn', sealed: ['v1:'] }], OWN)).toHaveLength(1)
  })

  test('each is named, the signing key first, with what to do; many people are counted', () => {
    const people = ['Ann', 'Bo', 'Cy', 'Di', 'Ed']
    const names = {
      person: (ref: string) =>
        ref === 'gone' ? undefined : { name: ref, reset: `crombolo users reset-2fa ${ref}` },
      setting: (ref: string) => `CRM's setting ${ref}`,
    }
    const thing = (kind: Sealed['kind'], ref = ''): Sealed => ({ kind, ref, sealed: [] })
    const said = (...things: Sealed[]) => unopenedOf(things, names).map(unopenedSays)
    expect(
      said(
        thing('shop-sign-in', 'Ann'),
        thing('shop-sign-in', 'Ann'),
        thing('two-factor', 'Bo'),
        thing('two-factor', 'gone'),
        thing('sign-in-provider', 'Acme ID'),
        thing('email-key'),
        thing('extension-setting', 'Token'),
        thing('webhook', 'Hook'),
        thing('signing-key'),
      ),
    ).toEqual([
      `The signing key ${CANT} If you know that secret: crombolo site key --reseal. If not: crombolo site key --new.`,
      `The webhook "Hook" ${CANT} Type it again.`,
      `CRM's setting Token ${CANT} Type it again.`,
      `The e-mail key ${CANT} Type it again.`,
      `The client secret of the sign-in provider "Acme ID" ${CANT} Type it again.`,
      `The two-factor sign-in of Bo ${CANT} To let them set it up again, run \`crombolo users reset-2fa Bo\`.`,
      `The shop sign-in of Ann ${CANT} They need to sign in again.`,
    ])
    expect(said(...people.map((name) => thing('two-factor', name)))).toEqual([
      `The two-factor sign-ins of Ann, Bo, Cy and 2 more ${CANT} To let them set it up again, run \`crombolo users reset-2fa\` or \`crombolo members reset-2fa\` for each.`,
    ])
  })
})

describe('the signing key', () => {
  const stored = (secret: string) =>
    JSON.stringify({ publicKey: 'line', sealed: sealSecret('private', secret) })

  test('is sealed again only by the secret that opens it', () => {
    expect(resealed(undefined, OWN, OTHER)).toEqual({ is: 'none' })
    expect(resealed(stored(OWN), OWN, OTHER)).toEqual({ is: 'open' })
    expect(resealed(stored(OTHER), OWN, 'neither-of-the-two-secrets-of-these-sites')).toEqual({
      is: 'wrong',
    })
    const done = resealed(stored(OTHER), OWN, OTHER)
    const value = done.is === 'resealed' ? JSON.parse(done.value) : undefined
    expect(value.publicKey).toBe('line')
    expect(openSecret(value.sealed, OWN)).toBe('private')
  })

  test('sealed with another it is refused in words; sealed again it is the key it was', async () => {
    const db = await database()
    const made = await siteSigningKey(db, { secretKey: OTHER, siteName: 'Here' })
    const here = { secretKey: OWN, siteName: 'Here' }
    expect(siteSigningKey(db, here)).rejects.toBeInstanceOf(CommandRefusal)
    const before = await readKeyValue(db, SITE_KEY)
    expect(await resealSiteKey(db, OWN, 'neither-of-the-two-secrets-of-these-sites')).toBe('wrong')
    expect(await readKeyValue(db, SITE_KEY)).toBe(before)
    expect(await resealSiteKey(db, OWN, OTHER)).toBe('resealed')
    expect(await siteSigningKey(db, here)).toEqual(made)
    expect(await resealSiteKey(db, OWN, OTHER)).toBe('open')
  })

  test('the other sites known: each once, and not this one', () => {
    const profiles = [
      { name: 'live', url: 'https://live.example/' },
      { name: 'here', path: '/sites/here' },
      { name: 'copy', path: '/sites/copy' },
    ]
    const linked = [
      { name: 'Live', address: 'https://LIVE.example' },
      { name: 'Partner', address: 'https://partner.example' },
      { name: 'Partner', address: 'https://partner.example' },
      { name: 'Unreached', address: null },
    ]
    expect(knownSites(profiles, linked, '/sites/here')).toEqual([
      { name: 'live', where: 'https://live.example/' },
      { name: 'copy', where: '/sites/copy' },
      { name: 'Partner', where: 'https://partner.example' },
      { name: 'Unreached', where: '' },
    ])
    expect(trustCommand('A "$1" site', 'crombolo-ed25519 AAAA x')).toBe(
      'crombolo keys trust "A \\"\\$1\\" site" "crombolo-ed25519 AAAA x" --site',
    )
  })
})

test('an e-mail key is opened, or says why not', () => {
  const settings = (secret: string, provider: 'custom' | 'resend' = 'custom') => ({
    provider,
    from: 'a@example.org',
    url: 'https://mail.example',
    keyFor: 'custom|https://mail.example|',
    keySealed: sealSecret('k', secret),
  })
  expect(openedKey(settings(OWN), OWN)).toEqual({ key: 'k' })
  expect(openedKey(settings(OTHER, 'resend'), OWN)).toEqual({ key: '' })
  expect(openedKey({ ...settings(OWN), keySealed: undefined }, OWN)).toEqual({ key: '' })
  expect(openedKey(settings(OTHER), OWN)).toEqual({
    unusable: "key can't be opened with this site's secret key. Enter the key again in Settings.",
  })
  expect(openedKey(settings(OWN), undefined)).toEqual({
    unusable: "key can't be opened without CROMBOLO_SECRET_KEY, which is not set on this server.",
  })
})

test.each([
  [undefined, {}, undefined],
  ['no-key', { 'X-Key': 'new' }, SEALED_UNREAD],
  ['another-key', {}, SEALED_WITH_ANOTHER],
  ['another-key', { 'X-Env': 'env:TOKEN' }, SEALED_WITH_ANOTHER],
  ['another-key', { 'X-Key': 'new', 'X-Old': '********' }, SEALED_WITH_ANOTHER],
  ['another-key', { 'X-Key': 'new', 'X-Env': 'env:TOKEN' }, undefined],
] as const)('a webhook unread for %p, saved with %p', (unread, headers, refusal) => {
  expect(unreadRefusal(unread, headers)).toBe(refusal)
})

test('every kind kept sealed is listed by name, and none that opens', async () => {
  const db = await database()
  const site = loadConfig({
    siteName: 'Here',
    siteDir: process.cwd(),
    backofficeIdentityProviders: [
      oidc({
        id: 'acme',
        name: 'Acme ID',
        issuer: 'https://id.example',
        clientId: 'x',
        clientSecret: 'y',
      }),
    ],
  })
  const config = { ...site, email: undefined, secretKey: OWN }
  const person = { key: '0b6c4e6e-0000-4000-8000-000000001268', name: 'Ada Lovelace' }
  await new UserRepository(db).create({
    ...person,
    userName: 'ada',
    email: 'ada@example.com',
    kind: 'Default',
    groupKeys: [],
    languageIsoCode: null,
  })
  const seal = async (secret: string) => {
    const sealed = sealSecret('x', secret)
    await db.query(`DELETE FROM key_value WHERE key = '${SITE_KEY}'`)
    await siteSigningKey(db, { secretKey: secret, siteName: 'Here' })
    await new WebhookRepository(db).save({
      key: '0b6c4e6e-0000-4000-8000-000000001267',
      name: 'Hook',
      description: null,
      url: 'https://hook.example',
      enabled: true,
      events: [],
      contentTypeKeys: [],
      workflows: [],
      payload: null,
      headerReferences: {},
      sealedHeaders: sealed,
    })
    await new ExtensionSettingRepository(db).set('crm', 'token', { sealed }, null)
    await new ExtensionSettingRepository(db).set('crm', 'place', 'Perth', null)
    await writeKeyValue(
      db,
      'crombolo:email',
      JSON.stringify({
        provider: 'resend',
        from: 'a@b.example',
        keyFor: 'resend||',
        keySealed: sealed,
      }),
    )
    await writeKeyValue(
      db,
      'crombolo:identity-provider:user:acme',
      JSON.stringify({ clientSecretSealed: sealed }),
    )
    await new TwoFactorRepository(db).enable(person.key, 'app', sealed, 1, [])
    await new CustomerSignInRepository(db).create({
      memberKey: person.key,
      accessSealed: sealed,
      refreshSealed: undefined,
      idSealed: undefined,
      expiresAt: undefined,
    })
  }
  await seal(OTHER)
  const listed = await unopenedHere(db, config)
  expect(listed.map(({ kind, name }) => [kind, name])).toEqual([
    ['signing-key', 'The signing key'],
    ['webhook', 'The webhook "Hook"'],
    ['extension-setting', "crm's setting token"],
    ['email-key', 'The e-mail key'],
    ['sign-in-provider', 'The client secret of the sign-in provider "Acme ID"'],
    ['two-factor', `The two-factor sign-in of ${person.name}`],
    ['shop-sign-in', `The shop sign-in of ${person.name}`],
  ])
  expect(await unopenedHere(db, { ...config, secretKey: undefined })).toEqual([])

  await db.query('DELETE FROM commerce_customer_sign_in')
  await seal(OWN)
  expect(await unopenedHere(db, config)).toEqual([])
})
