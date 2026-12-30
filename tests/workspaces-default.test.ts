/**
 * Story 1114: workspaces are always on. A site with `CROMBOLO_WORKSPACES=false`, or
 * `workspaces: false` in its config, does not start until that is taken out; `true` does
 * nothing. Story 670: `CROMBOLO_WORKSPACES_REQUIRED` is gone; a site still setting it starts.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig, retiredSettings, siteStatus } from '@crombolo/server'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'

const env = Bun.env as Record<string, string | undefined>
const withSetting = <T>(value: string | undefined, fn: () => T): T => {
  const before = env.CROMBOLO_WORKSPACES
  try {
    if (value === undefined) delete env.CROMBOLO_WORKSPACES
    else env.CROMBOLO_WORKSPACES = value
    return fn()
  } finally {
    if (before === undefined) delete env.CROMBOLO_WORKSPACES
    else env.CROMBOLO_WORKSPACES = before
  }
}

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

const SAYS =
  'is no longer supported, as Main is changed through workspaces. Remove it to start the site.'

describe('the switch', () => {
  test('set to false stops the site, saying what to remove; true and nothing start it', () => {
    expect(() => withSetting(undefined, () => loadConfig({}))).not.toThrow()
    expect(() => withSetting('true', () => loadConfig({}))).not.toThrow()
    expect(() => withSetting('FALSE', () => loadConfig({}))).toThrow(
      `CROMBOLO_WORKSPACES=false ${SAYS}`,
    )
    expect(() => loadConfig({ workspaces: true })).not.toThrow()
    expect(() => loadConfig({ workspaces: false } as never)).toThrow(
      `\`workspaces: false\` ${SAYS}`,
    )
  })

  test('a locked site is told so too', () => {
    expect(() => withSetting('false', () => loadConfig({ contentEditing: 'locked' }))).toThrow(SAYS)
  })

  test('the setting that required one is gone: a site still setting it starts, and is told to remove it (story 670)', () => {
    const before = env.CROMBOLO_WORKSPACES_REQUIRED
    try {
      delete env.CROMBOLO_WORKSPACES_REQUIRED
      expect(retiredSettings(loadConfig({}))).toEqual([])
      env.CROMBOLO_WORKSPACES_REQUIRED = 'true'
      const config = loadConfig({ workspacesRequired: true } as never)
      expect('workspacesRequired' in loadConfig({})).toBe(false)
      expect(retiredSettings(config)).toEqual([
        'CROMBOLO_WORKSPACES_REQUIRED',
        'workspacesRequired (crombolo.config.ts)',
      ])
    } finally {
      if (before === undefined) delete env.CROMBOLO_WORKSPACES_REQUIRED
      else env.CROMBOLO_WORKSPACES_REQUIRED = before
    }
  })
})

describe('a site with nothing set', () => {
  test('opens workspaces, and status says they are on', async () => {
    const h = await signedInServer()
    open.push(h)
    const mine = await h.json<{ enabled: boolean }>(`${BACKOFFICE}/crombolo/api/workspaces/mine`)
    expect(mine.enabled).toBe(true)
    const status = await siteStatus(h.server.config)
    expect(status.site.workspaces).toEqual({ on: true })
  })
})

describe('a site with workspaces turned off, from the command line', () => {
  let here: ReturnType<typeof localSite>
  const OFF = { CROMBOLO_WORKSPACES: 'false' }
  const check = (env: Record<string, string> = {}) => {
    const said = cli(here, ['upgrade', 'check', '-o', 'json'], env)
    return { code: said.code, answer: JSON.parse(said.out) as Record<string, unknown> }
  }

  beforeAll(() => {
    here = localSite('workspaces-off')
  })
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('migrates nothing, and says what to remove', () => {
    for (const args of [['types', 'sync'], ['upgrade'], ['start']]) {
      const run = cli(here, args, OFF)
      expect(run.code, args.join(' ')).not.toBe(0)
      expect(run.out + run.err).toContain(`CROMBOLO_WORKSPACES=false ${SAYS}`)
    }
    expect(existsSync(join(here.dir, 'site.sqlite'))).toBe(false)
  }, 60_000)

  test('`crombolo upgrade check` lists it first, and is blocked by it', () => {
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    expect(check(OFF)).toMatchObject({
      answer: { blocking: true, removedSettings: ['CROMBOLO_WORKSPACES=false'] },
    })
    expect(check(OFF).code).not.toBe(0)
    const said = cli(here, ['upgrade', 'check'], OFF)
    expect(said.out.trimStart().split('\n')[0]).toContain(`CROMBOLO_WORKSPACES=false ${SAYS}`)
    writeFileSync(join(here.dir, 'crombolo.config.ts'), 'export default { workspaces: false }\n')
    expect(check().answer).toMatchObject({
      blocking: true,
      removedSettings: ['`workspaces: false`'],
    })
    writeFileSync(join(here.dir, 'crombolo.config.ts'), 'export default { workspaces: true }\n')
    expect(check()).toMatchObject({ code: 0, answer: { blocking: false, removedSettings: [] } })
  }, 60_000)
})
