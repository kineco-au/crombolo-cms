/**
 * Story 602: the Settings cards whose feature needs a secret that is not set, each with the
 * reason its connector gives.
 */
import { describe, expect, test } from 'bun:test'
import { plausible } from '@crombolo/plausible'
import { shopify } from '@crombolo/shopify'
import { typesenseSiteSearch } from '@crombolo/typesense'
import { settingsAttention } from '../packages/server/src/settings-attention.ts'

const SECRET = 'a-secret-key-long-enough-to-seal-with-0123456789'

describe('settings attention', () => {
  test('nothing missing, no card is marked', () => {
    expect(
      settingsAttention({
        email: { available: true },
        commerce: shopify({
          store: 'a',
          storefrontToken: 'b',
          adminToken: 'c',
          webhookSecret: 'd',
        }),
        siteSearch: typesenseSiteSearch({ url: 'http://t', key: 'k' }),
        analytics: [plausible({ key: 'k' })],
        secretKey: SECRET,
      }),
    ).toEqual([])
    expect(settingsAttention({})).toEqual([])
  })

  test('each card says what its feature lacks, in its own words', () => {
    expect(
      settingsAttention({
        email: { available: false },
        commerce: shopify({ store: 'a', storefrontToken: 'b', adminToken: '', webhookSecret: 'd' }),
        siteSearch: typesenseSiteSearch({ url: 'http://t' }),
        analytics: [plausible()],
        secretKey: undefined,
      }),
    ).toEqual([
      { card: 'Crombolo.Dashboard.Email', area: 'E-mail', reason: 'E-mail is not set up' },
      { card: 'Crombolo.Dashboard.Search', area: 'Search', reason: 'Search needs an API key' },
      {
        card: 'Crombolo.Dashboard.Commerce',
        area: 'Commerce',
        reason: 'Commerce needs an access token',
      },
      {
        card: 'Crombolo.Dashboard.Analytics',
        area: 'Analytics',
        reason: 'Figures need an API key',
      },
      {
        card: 'Crombolo.Dashboard.TrustedSigners',
        area: 'Trusted signers',
        reason: 'Signing needs a secret key',
      },
    ])
  })

  test('a connector of a site’s own gives its own reason, and one that throws is left out', () => {
    expect(
      settingsAttention({
        commerce: { missing: () => 'Commerce needs a shop password' },
        siteSearch: {
          missing: () => {
            throw new Error('broken')
          },
        },
      }),
    ).toEqual([
      {
        card: 'Crombolo.Dashboard.Commerce',
        area: 'Commerce',
        reason: 'Commerce needs a shop password',
      },
    ])
  })
})
