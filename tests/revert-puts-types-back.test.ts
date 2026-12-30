/**
 * Story 1041: undoing a replace takes pages out of the recycle bin before the types they are of are
 * back. It goes through where the undo puts those back too, and is refused before anything where not.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { CliTokenPermissions, ObjectTypes, RemotePermissions } from '@crombolo/core'
import { currentSchemaState, type Db, Locks, TransferRunRepository } from '@crombolo/data'
import { type CromboloConfig, extractTarball, installBundleContent } from '@crombolo/server'
import { revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { hostedContent } from './support/hosted-content.ts'
import { type Cleanup, folderSite } from './support/one-language-sites.ts'
import { otherSite, shelved, siteOf } from './support/replaced-site.ts'
import { BULLETIN, bulletinLive } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const GONE = /"Bulletin[^"]*" can’t be restored, because its type "Bulletin" has been deleted/

interface Way {
  dir: string
  config: CromboloConfig
  inDb<T>(work: (db: Db) => Promise<T>): Promise<T>
  replace(file: string): Promise<string>
  /** The run that undid it, or what it was refused with. */
  revert(run: string): Promise<{ run?: string; refused?: string }>
}

/** `crombolo site import --replace` and `crombolo site revert` in the site's folder. */
async function commandLine(_trusted: string): Promise<Way> {
  const place = await folderSite(cleanup, {}, false)
  await place.inDb(shelved)
  return {
    dir: place.here.dir,
    config: place.here.config,
    inDb: place.inDb,
    async replace(file) {
      const done = await place.run('admin', 'site', 'import', file, '--replace', '-o', 'json')
      expect(done.code, done.err).toBe(0)
      const said = JSON.parse(done.out)
      return (said.data ?? said).runId
    },
    async revert(run) {
      const done = await place.run('admin', 'site', 'revert', run, '-o', 'json')
      if (done.code !== 0) return { refused: `${done.out}${done.err}`.replaceAll('\\"', '"') }
      const said = JSON.parse(done.out)
      return { run: (said.data ?? said).runId }
    },
  }
}

/** The route `crombolo site revert --profile` asks, on a site that is not in development. */
async function hosted(trusted: string, also: Record<string, string> = {}): Promise<Way> {
  const site = await hostedContent(
    { development: false, trustedKeys: [{ name: 'Other', publicKey: trusted }] },
    { access: 'all', files: { ...BULLETIN, ...also } },
  )
  cleanup.push(site.close)
  const { config } = site.h.server
  await bulletinLive(site.db, config, false)
  await shelved(site.db)
  // Only someone told so may change its code, an administrator not either.
  const deployer = await site.person('deployers', {
    permissions: [
      CliTokenPermissions.Create,
      RemotePermissions.Pull,
      RemotePermissions.Push,
      RemotePermissions.ApplyTypes,
      RemotePermissions.InstallCode,
    ],
  })
  return {
    dir: site.root,
    config,
    inDb: (work) => work(site.db),
    async replace(file) {
      // As the route a file is pushed to does.
      const dir = file.replace(/\.tgz$/, '-unpacked')
      mkdirSync(dir)
      await extractTarball(file, dir)
      const done = await installBundleContent(site.db, config, {
        installTemplates: true,
        bundle: dir,
        replace: 'replace',
        backupTaken: true,
      })
      expect(done.problems).toEqual([])
      // The server moves on to the new definitions, as it does after a push.
      const { version, revision } = await currentSchemaState(site.db)
      Object.assign(site.h.server.schema.nodeState, { version, revision })
      return done.runId as string
    },
    async revert(run) {
      const answer = await site.ask('POST', `runs/${run}/revert`, {}, deployer)
      const text = await answer.text()
      if (answer.status === 409) return { refused: JSON.parse(text).items?.join('\n') ?? text }
      expect(answer.status, text).toBe(200)
      return { run: JSON.parse(text).runId }
    },
  }
}

const ways = [
  ['the command line', commandLine],
  ['the hosted route', hosted],
] as const

describe(`undoing a replace that removed types (${dialectUnderTest})`, () => {
  for (const [name, open] of ways) {
    for (const version of ['1.0.0', '2.0.0'])
      test(`${name}: undone, done again and undone, the file at ${version}`, async () => {
        const { file, key } = await otherSite(cleanup, version)
        const way = await open(key)
        const before = await siteOf(way)
        expect(before.types).toContain('bulletin')
        const replaced = await way.replace(file)
        const after = await siteOf(way)
        expect(after.types).toEqual(expect.arrayContaining(['article']))
        expect(after.types).not.toContain('bulletin')

        let last = replaced
        for (const there of [before, after, before]) {
          const done = await way.revert(last)
          expect(done.refused).toBeUndefined()
          last = done.run as string
          const now = await siteOf(way)
          expect(now).toEqual(there)
          expect(now.typeless).toEqual([])
        }
      })

    test(`${name}: refused, with nothing changed, where a type stays gone`, async () => {
      const { file, key } = await otherSite(cleanup)
      const way = await open(key)
      const replaced = await way.replace(file)
      const kept = join(way.dir, '.crombolo', 'transfer', replaced)
      const type = join(kept, 'previous', 'components', 'content-types', 'bulletin.type.ts')
      expect(existsSync(type)).toBe(true)
      rmSync(type)
      const before = [await siteOf(way), readdirSync(kept), readFileSync(join(kept, 'swap.json'))]
      const { refused, run } = await way.revert(replaced)
      expect(run).toBeUndefined()
      expect(refused).toMatch(GONE)
      // The Library item's type comes back, so it isn't in the way.
      expect(refused).not.toContain('Offer')
      expect(refused).not.toContain('Shelf')
      expect([await siteOf(way), readdirSync(kept), readFileSync(join(kept, 'swap.json'))]).toEqual(
        before,
      )
    })
  }

  test('the command line leaves in the bin what it is told to, and puts back the rest', async () => {
    const { file } = await otherSite(cleanup)
    const place = await folderSite(cleanup, {}, false)
    await place.inDb(shelved)
    const way = { dir: place.here.dir, inDb: place.inDb }
    const done = await place.run('admin', 'site', 'import', file, '--replace', '-o', 'json')
    expect(done.code, done.err).toBe(0)
    const said = JSON.parse(done.out)
    const run = (said.data ?? said).runId as string
    rmSync(
      join(
        way.dir,
        '.crombolo/transfer',
        run,
        'previous/components/content-types/bulletin.type.ts',
      ),
    )
    const key = await place.inDb(async (db) => {
      const row = await db.q
        .selectFrom('node')
        .select('unique_id')
        .where('text', 'like', 'Bulletin%')
        .where('node_object_type', '=', ObjectTypes.Document)
        .executeTakeFirstOrThrow()
      return String(row.unique_id)
    })
    const back = await place.run('admin', 'site', 'revert', run, '--resolve', `${key}=skip`)
    expect(back.code, back.err).toBe(0)
    const now = await siteOf(way)
    expect(now.here.map(([text]) => text)).toEqual(['Offer', 'Shelf'])
    expect(now.typeless).toEqual([])
  })

  test('undone without its files, it is refused with nothing changed', async () => {
    const { file, key } = await otherSite(cleanup)
    const way = await hosted(key)
    const replaced = await way.replace(file)
    const before = await siteOf(way)
    const alone = await way.inDb((db) => revertRun(db, replaced, { nodeId: 'test' }))
    expect(alone.runId).toBeUndefined()
    const found = alone.check.outstanding.map(({ code, message }) => `${code}: ${message}`)
    // The folder answers for what is in it.
    expect(found.toSorted()).toEqual([
      expect.stringMatching(
        /^type-gone: "Bulletin[^"]*" can’t be restored, because its type "Bulletin"/,
      ),
      expect.stringMatching(
        /^type-gone: "Shelf" can’t be restored, because "Offer" in it is of the type "Highlight"/,
      ),
    ])
    expect(await siteOf(way)).toEqual(before)
  })
})

test(`an undo that puts types back and a clean-up of media, neither holding what the other waits for (${dialectUnderTest})`, async () => {
  const { file, key } = await otherSite(cleanup, '2.0.0')
  // The file's article has a title of another kind, so taking the types back writes items again.
  const way = await hosted(key, {
    'components/data-types/headline.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
export const headline = dataType({ name: 'Headline', editor: 'Umbraco.TextBox' })
`,
    'components/content-types/article.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { headline } from '../../components/data-types/headline.type.ts'
export const article = pageType({ name: 'Article', allowAtRoot: true, properties: { title: { type: headline, name: 'Title' } } })
`,
  })
  const replaced = await way.replace(file)
  await way.inDb(async (db) => {
    const undoing = Promise.withResolvers<void>()
    const mediaHeld = Promise.withResolvers<void>()
    // As the hourly clean-up of files that no save named takes them.
    const cleanUp = undoing.promise.then(() =>
      db.locks.withLock(Locks.MediaTree, () => {
        mediaHeld.resolve()
        return db.locks.withLock(Locks.ContentTree, async () => 'cleaned')
      }),
    )
    const { start } = TransferRunRepository.prototype
    TransferRunRepository.prototype.start = async function (...given) {
      undoing.resolve()
      await Promise.race([mediaHeld.promise, Bun.sleep(1_000)])
      return start.apply(this, given)
    }
    try {
      const ended = await Promise.allSettled([way.revert(replaced), cleanUp])
      expect(
        ended.map((one) => (one.status === 'fulfilled' ? 'done' : String(one.reason))),
      ).toEqual(['done', 'done'])
    } finally {
      TransferRunRepository.prototype.start = start
    }
  })
})
