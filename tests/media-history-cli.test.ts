/**
 * Story 846 from the command line: a media item's versions listed, compared, restored and
 * deleted, and what earlier files take, in a site folder and with --profile.
 */

import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { type LocalSite, localSite, serveSite } from './support/local-site.ts'
import { brochureTs, DE, EN, picture } from './support/media-languages.ts'
import { movingSite } from './support/media-moves.ts'
import { cliLive, commandBesideLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

type Run = { code: number | null; out: string; err: string }
type Go = (args: string[]) => Run | Promise<Run>
interface History {
  page: { key: string }
  versions: Array<{
    id: string
    draft: boolean
    changes: Array<{ name: string; culture: string | null }>
    files: Array<{ culture: string | null; src: string; name: string; kept: boolean }>
  }>
}
const { confirmation_required, not_found, refused } = ERROR_KINDS

const json = async <T>(run: Go, ...args: string[]): Promise<T> => {
  const done = await run([...args, '-o', 'json'])
  expect(done.code, done.err).toBe(0)
  return JSON.parse(done.out) as T
}

/** The same commands, with the same answers, here and on a hosted site. */
async function story(run: Go, file: (src: string) => string, ref: string) {
  const history = await json<History>(run, 'media', 'history', ref)
  expect(history.versions.map((v) => [v.draft, v.files.map((f) => [f.name, f.kept])])).toEqual([
    [
      true,
      [
        ['new.png', true],
        ['de.png', true],
      ],
    ],
    [
      false,
      [
        ['old.png', true],
        ['de.png', true],
      ],
    ],
  ])
  expect(history.versions[0]?.changes).toContainEqual(
    expect.objectContaining({ name: 'File', culture: EN }),
  )
  const old = history.versions[1]?.files[0]?.src as string
  const now = history.versions[0]?.files[0]?.src as string
  const first = history.versions[1]?.id as string
  expect((await run(['media', 'history', ref, '--culture', DE])).out).not.toContain('old.png')

  const compared = await json<{ rows: Array<{ name: string; from: unknown; to: unknown }> }>(
    run,
    'media',
    'history',
    'compare',
    ref,
    'previous',
  )
  expect(compared.rows).toEqual([
    expect.objectContaining({
      name: 'File',
      culture: EN,
      from: { src: old, name: 'old.png', kept: true },
    }),
  ])

  const size = Bun.file(file(old)).size
  expect(await json<unknown>(run, 'media', 'storage')).toEqual({
    earlier: { files: 1, bytes: size },
  })

  const dry = await json<{ changed: boolean; cultures: string[] }>(
    run,
    'media',
    'rollback',
    ref,
    'previous',
    '--dry-run',
  )
  expect(dry).toMatchObject({ changed: false, cultures: [EN] })
  expect((await json<History>(run, 'media', 'history', ref)).versions).toHaveLength(2)
  expect(await json<unknown>(run, 'media', 'rollback', ref, first, '--culture', EN)).toMatchObject({
    version: first,
    cultures: [EN],
    notRestored: [],
    changed: true,
  })
  const after = await json<History>(run, 'media', 'history', ref)
  expect(after.versions[0]?.files[0]?.src).toBe(old)

  // The version whose file nothing else has, deleted for good.
  const middle = after.versions[1]?.id as string
  const unasked = await run(['media', 'history', 'delete', ref, middle])
  expect([unasked.code, unasked.err.includes('new.png')]).toEqual([
    confirmation_required.exitCode,
    true,
  ])
  expect(
    await json<unknown>(run, 'media', 'history', 'delete', ref, middle, '--dry-run'),
  ).toMatchObject({ files: [now], changed: false })
  expect(existsSync(file(now))).toBe(true)
  expect(
    await json<unknown>(run, 'media', 'history', 'delete', ref, middle, '--yes'),
  ).toMatchObject({ version: middle, files: [now], changed: true })
  expect([existsSync(file(now)), existsSync(file(old))]).toEqual([false, true])
  expect(await json<unknown>(run, 'media', 'storage')).toEqual({ earlier: { files: 0, bytes: 0 } })
  for (const [args, kind] of [
    [['media', 'history', 'delete', ref, middle, '--yes'], not_found],
    [['media', 'history', 'delete', ref, after.versions[0]?.id as string, '--yes'], refused],
    [['media', 'rollback', ref, '999999'], not_found],
    [['media', 'history', '/Nothing'], not_found],
  ] as const) {
    const done = await run([...args])
    expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(kind.exitCode)
  }
}

describe('in a site folder', () => {
  let here: LocalSite
  const run = (args: string[]) => cliLive(here, args)
  beforeAll(async () => {
    here = localSite('media-history-cli')
    writeFiles(here.dir, {
      'components/media-types/brochure.type.ts': brochureTs({ varies: true }),
    })
    await (await bootstrapDatabase(here.config)).db.close()
    const h = await serveSite(here, {}, {}, { eachPublished: true })
    try {
      const made = await h.post(`${V1}/language`, {
        isoCode: DE,
        name: 'German',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      })
      expect(made.status).toBe(201)
      const file = async (culture: string, name: string) => {
        const id = crypto.randomUUID()
        const form = new FormData()
        form.set('Id', id)
        form.set('File', new File([picture(name.length * 3, 9)], name))
        await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
        return {
          alias: 'umbracoFile',
          culture,
          segment: null,
          value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
        }
      }
      const type = await new ContentTypeRepository(h.server.db, { kind: 'media' }).byAlias(
        'brochure',
      )
      const item = await h.post(`${V1}/media`, {
        mediaType: { id: type?.key },
        parent: null,
        values: [await file(EN, 'old.png'), await file(DE, 'de.png')],
        variants: [
          { culture: EN, segment: null, name: 'Hours' },
          { culture: DE, segment: null, name: 'Zeiten' },
        ],
      })
      expect(item.status, await item.clone().text()).toBe(201)
    } finally {
      await h.db.close()
    }
  })
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('listed, compared, restored and deleted, with what earlier files take', async () => {
    const file = join(here.dir, 'new.png')
    writeFileSync(file, picture(40, 9))
    const updated = run(['media', 'update', '/Hours', '--file', file])
    expect(updated.code, updated.err).toBe(0)
    await story(
      run,
      (src) => join(here.config.mediaDir, ...src.replace('/media/', '').split('/')),
      '/Hours',
    )
  })
})

describe('on a hosted site, with --profile', () => {
  const cleanup: Array<() => Promise<void> | void> = []
  afterEach(async () => {
    while (cleanup.length > 0) await cleanup.pop()?.()
  })
  const profile = (origin: string, token: string): Go => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'media-history-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "${origin}"\n`)
    return (args) =>
      commandBesideLive([...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
  }
  async function hosted() {
    const s = await movingSite({ varies: true })
    cleanup.push(() => s.close())
    const listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const made = await s.h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'media' })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    const { token } = (await made.json()) as { token: string }
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'old.png', { body: picture(20, 9) }),
      await s.file(DE, 'de.png'),
    ])
    await s.save(key, { [EN]: 'Hours' }, [await s.file(EN, 'new.png', { body: picture(30, 9) })])
    return { s, key, run: profile(`http://localhost:${listening.port}`, token) }
  }

  test('listed, compared, restored and deleted, with what earlier files take', async () => {
    const { s, run } = await hosted()
    await story(
      run,
      (src) => join(s.root, 'media', ...src.replace('/media/', '').split('/')),
      '/Hours',
    )
    const elsewhere = await run(['media', 'history', '/Hours', '--workspace', 'Spring'])
    expect(elsewhere.code).toBe(not_found.exitCode)
  })

  test('a site from before media had a history is told apart, and is not asked', async () => {
    const asked: string[] = []
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request) => {
        const { pathname, origin } = new URL(request.url)
        asked.push(pathname)
        return pathname === '/.well-known/crombolo-remote'
          ? Response.json({
              protocol: 'crombolo-remote',
              versions: ['1'],
              name: 'Old',
              api: `${origin}/crombolo/remote/v1`,
              auth: { clientId: 'crombolo-cli' },
              capabilities: ['media-library'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : Response.json({})
      },
    })
    cleanup.push(() => old.stop(true))
    const run = profile(`http://localhost:${old.port}`, 'a-token')
    for (const args of [
      ['media', 'history', '/Hours'],
      ['media', 'rollback', '/Hours', 'previous'],
      ['media', 'storage'],
    ]) {
      const done = await run(args)
      expect([done.code, done.err.includes('needs a newer crombolo')], done.err).toEqual([
        refused.exitCode,
        true,
      ])
    }
    expect(asked.filter((each) => each.includes('media-'))).toEqual([])
  })
})
