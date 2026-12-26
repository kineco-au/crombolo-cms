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
import {
  type ContentKind,
  type OperationsSite,
  ORIGINS,
  operationsSite,
  type Seen,
  WORKSPACES,
} from './support/workspace-operations.ts'

interface Way {
  s: OperationsSite
  run(args: readonly string[]): Promise<{ code: number | null; out: string; err: string }>
  close(): Promise<void>
}

async function folder(): Promise<Way> {
  const here = localSite('workspace-operations-cli')
  const s = await operationsSite({ folder: here })
  await keepSignIn(here, await sessionFor(here, ADMIN.username))
  return {
    s,
    run: async (args) => cli(here, [...args], { CROMBOLO_WORKSPACES: 'true' }),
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
    async close() {
      await listening.stop(true)
      await s.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

for (const [where, start] of [
  ['in a site’s folder', folder],
  ['on a hosted site, with --profile', hosted],
] as const)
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
