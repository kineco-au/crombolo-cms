/**
 * Story 861 from the command line: `workspace publish` refuses to take a language from a site
 * with no `schema/languages.ts` until it is accepted, in the site's own folder and with
 * `--profile`, in words and in JSON.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, LanguageRepository } from '@crombolo/data'
import { OUTCOMES } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { localSite, serveSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const GUIDE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const guide = pageType({
  name: 'Guide',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`
const DANISH = 'language-values-dropped:da-DK'
const LISTED = {
  toAccept: [{ id: DANISH, title: 'The language Danish removed', loses: '1 page loses Danish' }],
}

const close: Array<() => Promise<unknown> | unknown> = []
afterEach(async () => {
  while (close.length > 0) await close.pop()?.()
})

/** A served site in English and Danish, set in its database alone, and a workspace without Danish. */
async function unfiled() {
  const here = localSite('workspace-languages-cli')
  close.push(() => rmSync(here.dir, { recursive: true, force: true }))
  writeFiles(here.dir, { 'components/content-types/guide.type.ts': GUIDE })
  const h = await serveSite(
    here,
    {
      workspaces: true,
      schemaWritable: true,
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
    },
    {},
    { eachPublished: true },
  )
  close.push(() => h.db.close())
  const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
  close.push(() => listening.stop(true))
  const db = h.server.db
  await new LanguageRepository(db).save({
    isoCode: 'da-DK',
    cultureName: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const made = await h.post(`${V1}/document`, {
    documentType: { id: (await new ContentTypeRepository(db).byAlias('guide'))?.key },
    template: null,
    parent: null,
    values: [{ alias: 'title', culture: 'da-DK', segment: null, value: 'Hej' }],
    variants: ['en-US', 'da-DK'].map((culture) => ({ culture, segment: null, name: 'Guide' })),
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Tidy' })
  const { key } = (await opened.json()) as { key: string }
  const removed = await h.call(`${V1}/language/da-DK`, {
    method: 'DELETE',
    headers: { 'crombolo-workspace': key },
  })
  expect(removed.status, await removed.clone().text()).toBe(200)
  const tokens = await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'ci' })
  const { token } = (await tokens.json()) as { token: string }
  mkdirSync(join(here.dir, 'elsewhere'))
  writeFileSync(join(here.dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  const file = join(here.dir, 'schema/languages.ts')
  expect(existsSync(file)).toBe(false)
  return {
    published: () => existsSync(file),
    // Not waited for in step: the server a profile reaches is in this process.
    inFolder: (...args: string[]) =>
      commandBeside(args, { cwd: here.dir, env: here.env({ CROMBOLO_WORKSPACES: 'true' }) }),
    byProfile: (...args: string[]) =>
      commandBeside([...args, '--profile', 'prod'], {
        cwd: join(here.dir, 'elsewhere'),
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(here.dir, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      }),
  }
}

describe('a language a workspace removes, from the command line (story 861)', () => {
  for (const [where, how] of [
    ["in the site's own folder", 'inFolder'],
    ['with --profile', 'byProfile'],
  ] as const)
    test(`is listed and accepted before it is published ${where}`, async () => {
      const s = await unfiled()
      const publish = (...args: string[]) => s[how]('workspace', 'publish', 'Tidy', ...args)
      const status = await s[how]('workspace', 'status', 'Tidy')
      expect(status.out, status.err).toContain('The language "Danish" is removed.')
      expect(status.out).not.toContain('is added')

      const dry = await publish('--dry-run', '-o', 'json')
      expect(dry.code).toBe(OUTCOMES.lossy_unaccepted.code)
      expect(JSON.parse(dry.out)).toMatchObject({ published: false, ...LISTED })
      const refused = await publish('--yes')
      expect(refused.code).not.toBe(0)
      expect(refused.out + refused.err).toContain(DANISH)
      expect(s.published()).toBe(false)

      const accepted = await publish('--dry-run', '--accept-lossy', DANISH, '-o', 'json')
      expect(accepted.code, accepted.err).toBe(0)
      expect(JSON.parse(accepted.out)).toMatchObject(LISTED)
      const done = await publish('--yes', '--accept-lossy', DANISH, '-o', 'json')
      expect(done.code, done.err).toBe(0)
      expect(JSON.parse(done.out)).toMatchObject({ published: true })
      expect(s.published()).toBe(true)
    }, 60_000)
})
