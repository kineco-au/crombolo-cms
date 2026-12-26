/**
 * Story 831: what a content command sends a hosted site: as whom, what is written down, what is
 * sent again when the connection closes, and that a site too old, or a CI job, changes nothing.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NodeRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside, type Ran } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'

setDefaultTimeout(300_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})
const hosted = async (...given: Parameters<typeof hostedContent>) => {
  const site = await hostedContent(...given)
  cleanup.push(site.close)
  return site
}

const KEY = '7b0c2a52-6a3c-4f0e-9d53-0f5b8a4f3c11'
const json = ['-o', 'json']
const page = (path: string) => ['content', 'new', path, '--type', 'contentPage']
const block = ['/Home', 'blocks']

/** Each command that changes something, as it is asked. */
const CHANGES: string[][] = [
  page('/New'),
  ['content', 'update', '/Home', '--set', 'title=x'],
  ['content', 'update', '/Home', '--set', 'title=x', '--to-main'],
  ['content', 'copy', '/Home', '--to', '/'],
  ['content', 'move', '/Home/A', '--to', '/'],
  ['content', 'sort', '/', 'Home'],
  ['content', 'delete', '/Home/A'],
  ['content', 'publish', '/Home'],
  ['content', 'publish', '/Home', '--to-main'],
  ['content', 'publish', '/Home', '--dry-run'],
  ['content', 'unpublish', '/Home'],
  ['content', 'unschedule', '/Home'],
  ['content', 'bring-back', '/Home', '--workspace', 'W'],
  ['content', 'block', 'add', ...block, '--type', 'highlight'],
  ['content', 'block', 'move', ...block, 'one', '--first'],
  ['content', 'block', 'update', ...block, 'one', '--set', 'heading=x'],
  ['content', 'block', 'remove', ...block, 'one'],
  ['content', 'menu', 'add', 'main', '/Home'],
  ['content', 'menu', 'move', 'main', 'Home', '--first'],
  ['content', 'menu', 'remove', 'main', 'Home'],
  ['content', 'blueprint', 'new', 'Landing', '--from', '/Home'],
  ['content', 'blueprint', 'remove', KEY, '--yes'],
  ['media', 'move', '/Logos', '--to', '/'],
  ['media', 'delete', '/Logos'],
  ['dictionary', 'set', 'Hi', 'Hi', '--culture', 'en-US'],
  ['dictionary', 'rename', 'Hi', 'Ho'],
  ['dictionary', 'move', 'Hi', '--top'],
  ['dictionary', 'remove', 'Hi'],
  ['recycle-bin', 'empty', '--yes'],
]
const READS: string[][] = [
  ['content', 'menu', 'show', 'main'],
  ['content', 'blueprint', 'list'],
  ['content', 'check'],
  ['dictionary', 'list'],
]

const changed = async (site: HostedContent) =>
  (await site.audit()).filter((entry) => entry.entityType !== 'User').length

/** Answers the next `times` writes as a proxy does whose site has not answered, once it has. */
function cutOff(site: HostedContent, times: number, path: RegExp) {
  const sent: string[] = []
  site.between.after = (request, answer) => {
    const { pathname } = new URL(request.url)
    const [, asked = ''] = pathname.split('/production/')
    if (request.method === 'GET' || !path.test(asked)) return answer
    sent.push(asked)
    return sent.length <= times ? new Response('Gateway Timeout', { status: 504 }) : answer
  }
  return sent
}
const keyIn = (text: string) => text.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/)?.[0] ?? ''

describe(`who a content command acts as on a hosted site (${dialectUnderTest})`, () => {
  test('the person signed in there, whom its audit log names', async () => {
    const site = await hosted()
    const token = await site.person('editors')
    const as = async (...args: string[]) => {
      const ran = await site.runAs(token, ...args)
      expect(ran.code, args.join(' ') + ran.err).toBe(0)
      return ran
    }
    await as(...page('/Home'), '--env', 'production')
    await as('content', 'publish', '/Home')
    await as('content', 'blueprint', 'new', 'Landing', '--from', '/Home')
    await as('content', 'blueprint', 'remove', 'Landing', '--yes')
    await as('dictionary', 'set', 'Hi', 'Hi', '--culture', 'en-US')
    await as('dictionary', 'set', 'Hi', 'Hi', '--culture', 'en-US')
    await as('content', 'delete', '/Home')
    await as('recycle-bin', 'empty', '--yes')
    const audit = (await site.audit()).filter((entry) => entry.entityType !== 'User')
    for (const entry of audit)
      expect(entry, entry.action).toMatchObject({
        userName: 'editors@example.com',
        source: 'request',
      })
    const recorded = audit.map((entry) => `${entry.action} ${entry.entityType}`)
    for (const once of [
      'Create DocumentBlueprint',
      'Delete DocumentBlueprint',
      'Save DictionaryItem',
      'EmptyRecycleBin Document',
    ])
      expect(
        recorded.filter((entry) => entry === once),
        once,
      ).toHaveLength(1)
  })

  test('without the section, each is refused naming the command and the section', async () => {
    const site = await hosted()
    await site.ok(...page('/Home'))
    const before = await changed(site)
    const token = await site.person('members', { sections: ['member'] })
    for (const args of [...CHANGES, ...READS]) {
      const refused = await site.runAs(token, ...args)
      expect(refused.code, args.join(' ') + refused.err).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.err, args.join(' ')).toContain("section, which your groups don't give you.")
    }
    expect(await changed(site)).toBe(before)
    const { err } = await site.runAs(token, 'content', 'move', '/Home', '--to', '/')
    expect(err).toContain('`crombolo content move` needs the Site or Library section')
  })

  test('a CI job changes nothing', async () => {
    const site = await hosted()
    await site.ok(...page('/Home'))
    const before = await changed(site)
    const token = await site.ci('main')
    for (const args of CHANGES) {
      const refused = await site.runAs(token, ...args)
      expect(refused.code, args.join(' ') + refused.out).not.toBe(0)
      if (args.includes('remove') && args.includes('blueprint')) continue
      expect(refused.err, args.join(' ')).toContain('Sign in as yourself: CI cannot do this.')
    }
    expect(await changed(site)).toBe(before)
    expect((await site.runAs(token, 'dictionary', 'list')).code).toBe(0)
  })

  test('a dry run writes nothing and opens no workspace', async () => {
    const site = await hosted()
    await site.ok(...page('/Home'))
    await site.ok(...page('/Home/A'))
    await site.ok('media', 'folder', 'new', '/Logos')
    await site.ok('dictionary', 'set', 'Hi', 'Hi', '--culture', 'en-US')
    await site.ok('content', 'block', 'add', ...block, '--type', 'highlight', '--alias', 'one')
    await site.ok('content', 'new', 'library:/Main', '--type', 'menu', '--set', 'alias=main')
    await site.ok('content', 'menu', 'add', 'main', '/Home', '--label', 'Home')
    const before = await changed(site)
    for (const args of CHANGES) {
      if (args.includes('--dry-run') || args.includes('bring-back') || args.includes('blueprint'))
        continue
      if (args.includes('--to-main')) continue
      const dry = args.filter((arg) => arg !== '--yes')
      const ran = await site.run(...dry, '--dry-run')
      expect(ran.code, args.join(' ') + ran.err).toBe(0)
      const placed = /^(update|copy|move|sort|delete|unschedule|new)$/.test(args[1] ?? '')
      if (placed && args[0] !== 'dictionary') {
        const into = await site.run(...dry, '--dry-run', '--workspace', 'Dry')
        expect(into.code, args.join(' ') + into.err).toBe(0)
      }
    }
    expect(await changed(site)).toBe(before)
    expect(await site.workspaces()).toEqual([])
  })
})

describe(`when a hosted site does not answer (${dialectUnderTest})`, () => {
  test('what makes something is asked for again, and is made once', async () => {
    const site = await hosted()
    await site.ok(...page('/Home'))
    await site.ok('content', 'new', 'library:/Main', '--type', 'menu', '--set', 'alias=main')
    const count = async () =>
      Number(
        (
          await site.db.q
            .selectFrom('node')
            .select((eb) => eb.fn.countAll<number>().as('n'))
            .executeTakeFirstOrThrow()
        ).n,
      )
    const again = 'closed before it answered, so it was asked again. This is its second answer.'
    const once = async (args: string[], path: RegExp, made: number): Promise<Ran> => {
      const [before, sent] = [await count(), cutOff(site, 1, path)]
      const ran = await site.run(...args)
      site.between.after = undefined
      expect(ran.code, args.join(' ') + ran.err).toBe(0)
      expect(ran.err).toContain(again)
      expect(sent.length, sent.join(' ')).toBeGreaterThanOrEqual(2)
      expect(await count(), args.join(' ')).toBe(before + made)
      return ran
    }
    // A new page's first request plans it, for the key the second makes it with.
    let planned = false
    site.between.after = (request, answer) => {
      if (!request.url.endsWith('/content-changes/new')) return answer
      if (planned) {
        planned = false
        return new Response(null, { status: 504 })
      }
      planned = true
      return answer
    }
    const before = await count()
    const made = await site.run(...page('/Home/Once'), ...json)
    site.between.after = undefined
    expect(made.code, made.err).toBe(0)
    expect(made.err).toContain(again)
    expect(await count()).toBe(before + 1)
    expect(JSON.parse(made.out)).toMatchObject({ path: '/Home/Once', changed: true })

    await once(['content', 'copy', '/Home/Once', '--to', '/Home'], /copy$/, 1)
    await once(['content', 'blueprint', 'new', 'Landing', '--from', '/Home'], /blueprints$/, 1)
    await once(['content', 'block', 'add', ...block, '--type', 'highlight'], /add$/, 0)
    await once(['content', 'menu', 'add', 'main', '/Home', '--label', 'Start'], /add$/, 0)
    const menu = await site.ok('content', 'menu', 'show', 'main', ...json)
    expect(JSON.parse(menu.out).items).toHaveLength(1)
    const shown = await site.ok('content', 'show', '/Home', ...json)
    expect(shown.out.match(/"type": "highlight"/g)).toHaveLength(1)
    await once(['content', 'publish', '/Home'], /publish$/, 0)
    await once(['dictionary', 'set', 'Hi', 'Hi', '--culture', 'en-US'], /set$/, 0)
  })

  test('cut off twice, it says the change may be going in and what to look for', async () => {
    const site = await hosted()
    await site.ok(...page('/Home'))
    cutOff(site, 2, /copy$/)
    const copied = await site.run('content', 'copy', '/Home', '--to', '/')
    site.between.after = undefined
    expect(copied.code).toBe(ERROR_KINDS.timeout.exitCode)
    expect(copied.err).toContain(
      'closed before it answered. The change may still be going in there.',
    )
    const key = keyIn(copied.err.slice(copied.err.indexOf('Its key is')))
    expect(copied.err).toContain(`crombolo content show ${key} --profile prod`)
    expect((await site.ok('content', 'show', key)).out).toContain('/Home (1)')
  })

  test('what may not be asked twice is asked once', async () => {
    const site = await hosted()
    for (const path of ['/Home', '/Home/A', '/Home/A/A']) await site.ok(...page(path))
    await site.ok('dictionary', 'set', 'Hi', 'Hi', '--culture', 'en-US')
    for (const [args, path, look] of [
      [
        ['content', 'move', '/Home/A', '--to', '/'],
        /move$/,
        'crombolo content find --profile prod',
      ],
      [['content', 'delete', '/A/A'], /delete$/, 'crombolo recycle-bin list --profile prod'],
      [
        ['content', 'update', '/A', '--name', 'B'],
        /update$/,
        'crombolo content show /A --profile prod',
      ],
      [['dictionary', 'rename', 'Hi', 'Ho'], /rename$/, 'crombolo dictionary list --profile prod'],
    ] as const) {
      const sent = cutOff(site, 5, path)
      const ran = await site.run(...args)
      site.between.after = undefined
      expect(ran.code, args.join(' ') + ran.err).toBe(ERROR_KINDS.timeout.exitCode)
      expect(sent, args.join(' ')).toHaveLength(1)
      expect(ran.err).toContain(look)
      expect(ran.err).not.toContain('asked again')
    }
    // By key the same item is meant both times.
    const { items } = await new NodeRepository(site.db).children(
      -1,
      'c66ba18e-eaf3-4cff-8a22-41b16d66a972',
      0,
      10,
    )
    const b = items.find((row) => row.text === 'B')?.key as string
    const sent = cutOff(site, 1, /delete$/)
    const gone = await site.run('content', 'delete', b)
    site.between.after = undefined
    expect(gone.code, gone.err).toBe(0)
    expect(sent).toHaveLength(2)
    // A dry run changes nothing either time.
    cutOff(site, 5, /move$/)
    const dry = await site.run('content', 'move', '/Home', '--to', '/', '--dry-run')
    site.between.after = undefined
    expect(dry.code).toBe(ERROR_KINDS.timeout.exitCode)
    expect(dry.err).toContain('closed before it answered. Nothing was changed.')
  })
})

test('a site too old is told so in a sentence, and is sent nothing', async () => {
  const asked: string[] = []
  const old: ReturnType<typeof Bun.serve> = Bun.serve({
    port: 0,
    fetch: (request): Response => {
      const { pathname } = new URL(request.url)
      asked.push(pathname)
      return pathname === '/.well-known/crombolo-remote'
        ? Response.json({
            protocol: 'crombolo-remote',
            versions: ['1'],
            name: 'Old site',
            api: `http://localhost:${old.port}${REMOTE_API_PATH}`,
            auth: {},
            capabilities: ['content-show', 'workspaces', 'workspace-publish', 'recycle-bin'],
            environments: [{ id: 'production', name: 'production', protected: false }],
          })
        : new Response('Not Found', { status: 404 })
    },
  })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'content-old-'))
  cleanup.push(() => {
    old.stop(true)
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(join(dir, 'profiles'), `[old]\nurl = "http://localhost:${old.port}"\n`)
  writeFileSync(join(dir, 'words.ts'), "export default { Hi: 'Hi' }\n")
  for (const args of [
    ...CHANGES,
    ...READS,
    ['dictionary', 'import', 'words.ts'],
    ['dictionary', 'export', '--out', 'out.ts'],
  ]) {
    const ran = await commandBeside([...args, '--profile', 'old'], {
      cwd: dir,
      env: {
        ...process.env,
        CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
        CROMBOLO_TOKEN: 'crombolo_pat_unused',
      },
    })
    expect(ran.code, args.join(' ') + ran.err).toBe(ERROR_KINDS.refused.exitCode)
    expect(ran.err, args.join(' ')).toContain('This site needs a newer crombolo for this command.')
    expect(ran.err).toContain('old has to be upgraded first.')
  }
  expect(new Set(asked)).toEqual(new Set(['/.well-known/crombolo-remote']))
})
