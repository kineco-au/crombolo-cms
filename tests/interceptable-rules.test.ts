/**
 * Story 727: the rule for where to intercept, replaced on one operation, on a wrapped action
 * and in the site's config, the nearest winning; what a rule is told; a rule that fails
 * intercepting; an operation intercepted on the live site logged as a warning and listed to
 * nobody; and the checks that ask each rule what it would answer on the live site.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type InterceptPlace, LIVE_PLACE, ok } from '@crombolo/common'
import { type InterceptRulePlace, interceptable } from '@crombolo/crombolo/server'
import {
  answerInterceptionAsk,
  askedInterceptionScope,
  defaultInterceptIn,
  type InterceptionAsk,
  type InterceptRule,
  inScratch,
  interceptedSoFar,
  interceptionScope,
  interceptRuleOf,
  loadActions,
} from '@crombolo/render'
import { loadConfig, siteStatus } from '@crombolo/server'
import { actionGenerations } from '../packages/server/src/actions.ts'
import { checkComponents } from '../packages/server/src/components.ts'
import {
  interceptIn,
  type SiteInterception,
  siteInterception,
} from '../packages/server/src/intercepted.ts'
import { liveInterceptions } from '../packages/server/src/live-interceptions.ts'
import { configureLogging } from '../packages/server/src/logging.ts'
import { writeFiles } from './support/schema-files.ts'

mkdirSync(join(process.cwd(), 'output'), { recursive: true })
const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})
const tempDir = (name: string) => {
  const dir = mkdtempSync(join(process.cwd(), 'output', `interceptable-rules-${name}-`))
  dirs.push(dir)
  return dir
}

const LIVE: InterceptPlace = LIVE_PLACE
const UAT: InterceptPlace = { preview: false, workspace: 'UAT', workspaceKey: 'k-uat' }
const SPRING: InterceptPlace = { preview: false, workspace: 'Spring', workspaceKey: 'k-spring' }
const MAIN_PREVIEW: InterceptPlace = { preview: true, workspace: undefined }

/** The proposal's rule: a workspace named UAT sends for real. */
const uatIsReal: InterceptRule = ({ preview, workspace }) =>
  preview || (workspace !== undefined && workspace !== 'UAT')

/** The easy mistake: true where there is no workspace, so it stops the live site's email. */
const notUat: InterceptRule = ({ workspace }) => workspace !== 'UAT'

const site = (rule?: InterceptRule, workflows: string[] = []): SiteInterception => {
  const made = siteInterception(rule)
  made.readFacts(async (place) =>
    place.workspace === undefined ? {} : { workspaceKey: place.workspaceKey, workflows },
  )
  return made
}

/** Sends, wrapped once, saying whether it was performed. */
const send = (rule?: InterceptRule) =>
  interceptable('Send an email', async () => 'performed', {
    shows: 'ada@example.test',
    whenIntercepted: () => 'intercepted',
    ...(rule ? { interceptIn: rule } : {}),
  })

const at = <T>(place: InterceptPlace, run: () => Promise<T>, rules?: SiteInterception) =>
  interceptIn(
    place,
    'the action notes.send',
    async () => ({ answer: await run(), listed: [...interceptedSoFar()] }),
    [],
    rules,
  )

describe('the default rule (story 727)', () => {
  test('intercepts everywhere but the live site', () => {
    expect(defaultInterceptIn({ preview: false })).toBe(false)
    expect(defaultInterceptIn({ preview: true })).toBe(true)
    expect(defaultInterceptIn({ preview: false, workspace: 'UAT' })).toBe(true)
  })

  test('with no rule given, an operation performs on the live site alone', async () => {
    for (const [place, expected] of [
      [LIVE, 'performed'],
      [MAIN_PREVIEW, 'intercepted'],
      [UAT, 'intercepted'],
    ] as const)
      expect((await at(place, () => send(), site())).answer).toBe(expected)
  })
})

describe('where a rule is given, the nearest winning (story 727)', () => {
  test("the config's rule replaces the default", async () => {
    const rules = site(uatIsReal)
    expect((await at(UAT, () => send(), rules)).answer).toBe('performed')
    expect((await at(SPRING, () => send(), rules)).answer).toBe('intercepted')
    expect((await at({ ...UAT, preview: true }, () => send(), rules)).answer).toBe('intercepted')
    expect((await at(LIVE, () => send(), rules)).answer).toBe('performed')
  })

  test("one operation's rule wins over its action's and the config's", async () => {
    const everywhere: InterceptRule = () => true
    const action = interceptable(async () => send(() => false), { interceptIn: everywhere })
    const answer = await at(SPRING, () => action(), site(everywhere))
    expect(answer.answer).toBe('performed')
  })

  test("an action's rule wins over the config's, for its writes and for what it wraps", async () => {
    const action = interceptable(async () => ({ scratch: inScratch(), sent: await send() }), {
      interceptIn: uatIsReal,
    })
    const run = (place: InterceptPlace) =>
      at(
        place,
        () => action(),
        site(() => true),
      )
    expect((await run(UAT)).answer).toEqual({ scratch: false, sent: 'performed' })
    expect((await run(SPRING)).answer).toEqual({ scratch: true, sent: 'intercepted' })
    expect((await run(LIVE)).answer).toEqual({ scratch: false, sent: 'performed' })
  })

  test("the config's rule decides a wrapped action with none of its own", async () => {
    const action = interceptable(async () => ({ scratch: inScratch() }))
    const run = (place: InterceptPlace, rules: SiteInterception) => at(place, () => action(), rules)
    expect((await run(UAT, site(uatIsReal))).answer).toEqual({ scratch: false })
    expect((await run(UAT, site())).answer).toEqual({ scratch: true })
    expect(
      (
        await run(
          LIVE,
          site(() => true),
        )
      ).answer,
    ).toEqual({ scratch: true })
  })

  test('an action wrapped again with a rule wraps the original, and keeps the rule', async () => {
    async function register() {
      return ok(inScratch())
    }
    const once = interceptable(register)
    const ruled = interceptable(once, { interceptIn: uatIsReal })
    expect(interceptRuleOf(once)).toBeUndefined()
    expect(interceptRuleOf(ruled)).toBe(uatIsReal)
    expect(ruled.name).toBe('register')
    expect(interceptable(ruled)).toBe(ruled)
    const answer = await at(UAT, () => ruled(), site())
    expect(answer.answer.isOk() && answer.answer.value).toBe(false)
  })
})

describe('what a rule is told (story 727)', () => {
  test('in a workspace, its name, its key and the workflows covering it', async () => {
    const told: InterceptRulePlace[] = []
    const rule: InterceptRule = (place) => {
      told.push(place)
      return false
    }
    await at(UAT, () => send(rule), site(undefined, ['legalReview']))
    await at({ ...UAT, preview: true }, () => send(rule), site(undefined, []))
    expect(told).toEqual([
      { preview: false, workspace: 'UAT', workspaceKey: 'k-uat', workflows: ['legalReview'] },
      { preview: true, workspace: 'UAT', workspaceKey: 'k-uat', workflows: [] },
    ])
    expect(Object.isFrozen(told[0])).toBe(true)
  })

  test('in Main, no workspace, no key and no workflows', async () => {
    const told: InterceptRulePlace[] = []
    const rule: InterceptRule = (place) => {
      told.push(place)
      return false
    }
    await at(LIVE, () => send(rule), site(undefined, ['legalReview']))
    await at(MAIN_PREVIEW, () => send(rule), site(undefined, ['legalReview']))
    expect(told).toEqual([{ preview: false }, { preview: true }])
    for (const place of told)
      for (const name of ['workspace', 'workspaceKey', 'workflows'])
        expect(name in place).toBe(false)
  })

  test("the workspace's facts are read once for a request, and only when a rule asks", async () => {
    let reads = 0
    const rules = siteInterception(undefined)
    rules.readFacts(async () => {
      reads++
      return { workspaceKey: 'k', workflows: [] }
    })
    await at(UAT, async () => [await send(), await send()], rules)
    expect(reads).toBe(0)
    await at(UAT, async () => [await send(() => true), await send(() => true)], rules)
    expect(reads).toBe(1)
  })
})

/** The lines a log directory holds from `crombolo.intercepted`. */
const linesIn = (dir: string) =>
  readdirSync(dir)
    .flatMap((file) => readFileSync(join(dir, file), 'utf8').split('\n'))
    .filter((line) => line.includes('crombolo.intercepted'))
    .map((line) => JSON.parse(line) as Record<string, unknown>)

describe('a rule that fails, and the live site (story 727)', () => {
  test('a rule that throws or answers something other than true or false intercepts, and is logged', async () => {
    const dir = tempDir('failed')
    configureLogging({ logsDir: dir, level: 'info', console: false })
    const throws: InterceptRule = () => {
      throw new Error('no such setting')
    }
    const says = (() => 'yes') as unknown as InterceptRule
    const waits = (async () => false) as unknown as InterceptRule
    expect((await at(LIVE, () => send(throws), site())).answer).toBe('intercepted')
    expect((await at(UAT, () => send(says), site())).answer).toBe('intercepted')
    expect((await at(UAT, () => send(), site(waits))).answer).toBe('intercepted')
    const failed = linesIn(dir).filter((line) => String(line['@mt']).startsWith('interceptIn'))
    expect(failed.map((line) => [line.whose, line.what, line.place])).toEqual([
      ['given to "Send an email"', 'threw: no such setting', 'the live site'],
      ['given to "Send an email"', 'answered "yes", not true or false', 'the workspace "UAT"'],
      ['in crombolo.config.ts', 'answered a promise, not true or false', 'the workspace "UAT"'],
    ])
    expect(failed.every((line) => line['@l'] === 'Warning')).toBe(true)
  })

  test('a rule that cannot be told of the workspace is not asked: it intercepts, and is logged', async () => {
    const dir = tempDir('untold')
    configureLogging({ logsDir: dir, level: 'info', console: false })
    let asked = 0
    const never: InterceptRule = () => {
      asked++
      return false
    }
    const rules = siteInterception(never)
    rules.readFacts(async () => {
      throw new Error('no database')
    })
    expect((await at(UAT, () => send(), rules)).answer).toBe('intercepted')
    expect((await at(UAT, () => send(never), rules)).answer).toBe('intercepted')
    expect((await at(LIVE, () => send(), rules)).answer).toBe('performed')
    expect(asked).toBe(1)
    const failed = linesIn(dir).filter((line) => String(line['@mt']).startsWith('interceptIn'))
    expect(failed.map((line) => [line.whose, line.what])).toEqual([
      ['in crombolo.config.ts', 'could not be told of the workspace: no database'],
      ['given to "Send an email"', 'could not be told of the workspace: no database'],
    ])
  })

  test('on the live site an intercepted operation is a warning each time, and listed to nobody', async () => {
    const dir = tempDir('live')
    configureLogging({ logsDir: dir, level: 'info', console: false })
    const rules = site(notUat)
    const first = await at(LIVE, () => send(), rules)
    const second = await at(LIVE, () => send(), rules)
    expect(first).toEqual({ answer: 'intercepted', listed: [] })
    expect(second).toEqual({ answer: 'intercepted', listed: [] })
    const lines = linesIn(dir)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({
      '@l': 'Warning',
      does: 'Send an email',
      from: 'the action notes.send',
    })
    expect(String(lines[0]?.['@mt'])).toContain('on the live site')
    expect(JSON.stringify(lines)).not.toContain('ada@example.test')
  })

  test('a rule given to one operation is caught the first time it intercepts there', async () => {
    const dir = tempDir('operation')
    configureLogging({ logsDir: dir, level: 'info', console: false })
    expect((await at(LIVE, () => send(notUat), site())).answer).toBe('intercepted')
    expect(linesIn(dir).map((line) => line['@l'])).toEqual(['Warning'])
  })
})

describe("a workspace's own process asks the node (story 727)", () => {
  test('for the facts, the config rule and a failure, answered from the scope it runs in', async () => {
    const dir = tempDir('process')
    configureLogging({ logsDir: dir, level: 'info', console: false })
    const told: InterceptRulePlace[] = []
    const rule: InterceptRule = (place) => {
      told.push(place)
      return false
    }
    const node = site(uatIsReal, ['codeReview'])
    const answered = await interceptIn(
      UAT,
      'the action notes.send',
      () => {
        // The process's scope, its questions answered in the node's, as its calls are.
        const inNode = AsyncLocalStorage.snapshot()
        const ask = (asked: InterceptionAsk, args: unknown[]) =>
          inNode(() => answerInterceptionAsk(asked, args))
        const inProcess = (siteRule: boolean, run: () => Promise<unknown>) =>
          interceptionScope(askedInterceptionScope(UAT, [], siteRule, ask), run)
        return Promise.all([
          inProcess(true, () => send()),
          inProcess(false, () => send()),
          inProcess(true, () => send(rule)),
          inProcess(false, () => send((() => 1) as unknown as InterceptRule)),
        ])
      },
      [],
      node,
    )
    expect(answered).toEqual(['performed', 'intercepted', 'performed', 'intercepted'])
    expect(told).toEqual([
      { preview: false, workspace: 'UAT', workspaceKey: 'k-uat', workflows: ['codeReview'] },
    ])
    expect(linesIn(dir).map((line) => line.what)).toContain('answered 1, not true or false')
  })
})

const ACTIONS = `import { interceptable } from '@crombolo/crombolo/server'

export const plain = async () => null
export const wrapped = interceptable(async () => null)
export const uat = interceptable(async () => null, {
  interceptIn: ({ preview, workspace }) => preview || (workspace !== undefined && workspace !== 'UAT'),
})
export const mistaken = interceptable(async () => null, {
  interceptIn: ({ workspace }) => workspace !== 'UAT',
})
export const broken = interceptable(async () => null, {
  interceptIn: () => {
    throw new Error('no setting')
  },
})
`

describe('the checks ask each rule as the live site would (story 727)', () => {
  const componentsSite = () => {
    const root = tempDir('check')
    writeFiles(root, { 'components/actions/rules.ts': ACTIONS })
    return root
  }

  test("each action whose rule would intercept, by its own rule or the config's", async () => {
    const root = componentsSite()
    const loaded = await loadActions(join(root, 'components'))
    expect(loaded.problems).toEqual([])
    const told: InterceptRulePlace[] = []
    const none = liveInterceptions(undefined, loaded)
    expect(none.config).toBe(false)
    // A module's exports come in their names' order.
    expect(none.actions).toEqual(['rules.broken', 'rules.mistaken'])
    expect(none.warnings).toEqual([
      'The action rules.broken would be intercepted on the live site by its interceptIn (it threw: no setting).',
      'The action rules.mistaken would be intercepted on the live site by its interceptIn.',
    ])
    const config = liveInterceptions((place: InterceptRulePlace) => {
      told.push(place)
      return place.workspace !== 'UAT'
    }, loaded)
    expect(config.config).toBe(true)
    expect(config.actions).toEqual(['rules.broken', 'rules.mistaken', 'rules.wrapped'])
    expect(config.warnings[0]).toBe(
      'interceptIn in crombolo.config.ts would intercept on the live site: what it covers would not be performed there.',
    )
    expect(config.warnings).toContain(
      'The action rules.wrapped would be intercepted on the live site by interceptIn in crombolo.config.ts.',
    )
    expect(told).toEqual([{ preview: false }])
  })

  test('the default and a rule that never intercepts there are not warned of', () => {
    expect(liveInterceptions(uatIsReal).warnings).toEqual([])
    expect(liveInterceptions(undefined).warnings).toEqual([])
  })

  test('each new generation warns again', async () => {
    const warned: string[] = []
    const generations = actionGenerations({
      warn: (message) => warned.push(message),
      error: () => {},
      siteRule: notUat,
    })
    expect(await generations.check({ dir: join(componentsSite(), 'components') })).toEqual([])
    const once = warned.filter((line) => line.includes('interceptIn')).length
    expect(once).toBe(4)
    await generations.check({ dir: join(componentsSite(), 'components') })
    expect(warned.filter((line) => line.includes('interceptIn')).length).toBe(once * 2)
  })

  test('components check reports them', async () => {
    const root = componentsSite()
    const report = await checkComponents({
      componentsDir: join(root, 'components'),
      siteDir: root,
      siteRule: notUat,
    })
    expect(report.interceptOnLive.config).toBe(true)
    expect(report.interceptOnLive.actions).toEqual([
      'rules.broken',
      'rules.mistaken',
      'rules.wrapped',
    ])
    expect(report.problems).toEqual([])
  })

  test('crombolo status names each action whose rule would, and says nothing of the default', async () => {
    const root = componentsSite()
    const config = loadConfig({
      siteDir: root,
      componentsDir: join(root, 'components'),
      schemaDir: join(root, 'schema'),
      sqliteFile: join(root, 'not-made.sqlite'),
    })
    const status = await siteStatus(config)
    expect(status.interceptOnLive).toEqual({
      config: false,
      actions: ['rules.broken', 'rules.mistaken'],
    })
    expect(status.warnings).toContain(
      'The action rules.mistaken would be intercepted on the live site by its interceptIn.',
    )
    const empty = tempDir('status-empty')
    const none = await siteStatus(
      loadConfig({
        siteDir: empty,
        componentsDir: join(empty, 'components'),
        schemaDir: join(empty, 'schema'),
        sqliteFile: join(empty, 'not-made.sqlite'),
      }),
    )
    expect(none.interceptOnLive).toEqual({ config: false, actions: [] })
  })
})
