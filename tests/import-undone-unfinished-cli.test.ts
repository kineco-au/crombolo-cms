/**
 * Story 1322 from the command line, in a site's folder and on a hosted one: an import cut short and
 * undone is named by `health` no longer, and undoing that says what of it never went in.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { CliTokenPermissions, RemotePermissions } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import type { CromboloConfig } from '@crombolo/server'
import { finishImports } from '../packages/server/src/import-finish.ts'
import type { Ran } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { hostedContent } from './support/hosted-content.ts'
import {
  ALL_IN,
  broughtPartway,
  bundleOfNow,
  filesOf,
  NONE_IN,
  OURS,
} from './support/import-cut-short.ts'
import { type Cleanup, folderSite } from './support/one-language-sites.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

interface Way {
  dir: string
  config: CromboloConfig
  inDb<T>(work: (db: Db) => Promise<T>): Promise<T>
  run(...args: string[]): Promise<Ran>
}

async function inFolder(): Promise<Way> {
  const { here, run, inDb } = await folderSite(cleanup, {}, false)
  writeFiles(here.dir, OURS)
  return { dir: here.dir, config: here.config, inDb, run: (...args) => run('admin', ...args) }
}

async function hosted(): Promise<Way> {
  const site = await hostedContent({ development: false }, { access: 'all', files: OURS })
  cleanup.push(site.close)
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
    config: site.h.server.config,
    inDb: (work) => work(site.db),
    run: (...args) => site.runAs(deployer, ...args),
  }
}

for (const [name, open, local] of [
  ['in a site’s folder', inFolder, true],
  ['on a hosted site', hosted, false],
] as const)
  describe(`an import cut short and undone, ${name} (${dialectUnderTest}, story 1322)`, () => {
    test('site revert ends it, and undoing that says its files never went in', async () => {
      const way = await open()
      const run = await way.inDb(async (db) => {
        const { bundle, gone } = await bundleOfNow(db)
        cleanup.push(gone)
        return broughtPartway(db, way.config, bundle)
      })
      const named = async () => (await way.run('health')).out.includes(run)
      if (local) expect(await named()).toBe(true)

      const undone = await way.run('site', 'revert', run, '--force')
      expect(undone.code, `${undone.out}${undone.err}`).toBe(0)
      if (local) expect(await named()).toBe(false)
      expect(await way.inDb((db) => finishImports(db, way.config))).toEqual([])
      expect(filesOf(way.dir)).toEqual(NONE_IN)

      const by = /as run (\S+?)\./.exec(undone.out)?.[1] as string
      const again = await way.run('site', 'revert', by, '--force')
      expect(again.code, `${again.out}${again.err}`).toBe(0)
      expect(again.out).toContain(
        `Not all files of the import ${run} went in before it was reverted.`,
      )
      expect(filesOf(way.dir)).toEqual(NONE_IN)
      expect(filesOf(way.dir)).not.toEqual(ALL_IN)
    })
  })
