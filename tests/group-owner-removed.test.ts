/**
 * Story 1255: a group that another group's file names as its owner. Removing it left files the
 * next sync could not follow, so the site did not start on its next change to its definitions.
 */
import { afterEach, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { UserGroupRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { cli, type LocalSite, localSite, serveSite, withSiteDb } from './support/local-site.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const sites: LocalSite[] = []
afterEach(() => {
  for (const site of sites.splice(0)) rmSync(site.dir, { recursive: true, force: true })
})

const owned = (
  owners: string,
) => `import { ${owners ? `${owners}, ` : ''}userGroup } from '@crombolo/crombolo/schema'

export const owned = userGroup({
  name: 'Owned',
  sections: ['site'],
  permissions: ['Umb.Document.Read'],
  languages: 'all',
  get owners() {
    return [${owners}]
  },
})
`
const OWNED = 'schema/user-groups/owned.ts'

function site() {
  const here = localSite('group-owner')
  sites.push(here)
  writeFiles(here.dir, { [OWNED]: owned('writer') })
  const run = (...args: string[]) => cli(here, args)
  const synced = run('types', 'sync')
  expect(synced.code, synced.err).toBe(0)
  /** The site started again on definitions of a new version, as after a deploy. */
  let version = 1
  const start = async () => {
    version++
    writeFiles(here.dir, { 'schema/schema.ts': schemaTs(`${version}.0.0`) })
    writeFiles(here.dir, {
      [`schema/member-types/reader${version}.type.ts`]: `import { memberType } from '@crombolo/crombolo/schema'\n\nexport const reader${version} = memberType({\n  name: 'Reader ${version}',\n})\n`,
    })
    const h = await serveSite(here, { development: false })
    await h.db.close()
  }
  return { here, run, start }
}

test('a group another group’s file names as owner is not removed, and the site starts after', async () => {
  const s = site()
  await s.start()
  // As `users groups export writer` writes it, which refused a starter group before 1255.
  writeFiles(s.here.dir, {
    'schema/user-groups/writer.ts': owned('')
      .replace('owned =', 'writer =')
      .replace("'Owned'", "'Writers'"),
  })
  expect(s.run('types', 'sync').code).toBe(0)
  const removed = s.run('users', 'groups', 'remove', 'writer')
  await s.start()
  expect(removed.code, removed.out).toBe(ERROR_KINDS.refused.exitCode)
  expect(removed.err).toContain('"writer" owns "owned"')
  expect(removed.err).toContain('users groups update owned --remove-owner writer')
}, 120_000)

test('a site stopped by it says why, and starts once the file no longer names the owner', async () => {
  const s = site()
  await withSiteDb(s.here, async (db) => {
    const groups = new UserGroupRepository(db)
    await groups.delete((await groups.byAlias('writer'))?.key as string)
  })
  await expect(s.start()).rejects.toThrow(
    'schema sync refused: The user group "owned" names an owner the site does not have: writer.',
  )
  writeFiles(s.here.dir, { [OWNED]: owned('') })
  await s.start()
}, 120_000)
