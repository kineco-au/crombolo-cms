/** Story 1212: a setting that takes a number stops the start, by name, where it is given something else. */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type CromboloConfig, loadConfig, loadSiteConfig, SETTINGS } from '@crombolo/server'
import { cli, localSite } from './support/local-site.ts'

const NUMBERS = SETTINGS.filter((entry) => entry.kind === 'number')
const OWNED = /^(CROMBOLO_|PORT$|NODE_ENV$|DATABASE_URL$|OTEL_)/

let saved: Record<string, string | undefined> = {}
const clear = () => {
  for (const key of Object.keys(Bun.env)) if (OWNED.test(key)) delete Bun.env[key]
}
beforeEach(() => {
  saved = { ...Bun.env }
  clear()
})
afterEach(() => {
  clear()
  for (const [key, value] of Object.entries(saved))
    if (OWNED.test(key) && value !== undefined) Bun.env[key] = value
})

/** The config with these set and nothing else; the node's own name is its process's. */
const loaded = (env: Record<string, string>, given: Partial<CromboloConfig> = {}) => {
  clear()
  Object.assign(Bun.env, env)
  return { ...loadConfig(given, '/srv/site'), nodeId: '' }
}
const refusal = (env: Record<string, string>, given?: object): string => {
  try {
    loaded(env, given)
  } catch (error) {
    return (error as Error).message
  }
  return ''
}

describe('a setting that takes a number, in the environment', () => {
  test.each(NUMBERS.map(({ env }) => env))('%s refuses text, by name', (name) => {
    expect(refusal({ [name]: 'soon' })).toStartWith(`${name} is "soon": it is a `)
    expect(refusal({ [name]: '10 minutes' })).toStartWith(`${name} is "10 minutes": it is a `)
  })

  test('says what it takes, and names each that is wrong', () => {
    expect(
      refusal({
        PORT: '80a',
        CROMBOLO_WORKSPACE_SITES: '0',
        CROMBOLO_PURGE_AFTER_DAYS: '-1',
        CROMBOLO_AUDIT_RETENTION_DAYS: '1.5',
        CROMBOLO_LIVE_SITE_TIMEOUT_MS: '0',
        OTEL_TRACES_SAMPLER_ARG: '2',
      }).split(/(?<=\.) /),
    ).toEqual([
      'PORT is "80a": it is a number.',
      'CROMBOLO_AUDIT_RETENTION_DAYS is "1.5": it is a whole number, 0 or more.',
      'CROMBOLO_PURGE_AFTER_DAYS is "-1": it is a number, 0 or more.',
      'CROMBOLO_WORKSPACE_SITES is "0": it is a number above 0.',
      'CROMBOLO_LIVE_SITE_TIMEOUT_MS is "0": it is a whole number, at least 1.',
      'OTEL_TRACES_SAMPLER_ARG is "2": it is a number from 0 to 1.',
    ])
  })

  test.each<[string, string, (config: CromboloConfig) => unknown, unknown]>([
    ['PORT', '', (c) => c.port, 0],
    ['PORT', '3000', (c) => c.port, 3000],
    ['CROMBOLO_MAX_REQUEST_BODY_MB', '', (c) => c.maxRequestBodyBytes, 32 * 1024 ** 2],
    ['CROMBOLO_MAX_REQUEST_BODY_MB', '0.5', (c) => c.maxRequestBodyBytes, 512 * 1024],
    ['CROMBOLO_COMPONENTS_KEEP', '', (c) => c.componentsSnapshot, {}],
    ['CROMBOLO_COMPONENTS_KEEP', '0', (c) => c.componentsSnapshot, { keep: 0 }],
    ['CROMBOLO_RENDER_TIMEOUT_MS', '', (c) => c.renderTimeoutMs, 0],
    ['CROMBOLO_RENDER_TIMEOUT_MS', '-1', (c) => c.renderTimeoutMs, -1],
    ['CROMBOLO_RENDER_TIMEOUT_MS', '1e3', (c) => c.renderTimeoutMs, 1000],
    ['CROMBOLO_AFTER_LIMIT', 'Infinity', (c) => c.afterLimit, Number.POSITIVE_INFINITY],
    ['CROMBOLO_MEMBER_SESSION_MINUTES', ' 60 ', (c) => c.memberSessionMinutes, 60],
    ['CROMBOLO_REMOTE_MAX_UPLOAD_GB', '1.5', (c) => c.remote.maxUploadBytes, 1.5 * 1024 ** 3],
    [
      'CROMBOLO_DELIVERY_API_PREVIEW_TOKEN_MINUTES',
      '',
      (c) => c.deliveryApi.preview,
      { tokenMinutes: 0 },
    ],
    ['CROMBOLO_AUDIT_RETENTION_DAYS', '', (c) => c.auditRetentionDays, 0],
    ['CROMBOLO_AUDIT_RETENTION_DAYS', '30', (c) => c.auditRetentionDays, 30],
    ['CROMBOLO_KEEP_SEARCHES_MONTHS', '6', (c) => c.siteSearch, { keepSearchesMonths: 6 }],
    ['CROMBOLO_WORKSPACE_SITES', '', (c) => c.workspaceSites, 3],
    ['CROMBOLO_WORKSPACE_SITES', '4.7', (c) => c.workspaceSites, 4],
    ['CROMBOLO_CLI_TOKEN_MAX_DAYS', '7', (c) => c.cliTokenMaxDays, 7],
    ['CROMBOLO_LINK_MAX_DAYS', '7.5', (c) => c.links.maxDays, 7],
    ['CROMBOLO_WORKSPACE_LINK_MAX_DAYS', '5', (c) => c.links.maxDays, 5],
    ['CROMBOLO_MEMORY_WARN_PERCENT', '150', (c) => c.memory.warnPercent, 100],
    ['CROMBOLO_HEAP_INTERVAL_SECONDS', '30', (c) => c.diagnostics.heapIntervalSeconds, 30],
    ['CROMBOLO_CACHE_MAX_AGE', ' ', (c) => c.cache, {}],
    ['CROMBOLO_CACHE_MAX_AGE', '0', (c) => c.cache, { maxAge: 0 }],
    ['CROMBOLO_COMMERCE_CACHE_SECONDS', '0', (c) => c.commerceCache.seconds, 0],
  ])('%s of "%s" is read as before', (name, value, read, expected) => {
    expect(read(loaded({ [name]: value }))).toEqual(expected)
  })

  test('no memory limit is still said with 0', () => {
    expect(loaded({ CROMBOLO_MEMORY_LIMIT_MB: '0' }).memory).toEqual(loaded({}).memory)
  })
})

describe('a setting that takes a number, in crombolo.config.ts', () => {
  const placed = NUMBERS.flatMap(({ config }) => (config ? [config] : []))
  const holding = (path: string, value: unknown) =>
    path
      .split('.')
      .reduceRight<unknown>((held, key) => ({ [key]: held }), value) as Partial<CromboloConfig>

  test.each(placed)('%s refuses what is not a number, by name', (path) => {
    for (const value of [Number.NaN, 'soon', '10'])
      expect(refusal({}, holding(path, value))).toStartWith(
        `${path} is ${value} in crombolo.config.ts: it is a `,
      )
  })

  test('is held to the same range, and read as before within it', () => {
    expect(refusal({}, { recycleBinDays: -1 })).toBe(
      'recycleBinDays is -1 in crombolo.config.ts: it is a whole number, 0 or more.',
    )
    expect(loaded({}, { recycleBinDays: 3, port: 0 })).toMatchObject({ recycleBinDays: 3, port: 0 })
    expect(() => loaded({}, { recycleBinDays: undefined })).not.toThrow()
  })
})

describe('`crombolo upgrade check`', () => {
  test('is told, and reads the rest of the config', async () => {
    const here = localSite('number-settings')
    try {
      writeFileSync(
        join(here.dir, 'crombolo.config.ts'),
        "export default { siteName: 'Riverside', afterLimit: Number('many') }\n",
      )
      Bun.env.CROMBOLO_RECYCLE_BIN_DAYS = 'never'
      const told: string[] = []
      const config = await loadSiteConfig(here.dir, {
        stops: ({ refused }) => told.push(...refused),
      })
      expect(told).toEqual([
        'CROMBOLO_RECYCLE_BIN_DAYS is "never": it is a whole number, 0 or more.',
        'afterLimit is NaN in crombolo.config.ts: it is a number.',
      ])
      expect(config).toMatchObject({ siteName: 'Riverside', recycleBinDays: 30 })
      expect(loadSiteConfig(here.dir)).rejects.toThrow('CROMBOLO_RECYCLE_BIN_DAYS is "never"')
    } finally {
      rmSync(here.dir, { recursive: true, force: true })
    }
  })

  test('names one the next start would refuse, and is blocked by it', () => {
    const here = localSite('number-settings-cli')
    try {
      expect(cli(here, ['types', 'sync']).code).toBe(0)
      const env = { CROMBOLO_RENDER_TIMEOUT_MS: '10s' }
      const SAYS = 'CROMBOLO_RENDER_TIMEOUT_MS is "10s": it is a number.'
      const started = cli(here, ['start'], env)
      expect(started.code).not.toBe(0)
      expect(started.out + started.err).toContain(SAYS)
      const said = cli(here, ['upgrade', 'check'], env)
      expect(said.code).not.toBe(0)
      expect(said.out).toContain(
        `  setting  ${SAYS} The site does not start until it is put right.`,
      )
      const json = cli(here, ['upgrade', 'check', '-o', 'json'], env)
      expect(JSON.parse(json.out)).toMatchObject({ blocking: true, refusedSettings: [SAYS] })
      const right = cli(here, ['upgrade', 'check', '-o', 'json'])
      expect(JSON.parse(right.out)).toMatchObject({ blocking: false, refusedSettings: [] })
    } finally {
      rmSync(here.dir, { recursive: true, force: true })
    }
  }, 60_000)
})
