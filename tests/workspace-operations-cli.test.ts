/**
 * Story 892: `--workspace` on the commands that take it, on what was made in the workspace, on
 * Main's and on Main's changed there, in a site's folder and on a hosted site with `--profile`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commandBeside } from './support/command.ts'
import { ADMIN, BACKOFFICE } from './support/harness.ts'
import { cli, keepSignIn, localSite, sessionFor } from './support/local-site.ts'
import { pictureOf } from './support/workspace-content-tries.ts'
import { makeData, makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import {
  type ContentKind,
  type OperationsSite,
  ORIGINS,
  operationsSite,
  type Seen,
  WORKSPACES,
} from './support/workspace-operations.ts'

const MAIN_ONLY = 'Main takes changes only from a workspace'

interface Way {
  s: OperationsSite
  run(args: readonly string[]): Promise<{ code: number | null; out: string; err: string }>
  /** Main takes changes only from a workspace from here on. */
  workspaceOnly(): void
  close(): Promise<void>
}

async function folder(): Promise<Way> {
  const here = localSite('workspace-operations-cli')
  const s = await operationsSite({ folder: here })
  await keepSignIn(here, await sessionFor(here, ADMIN.username))
  const env: Record<string, string> = { CROMBOLO_WORKSPACES: 'true' }
  return {
    s,
    run: async (args) => cli(here, [...args], env),
    workspaceOnly: () => {
      env.CROMBOLO_MAIN_WORKSPACE_ONLY = 'true'
    },
    close: () => s.close(),
  }
}

async function hosted(): Promise<Way> {
  const s = await operationsSite({
    config: {
      cliTokens: true,
      remote: {
        enabled: true,
        access: 'content',
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    } as never,
  })
  const listening = Bun.serve({
    port: 0,
    idleTimeout: 60,
    fetch: (request) => s.h.server.fetch(request),
  })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'workspace-operations-hosted-'))
  const profiles = join(dir, 'profiles')
  writeFileSync(profiles, `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  const made = await s.ok('POST', `${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'tries' })
  const { token } = (await made.json()) as { token: string }
  return {
    s,
    run: (args) =>
      commandBeside([...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...(process.env as Record<string, string>),
          CROMBOLO_PROFILES_FILE: profiles,
          CROMBOLO_TOKEN: token,
        },
      }),
    workspaceOnly: () => {
      s.h.server.config.mainWorkspaceOnly = true
    },
    async close() {
      await listening.stop(true)
      await s.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

const WAYS = [
  ['in a site’s folder', folder],
  ['on a hosted site, with --profile', hosted],
] as const

for (const [where, start] of WAYS)
  describe(`--workspace ${where}`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start()
    }, 60_000)
    afterAll(() => way.close())

    /** Two workspaces, and a command run in the first, reaching neither Main nor the other. */
    const two = async (kind: ContentKind) => {
      const { s } = way
      const [here, other] = [await s.opened(), await s.opened()]
      const look = async (workspace?: string) =>
        (await s.seen(kind, workspace)).sort((a, b) => a.key.localeCompare(b.key))
      const command = async (...args: string[]) => {
        const all = [...args, '--workspace', here, '-o', 'json']
        const done = await s.quiet(look, other, () => way.run(all))
        expect(done.code, `${all.join(' ')}: ${done.err}${done.out}`).toBe(0)
        return JSON.parse(done.out) as Record<string, unknown>
      }
      const one = async (key: string, workspace?: string): Promise<Seen | undefined> =>
        (await look(workspace)).find((i) => i.key === key)
      const waiting = async (key: string) =>
        (
          await s.read<{ items: Array<{ key: string; kind: string }> }>(
            `${WORKSPACES}/${here}/changes`,
          )
        ).items.flatMap((i) => (i.key === key ? [i.kind] : []))
      return { s, here, look, command, one, waiting }
    }

    for (const origin of ORIGINS) {
      for (const kind of ['document', 'media'] as const) {
        const word = kind === 'document' ? 'content' : 'media'
        test(`${word} move and delete, on ${origin}`, async () => {
          const t = await two(kind)
          const { s, here } = t
          for (const into of ORIGINS) {
            const key = await s.item(kind, origin, here)
            const below = await s.item(kind, 'made', here, key)
            const target = await s.item(kind, into, here)
            await t.command(word, 'move', key, '--to', target)
            if (origin === 'made') expect((await t.one(key, here))?.parent).toBe(target)
            else expect(await t.waiting(key)).toContain('move')
            expect((await t.one(below, here))?.parent).toBe(key)
          }
          const key = await s.item(kind, origin, here)
          const target = await s.item(kind, 'made', here)
          await t.command(word, 'move', key, '--to', target)
          const gone = await s.item(kind, origin, here)
          const [first, second] = [
            await s.item(kind, origin, here),
            await s.item(kind, 'made', here),
          ]
          await t.command(word, 'delete', gone)
          await t.command(word, 'delete', first, second)
          for (const each of [gone, first])
            if (origin === 'made') expect(await t.one(each, here)).toBeUndefined()
            else expect(await t.waiting(each)).toContain('trash')
          await s.publish(here)
          expect((await t.one(key))?.parent).toBe(target)
          for (const each of [gone, first, second]) expect(await t.one(each)).toBeUndefined()
        }, 60_000)
      }

      test(`content new, update, copy and sort, on ${origin}`, async () => {
        const t = await two('document')
        const { s, here } = t
        const key = await s.item('document', origin, here)
        const name = s.fresh('Under')
        const parent = (await t.one(key, here))?.name as string
        const made = await t.command(
          ...['content', 'new', `/${parent}/${name}`, '--type', 'contentPage', '--set'],
          'title=New',
        )
        expect(await t.one(made.key as string, here)).toMatchObject({ parent: key, title: 'New' })
        await t.command('content', 'update', key, '--set', 'title=Updated')
        expect((await t.one(key, here))?.title).toBe('Updated')
        const copied = await t.command('content', 'copy', key, '--to', key, '--descendants')
        const copy = copied.key as string
        expect(await t.one(copy, here)).toMatchObject({ parent: key, title: 'Updated' })
        const [first] = (await t.look(here)).filter((i) => i.parent === key && i.key !== copy)
        await t.command('content', 'sort', key, copy, first?.key as string)
        const { items } = await s.read<{ items: Array<{ id: string }> }>(
          `/tree/document/children?parentId=${key}&skip=0&take=10`,
          here,
        )
        expect(items.map((i) => i.id)).toEqual([copy, first?.key as string])
        const was = await t.look(here)
        await s.publish(here)
        expect(await t.look()).toEqual(was)
      }, 60_000)

      test(`content copy of a Library item, on ${origin}`, async () => {
        const t = await two('element')
        const { s, here } = t
        const key = await s.item('element', origin, here)
        const holder = s.fresh('Menus')
        await s.ok('POST', '/element/folder', { name: holder, parent: null })
        const source = await t.one(key, here)
        const copied = await t.command(
          ...['content', 'copy', `library:/${source?.name}`, '--to', `library:/${holder}`],
        )
        const copy = copied.key as string
        expect((await t.one(copy, here))?.title).toBe(source?.title)
        await s.publish(here)
        expect((await t.one(copy))?.title).toBe(source?.title)
        expect((await t.one(copy))?.parent).not.toBeNull()
      }, 60_000)

      test(`content update, move and delete of a Library item, on ${origin}`, async () => {
        const t = await two('element')
        const { s, here } = t
        const nameOf = async (key: string) => `library:/${(await t.one(key, here))?.name}`
        const key = await s.item('element', origin, here)
        const holder = s.fresh('Menus')
        await s.ok('POST', '/element/folder', { name: holder, parent: null })
        await t.command('content', 'update', await nameOf(key), '--set', 'title=Updated')
        expect((await t.one(key, here))?.title).toBe('Updated')
        const at = await nameOf(key)
        await t.command('content', 'move', at, '--to', `library:/${holder}`)
        const gone = await s.item('element', origin, here)
        await t.command('content', 'delete', await nameOf(gone))
        await s.publish(here)
        expect(await t.one(gone)).toBeUndefined()
        expect((await t.one(key))?.title).toBe('Updated')
        expect((await t.one(key))?.parent).not.toBeNull()
      }, 60_000)

      test(`a second update keeps what the first changed, on ${origin}`, async () => {
        const library = await two('element')
        const { s, here } = library
        const promo = await s.item('element', origin, here)
        const at = async () => `library:/${(await library.one(promo, here))?.name}`
        await library.command('content', 'update', await at(), '--set', 'title=First')
        const name = s.fresh('Second')
        await library.command('content', 'update', await at(), '--name', name)
        expect(await library.one(promo, here)).toMatchObject({ name, title: 'First' })

        // `media update` takes no `--workspace` with `--profile`, saying so.
        if (start === hosted) return
        const media = await two('media')
        const { key: image } = await pictureOf(s, origin, media.here)
        await media.command('media', 'update', image, '--alt', 'A red door')
        await media.command('media', 'update', image, '--name', name)
        expect(await media.one(image, media.here)).toMatchObject({ name })
        const { values } = await s.read<{ values: Array<{ value: unknown }> }>(
          `/media/${image}`,
          media.here,
        )
        expect(values.map((v) => v.value)).toContain('A red door')
      }, 60_000)

      // Both refuse `--workspace` with `--profile`, saying so (below).
      if (start === hosted) continue
      test(`content rollback, on ${origin}`, async () => {
        const t = await two('document')
        const { s, here } = t
        const key = await s.item('document', origin, here, null, 'Rolled')
        const title = (await t.one(key, here))?.title
        await s.change('document', key, 'Then', here)
        await t.command('content', 'rollback', key, 'previous')
        expect((await t.one(key, here))?.title).toBe(title)
      }, 60_000)

      test(`media folder new, update, access set and rollback, on ${origin}`, async () => {
        const t = await two('media')
        const { s, here } = t
        const key = await s.item('media', origin, here)
        const parent = (await t.one(key, here))?.name as string
        const name = s.fresh('Under')
        await t.command('media', 'folder', 'new', `/${parent}/${name}`)
        const under = (await t.look(here)).filter((i) => i.parent === key)
        expect(under.map((i) => i.name)).toEqual([name])
        const next = s.fresh('Named')
        await t.command('media', 'update', key, '--name', next)
        expect((await t.one(key, here))?.name).toBe(next)
        await t.command('media', 'rollback', key, 'previous')
        expect((await t.one(key, here))?.name).toBe(parent)
        await s.send('POST', '/member-group', { name: 'Staff' })
        await t.command('media', 'access', 'set', key, '--group', 'Staff', '--read')
        const access = await s.read(`${BACKOFFICE}/crombolo/api/media-access/${key}`, here)
        expect(JSON.stringify(access)).toContain('Staff')
        const was = await t.look(here)
        await s.publish(here)
        expect(await t.look()).toEqual(was)
      }, 60_000)
    }

    // The last on its site: Main is as this leaves it.
    const last = () =>
      test('where Main takes changes only from a workspace, it takes the Library’s folders', async () => {
        const { s } = way
        const folder = async (name: string) =>
          s.keyOf(await s.ok('POST', '/element/folder', { name, parent: null }))
        const [holding] = [await folder('Holding'), await folder('Empty'), await folder('Old')]
        const item = await s.make('element', 'Kept', holding)
        way.workspaceOnly()
        const ok = async (...args: string[]) => {
          const done = await way.run(args)
          expect(done.code, `${args.join(' ')}: ${done.err}${done.out}`).toBe(0)
        }
        const refused = async (says: string, ...args: string[]) => {
          const done = await way.run(args)
          expect(done.code, done.out).not.toBe(0)
          expect(done.err + done.out).toContain(says)
        }
        await ok('content', 'update', 'library:/Old', '--name', 'Older')
        await ok('content', 'move', 'library:/Empty', '--to', 'library:/Older')
        await ok('content', 'delete', 'library:/Older/Empty')
        await refused('This folder has items in it', 'content', 'delete', 'library:/Holding')
        await refused(MAIN_ONLY, 'content', 'delete', 'library:/Holding/Kept')
        await refused(
          ...([MAIN_ONLY, 'content', 'copy', 'library:/Holding/Kept', '--to'] as const),
          'library:/Older',
        )
        expect(await s.status(`/element/${item}`)).toBe(200)
      }, 60_000)

    if (start === hosted)
      test('is refused where a command has it for a site’s folder alone', async () => {
        const { s } = way
        const here = await s.opened()
        const page = await s.item('document', 'made', here)
        for (const args of [
          ['content', 'rollback', page, 'previous'],
          ['media', 'folder', 'new', '/New'],
          ['media', 'update', page, '--name', 'New'],
        ]) {
          const done = await way.run([...args, '--workspace', here])
          expect(done.code).toBe(2)
          expect(done.err).toContain('--workspace is for this site')
        }
      })
    last()
  })

describe('--workspace on the commands that write the site’s files', () => {
  let way: Way
  beforeAll(async () => {
    way = await folder()
  }, 60_000)
  afterAll(() => way.close())

  test('makes a type, a form, a stylesheet and a component there, and takes a form away', async () => {
    const { s } = way
    const here = await s.opened()
    const at = ['--workspace', here]
    const files = [
      ['types', 'new', 'content-type', 'article', '--at-root'],
      ['forms', 'new', 'sales', '--type', 'contactUsAnswers'],
      ['forms', 'remove', 'contactUs'],
      ['assets', 'new', 'stylesheet', 'more.css'],
      ['components', 'new', 'shared/card'],
    ]
    for (const args of files) {
      const done = await way.run([...args, ...at])
      expect(done.code, `${args.join(' ')}: ${done.err}${done.out}`).toBe(0)
    }
    const there = (path: string) => existsSync(join(s.root, path))
    const made = [
      'components/content-types/article.type.ts',
      'components/forms/sales.tsx',
      'css/more.css',
      'components/shared/card.tsx',
    ]
    expect(made.filter(there)).toEqual([])
    expect(there('components/forms/contactUs.tsx')).toBe(true)
    await s.publish(here)
    expect(made.filter((path) => !there(path))).toEqual([])
    expect(there('components/forms/contactUs.tsx')).toBe(false)
  }, 60_000)
  test('takes away a form made there, leaving nothing of it', async () => {
    const { s } = way
    const here = await s.opened()
    for (const args of [
      ['forms', 'new', 'spare', '--type', 'contactUsAnswers'],
      ['forms', 'remove', 'spare'],
    ]) {
      const done = await way.run([...args, '--workspace', here])
      expect(done.code, `${args.join(' ')}: ${done.err}${done.out}`).toBe(0)
    }
    const { changes } = await s.read<{ changes: Array<{ path: string }> }>(
      `${WORKSPACES}/${here}/files`,
    )
    expect(changes).toEqual([])
  }, 60_000)
})

describe('a value for a field Main removed since', () => {
  for (const [where, start] of WAYS)
    test(`${where}, it is shown, and asked about at the publish`, async () => {
      // A site of its own: a publish from the command line leaves the served one behind.
      const way = await start()
      const { s } = way
      const type = await makeType(s, PAGE, undefined, {
        properties: [property('extra', 'Extra')],
      })
      const whole = await s.read<Record<string, unknown>>(`/document-type/${type}`)
      const here = await s.opened()
      const values = [{ alias: 'extra', culture: null, segment: null, value: 'Typed there' }]
      await s.ok(
        'POST',
        '/document',
        { ...s.body('document', s.fresh('Page')), documentType: { id: type }, values },
        here,
      )
      await s.ok('PUT', `/document-type/${type}`, { ...whole, properties: [] })
      await makeData(s, here)
      const diff = await way.run(['workspace', 'diff', here, '-o', 'json'])
      expect(diff.code, diff.err).toBe(0)
      expect(diff.out).toContain('Typed there')
      const publish = ['workspace', 'publish', here, '--yes']
      const asked = await way.run(publish)
      expect(asked.code).not.toBe(0)
      expect(asked.err + asked.out).toContain('extra was removed from its type in Main')
      const done = await way.run([...publish, '--accept-lossy', 'value-on-removed-property'])
      expect(done.code, done.err + done.out).toBe(0)
      await way.close()
    }, 60_000)
})
