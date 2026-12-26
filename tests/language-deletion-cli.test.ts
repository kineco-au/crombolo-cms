/**
 * Story 839: `crombolo languages remove` with a language in use, in a site's folder, whose files
 * name it too, and on a hosted site with --profile.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliTokenPermissions } from '@crombolo/core'
import { type LanguageUse, UserGroupRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { FR, type MediaLanguageSite, mediaLanguageSite } from './support/media-languages.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

interface Answer {
  type: string
  changed: boolean
  use: LanguageUse | null
  heldBy: unknown[]
}

describe('in a site’s folder', () => {
  let site: LocalSite
  const run = (...args: string[]) => cli(site, ['languages', 'remove', FR, ...args])
  const read = (path: string) => readFileSync(join(site.dir, path), 'utf8')

  beforeAll(() => {
    site = localSite('language-deletion-cli')
    writeFiles(site.dir, {
      'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French (France)' })
`,
      'schema/user-groups/both.ts': `import { userGroup } from '@crombolo/crombolo/schema'
import { enUS, frFR } from '../languages.ts'

export const both = userGroup({
  name: 'Both',
  sections: ['content'],
  permissions: ['Umb.Document.Read'],
  languages: [enUS, frFR],
})
`,
      'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
      'components/content-types/contentPage.tsx': 'export default () => <main />\n',
      'content/pages/home.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  name: { 'en-US': 'Home', 'fr-FR': 'Accueil' },
  values: { 'en-US': { title: 'Welcome' }, 'fr-FR': { title: 'Bienvenue' } },
})
`,
    })
    const declared = `import { siteDomains } from '@crombolo/crombolo/schema'
import { enUS, frFR } from './schema/languages.ts'

export const domains = siteDomains([
  { node: '/', host: 'example.com', culture: enUS },
  { node: '/', host: 'example.fr', culture: frFR },
])
`
    writeFileSync(join(site.dir, 'domains.ts'), declared)
    for (const args of [
      ['types', 'sync'],
      ['site', 'apply'],
    ]) {
      const done = cli(site, args)
      expect(done.code, done.out + done.err).toBe(0)
    }
  })
  afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

  test('says what goes, changes nothing until it is accepted, then the files lose it too', () => {
    const dry = run('--dry-run', '-o', 'json')
    expect(dry.code, dry.err).toBe(0)
    expect(JSON.parse(dry.out) as Answer).toMatchObject({
      type: FR,
      changed: false,
      use: { pages: 1, pagesLive: 0, groups: ['Both'], takenDown: [], leftWithout: [] },
      heldBy: [],
    })
    const asked = run()
    expect(asked.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(asked.out + asked.err).toContain('Pages in French: 1, 0 live')
    expect(asked.err).toContain('--accept deleted')
    expect(read('schema/languages.ts')).toContain('frFR')

    const done = run('--accept', 'deleted', '-o', 'json')
    expect(done.code, done.err).toBe(0)
    expect((JSON.parse(done.out) as Answer).changed).toBe(true)
    expect(read('schema/languages.ts')).not.toContain('fr-FR')
    expect(read('schema/user-groups/both.ts')).not.toContain('frFR')
    expect(read('schema/user-groups/both.ts')).toContain('enUS')
    expect(read('domains.ts')).toContain("host: 'example.com'")
    expect(read('domains.ts')).not.toMatch(/frFR|example\.fr/)
    // What the files now say is what the database holds.
    const synced = cli(site, ['types', 'sync'])
    expect(synced.code, synced.out + synced.err).toBe(0)
    const { languages } = JSON.parse(cli(site, ['languages', 'list', '-o', 'json']).out) as {
      languages: Array<{ iso: string }>
    }
    expect(languages.map((l) => l.iso)).toEqual(['en-US'])
    expect(existsSync(join(site.dir, 'schema/user-groups/both.ts'))).toBe(true)
  })
})

describe('with --profile', () => {
  let s: MediaLanguageSite
  let listening: ReturnType<typeof Bun.serve>
  let dir: string
  beforeAll(async () => {
    s = await mediaLanguageSite({ type: { varies: true }, whole: true })
    listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    dir = mkdtempSync(join(process.cwd(), 'output', 'language-deletion-hosted-'))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    await s.page({})
  })
  afterAll(async () => {
    await listening.stop(true)
    await s.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const as = async (who: Harness) => {
    const made = await who.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'languages' })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    const { token } = (await made.json()) as { token: string }
    return (...args: string[]) =>
      commandBeside(['languages', 'remove', FR, ...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
  }

  test('only an administrator, who is told the same and asked the same', async () => {
    const groups = new UserGroupRepository(s.db)
    const group = await groups.byAlias('editor')
    if (!group) throw new Error('no editor group')
    await groups.save({
      ...group,
      permissions: [...new Set([...group.permissions, CliTokenPermissions.Create])],
    })
    const editor = await as(await signInAsGroup(s.h, 'editor'))
    const refused = await editor('--accept', 'deleted')
    expect(refused.code, refused.out).toBe(ERROR_KINDS.auth.exitCode)

    const admin = await as(s.h)
    const dry = await admin('--dry-run', '-o', 'json')
    expect(dry.code, dry.err).toBe(0)
    expect(JSON.parse(dry.out) as Answer).toMatchObject({
      changed: false,
      use: { pages: 1, pagesLive: 1, hostNames: 1 },
    })
    expect((await admin()).code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect((await s.h.call(`${V1}/language/${FR}`)).status).toBe(200)
    const done = await admin('--accept', 'deleted')
    expect(done.code, done.err).toBe(0)
    expect((await s.h.call(`${V1}/language/${FR}`)).status).toBe(404)
  })
})
