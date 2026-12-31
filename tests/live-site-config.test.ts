/**
 * Story 545: `liveSite` names the live site, from the config file or the environment, and the
 * settings it replaced (`members.source`, `forms.entriesSource` and those beside them) stop a
 * site starting, naming the setting to use.
 */
import { describe, expect, test } from 'bun:test'
import { type CromboloConfig, LIVE_SITE_TIMEOUT_MS, loadConfig, SIDE_NAMES } from '@crombolo/server'

const CLIENT = { id: 'crombolo-back-office-live', secret: 'a-live-site-secret' }

const ENV = [
  'CROMBOLO_LIVE_SITE',
  'CROMBOLO_LIVE_SITE_CLIENT_ID',
  'CROMBOLO_LIVE_SITE_CLIENT_SECRET',
  'CROMBOLO_LIVE_SITE_TIMEOUT_MS',
  'CROMBOLO_SIDE_NAMES',
  'CROMBOLO_MEMBERS_SOURCE',
  'CROMBOLO_MEMBERS_CLIENT_ID',
  'CROMBOLO_MEMBERS_CLIENT_SECRET',
  'CROMBOLO_FORM_ENTRIES_SOURCE',
  'CROMBOLO_FORMS_CLIENT_ID',
  'CROMBOLO_FORMS_CLIENT_SECRET',
] as const

function withEnv(values: Partial<Record<(typeof ENV)[number], string>>, run: () => void) {
  const before = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
  try {
    for (const name of ENV) delete process.env[name]
    Object.assign(process.env, values)
    run()
  } finally {
    for (const name of ENV)
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
  }
}

describe('liveSite', () => {
  test('is read from the file, its address trimmed, with the defaults filled in', () => {
    withEnv({}, () => {
      expect(
        loadConfig({ liveSite: { address: 'https://www.example.com/', client: CLIENT } }).liveSite,
      ).toEqual({
        address: 'https://www.example.com',
        client: CLIENT,
        timeoutMs: LIVE_SITE_TIMEOUT_MS,
        names: { here: 'This site', live: 'Live site' },
      })
      expect(LIVE_SITE_TIMEOUT_MS).toBe(5000)
      expect(SIDE_NAMES).toEqual({ here: 'This site', live: 'Live site' })
    })
  })

  test('is read from the environment, and the file wins', () => {
    withEnv(
      {
        CROMBOLO_LIVE_SITE: 'http://live.test:8080',
        CROMBOLO_LIVE_SITE_CLIENT_ID: CLIENT.id,
        CROMBOLO_LIVE_SITE_CLIENT_SECRET: CLIENT.secret,
        CROMBOLO_LIVE_SITE_TIMEOUT_MS: '1500',
        CROMBOLO_SIDE_NAMES: ' Drafts , Public ',
      },
      () => {
        expect(loadConfig({}).liveSite).toEqual({
          address: 'http://live.test:8080',
          client: CLIENT,
          timeoutMs: 1500,
          names: { here: 'Drafts', live: 'Public' },
        })
        expect(
          loadConfig({
            liveSite: {
              address: 'https://www.example.com',
              timeoutMs: 800,
              names: { live: 'www' },
            },
          }).liveSite,
        ).toEqual({
          address: 'https://www.example.com',
          client: CLIENT,
          timeoutMs: 800,
          names: { here: 'Drafts', live: 'www' },
        })
      },
    )
  })

  test('without it, there is none, and names alone turn nothing on', () => {
    withEnv({ CROMBOLO_SIDE_NAMES: 'Here,There' }, () => {
      expect(loadConfig({}).liveSite).toBeUndefined()
    })
  })

  test('a missing account, a malformed address, time limit or name refuses to start, saying which', () => {
    withEnv({}, () => {
      expect(() => loadConfig({ liveSite: { address: 'https://www.example.com' } })).toThrow(
        'liveSite.address is https://www.example.com, but no service account there is named: set liveSite.client, or CROMBOLO_LIVE_SITE_CLIENT_ID and CROMBOLO_LIVE_SITE_CLIENT_SECRET.',
      )
      for (const bad of ['www.example.com', 'ftp://example.com', 'https://example.com/live'])
        expect(() => loadConfig({ liveSite: { address: bad, client: CLIENT } })).toThrow(
          `liveSite.address is "${bad}": it is the address of the live site`,
        )
      for (const timeoutMs of [0, -1, 1.5, Number.NaN])
        expect(() =>
          loadConfig({
            liveSite: { address: 'https://www.example.com', client: CLIENT, timeoutMs },
          }),
        ).toThrow(
          `liveSite.timeoutMs is ${timeoutMs}: it is a whole number of milliseconds, at least 1.`,
        )
      expect(() =>
        loadConfig({
          liveSite: { address: 'https://www.example.com', client: CLIENT, names: { here: ' ' } },
        }),
      ).toThrow('liveSite.names.here is " ": it is a name of 1 to 40 characters')
    })
    withEnv(
      {
        CROMBOLO_LIVE_SITE: 'https://www.example.com',
        CROMBOLO_LIVE_SITE_CLIENT_ID: CLIENT.id,
        CROMBOLO_LIVE_SITE_CLIENT_SECRET: CLIENT.secret,
        CROMBOLO_LIVE_SITE_TIMEOUT_MS: 'soon',
      },
      () => {
        expect(() => loadConfig({})).toThrow(
          'CROMBOLO_LIVE_SITE_TIMEOUT_MS is "soon": it is a whole number, at least 1.',
        )
      },
    )
  })
})

describe('the settings liveSite replaced', () => {
  const live = { address: 'https://www.example.com', client: CLIENT }

  test('each in the file refuses to start, naming the setting to use', () => {
    const cases: Array<[Partial<CromboloConfig>, string]> = [
      [
        { members: { source: 'https://www.example.com' } } as never,
        'members.source is now liveSite.address (CROMBOLO_LIVE_SITE): rename it to start (story 545).',
      ],
      [
        { members: { client: CLIENT } } as never,
        'members.client is now liveSite.client (CROMBOLO_LIVE_SITE_CLIENT_ID and CROMBOLO_LIVE_SITE_CLIENT_SECRET)',
      ],
      [
        { members: { timeoutMs: 1000 } } as never,
        'members.timeoutMs is now liveSite.timeoutMs (CROMBOLO_LIVE_SITE_TIMEOUT_MS)',
      ],
      [
        { forms: { entriesSource: 'https://www.example.com' } } as never,
        'forms.entriesSource is now liveSite.address (CROMBOLO_LIVE_SITE)',
      ],
      [{ forms: { client: CLIENT } } as never, 'forms.client is now liveSite.client'],
      [{ forms: { timeoutMs: 1000 } } as never, 'forms.timeoutMs is now liveSite.timeoutMs'],
    ]
    withEnv({}, () => {
      for (const [config, said] of cases) {
        expect(() => loadConfig(config)).toThrow(said)
        // Named beside liveSite, it is refused all the same.
        expect(() => loadConfig({ ...config, liveSite: live })).toThrow(said)
      }
    })
  })

  test('each in the environment refuses to start, naming the variable to use', () => {
    const cases: Array<[(typeof ENV)[number], string]> = [
      ['CROMBOLO_MEMBERS_SOURCE', 'CROMBOLO_LIVE_SITE'],
      ['CROMBOLO_MEMBERS_CLIENT_ID', 'CROMBOLO_LIVE_SITE_CLIENT_ID'],
      ['CROMBOLO_MEMBERS_CLIENT_SECRET', 'CROMBOLO_LIVE_SITE_CLIENT_SECRET'],
      ['CROMBOLO_FORM_ENTRIES_SOURCE', 'CROMBOLO_LIVE_SITE'],
      ['CROMBOLO_FORMS_CLIENT_ID', 'CROMBOLO_LIVE_SITE_CLIENT_ID'],
      ['CROMBOLO_FORMS_CLIENT_SECRET', 'CROMBOLO_LIVE_SITE_CLIENT_SECRET'],
    ]
    for (const [old, now] of cases)
      withEnv({ [old]: 'set' }, () => {
        expect(() => loadConfig({})).toThrow(
          `${old} is now ${now}: rename it to start (story 545).`,
        )
      })
  })

  test('who may act, beside them, is still a setting', () => {
    withEnv({}, () => {
      expect(loadConfig({ members: { actorsFrom: ['a'] } }).members?.actorsFrom).toEqual(['a'])
      expect(loadConfig({ forms: { actorsFrom: ['b'] } }).forms).toEqual({ actorsFrom: ['b'] })
    })
  })
})
