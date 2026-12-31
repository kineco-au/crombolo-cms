/**
 * Story 1139 from the command line, in a site's folder and on a hosted one: `site revert` asks of
 * the files changed since the import by name, and takes the answers with `--resolve`.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliTokenPermissions, RemotePermissions } from '@crombolo/core'
import { currentSchemaState } from '@crombolo/data'
import { extractTarball, installBundleContent } from '@crombolo/server'
import type { Ran } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { replacedDirectly } from './support/direct-import.ts'
import { hostedContent } from './support/hosted-content.ts'
import { type Cleanup, folderSite } from './support/one-language-sites.ts'
import { otherSite } from './support/replaced-site.ts'
import { writeFiles } from './support/schema-files.ts'
import { BULLETIN, bulletinLive } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** A name with an equals sign, which the answer's own comes after. */
const ODD = 'components/a=b.tsx'
const BROUGHT = 'components/content-types/article.tsx'
const FILES = { [ODD]: 'export default () => <p>before</p>\n' }

interface Way {
  dir: string
  run: string
  revert(...args: string[]): Promise<Ran>
}

async function inFolder(): Promise<Way> {
  const { file } = await otherSite(cleanup)
  const place = await folderSite(cleanup, {}, false)
  const { dir, config } = place.here
  writeFiles(dir, FILES)
  const run = await place.inDb((db) => replacedDirectly(db, config, file))
  return { dir, run, revert: (...args) => place.run('admin', 'site', 'revert', run, ...args) }
}

async function hosted(): Promise<Way> {
  const { file, key } = await otherSite(cleanup)
  const site = await hostedContent(
    { development: false, trustedKeys: [{ name: 'Other', publicKey: key }] },
    { access: 'all', files: { ...BULLETIN, ...FILES } },
  )
  cleanup.push(site.close)
  const { config } = site.h.server
  await bulletinLive(site.db, config, false)
  const deployer = await site.person('deployers', {
    permissions: [
      CliTokenPermissions.Create,
      RemotePermissions.Pull,
      RemotePermissions.Push,
      RemotePermissions.ApplyTypes,
      RemotePermissions.InstallCode,
    ],
  })
  const bundle = file.replace(/\.tgz$/, '-unpacked')
  mkdirSync(bundle)
  await extractTarball(file, bundle)
  const done = await installBundleContent(site.db, config, {
    ...{ installTemplates: true, replace: 'replace', backupTaken: true, bundle },
  })
  expect(done.problems).toEqual([])
  const { version, revision } = await currentSchemaState(site.db)
  Object.assign(site.h.server.schema.nodeState, { version, revision })
  const run = done.runId as string
  return {
    dir: site.root,
    run,
    revert: (...args) => site.runAs(deployer, 'site', 'revert', run, ...args),
  }
}

for (const [name, open] of [
  ['in a site’s folder', inFolder],
  ['on a hosted site', hosted],
] as const)
  describe(`site revert and files changed since, ${name} (${dialectUnderTest}, story 1139)`, () => {
    test('they are asked about by name, and answered by path', async () => {
      const way = await open()
      const read = (path: string) =>
        existsSync(join(way.dir, path)) ? readFileSync(join(way.dir, path), 'utf8') : null
      expect([read(ODD), read(BROUGHT) === null]).toEqual([null, false])
      writeFiles(way.dir, { [ODD]: 'made since\n', [BROUGHT]: 'mine\n' })

      const refused = await way.revert()
      const said = `${refused.out}${refused.err}`
      expect(refused.code, said).not.toBe(0)
      expect(said).toContain(`"${ODD}" was changed since the import`)
      expect(said).toContain(`"${BROUGHT}" came with the import and was changed since`)
      expect(said).toContain('--resolve <path>=skip')
      expect([read(ODD), read(BROUGHT)]).toEqual(['made since\n', 'mine\n'])

      const done = await way.revert('--resolve', `${ODD}=discard`, '--resolve', `${BROUGHT}=skip`)
      expect(done.code, `${done.out}${done.err}`).toBe(0)
      expect(done.out).toContain(`left     ${BROUGHT}`)
      expect([read(ODD), read(BROUGHT)]).toEqual([FILES[ODD] as string, 'mine\n'])
    })
  })
