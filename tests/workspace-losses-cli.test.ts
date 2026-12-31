/**
 * Story 832 from the command line: `workspace status` and `workspace publish --dry-run` say how
 * many pages a removed field affects and how many are live, in the site's own folder and with
 * `--profile`, in words and in JSON. Story 1244: and how many entries have an answer to it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, FormEntryRepository } from '@crombolo/data'
import { OUTCOMES } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'
import { pagesInMain } from './support/in-main.ts'
import { type LocalSite, localSite, serveSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const SAID =
  '"Summary" is removed from "Page"; its values are kept, and it can be brought back. 3 pages lose their summary. 2 entries have an answer to it.'
const COUNTED = {
  id: 'property-retired:contentPage.summary',
  kind: 'property-retired',
  title: 'Summary removed from Page',
  loses: '3 pages lose their summary. 2 entries have an answer to it',
  entries: 2,
  losing: { total: 3, hidden: 0 },
  says: SAID,
  pages: 3,
  livePages: 2,
  media: 0,
  members: 0,
  libraryItems: 0,
  liveLibraryItems: 0,
}

describe('what a publish takes from pages, from the command line (story 832)', () => {
  let here: LocalSite
  let h: Harness
  let listening: ReturnType<typeof Bun.serve>
  let token: string

  beforeAll(async () => {
    here = localSite('workspace-losses-cli')
    writeFiles(here.dir, {
      'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    summary: { type: textstring, name: 'Summary' },
  },
})
`,
    })
    h = await serveSite(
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
    listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    mkdirSync(join(here.dir, 'elsewhere'))
    writeFileSync(
      join(here.dir, 'profiles'),
      `[prod]\nurl = "http://localhost:${listening.port}"\n`,
    )
    token = (
      (await (await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'ci' })).json()) as {
        token: string
      }
    ).token
    await pagesInMain(h, [
      { type: 'contentPage', name: 'One', values: { summary: 'One' } },
      { type: 'contentPage', name: 'Two', values: { summary: 'Two' } },
      { type: 'contentPage', name: 'Draft', values: { summary: 'Draft' }, down: true },
    ])
    const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
      ?.key as string
    // Kept by the site's own code over the type, with no form (story 1244).
    for (const text of ['Red', 'Blue'])
      await new FormEntryRepository(h.server.db).create({
        formKey: type,
        formAlias: 'contentPage',
        culture: null,
        pageKey: null,
        ipHash: null,
        userAgent: null,
        values: [{ fieldAlias: 'summary', values: [text] }],
      })
    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Tidy' })
    const { key } = (await opened.json()) as { key: string }
    const headers = { 'content-type': 'application/json', 'crombolo-workspace': key }
    const own = (await (
      await h.call(`${V1}/document-type/${type}`, { method: 'GET', headers })
    ).json()) as { properties: Array<{ alias: string }> }
    const saved = await h.call(`${V1}/document-type/${type}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        ...own,
        properties: own.properties.filter((p) => p.alias !== 'summary'),
      }),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }, 60_000)
  afterAll(async () => {
    await listening?.stop(true)
    await h?.db.close()
    rmSync(here.dir, { recursive: true, force: true })
  })

  // Not waited for in step: the server a profile reaches is in this process.
  const inFolder = (...args: string[]) =>
    commandBeside(args, { cwd: here.dir, env: here.env({ CROMBOLO_WORKSPACES: 'true' }) })
  const byProfile = (...args: string[]) =>
    commandBeside([...args, '--profile', 'prod'], {
      cwd: join(here.dir, 'elsewhere'),
      env: {
        ...process.env,
        CROMBOLO_PROFILES_FILE: join(here.dir, 'profiles'),
        CROMBOLO_TOKEN: token,
      },
    })

  for (const [where, run] of [
    ["in the site's own folder", inFolder],
    ['with --profile', byProfile],
  ] as const)
    test(`status and a dry run say it ${where}`, async () => {
      const status = await run('workspace', 'status', 'Tidy')
      expect(status.code, status.err).toBe(0)
      expect(status.out).toContain('1 to accept')
      expect(status.out).toContain(`accept  ${SAID}`)
      const asked = await run('workspace', 'status', 'Tidy', '-o', 'json')
      expect(JSON.parse(asked.out)).toMatchObject({ findings: 1, toAccept: [COUNTED] })

      const refused = await run('workspace', 'publish', 'Tidy', '--dry-run')
      expect(refused.code).toBe(OUTCOMES.lossy_unaccepted.code)
      expect(refused.out.split(SAID)).toHaveLength(2)
      const accepting = [
        'workspace',
        'publish',
        'Tidy',
        '--dry-run',
        '--accept-lossy',
        COUNTED.kind,
      ]
      const dry = await run(...accepting)
      expect(dry.code, dry.err).toBe(0)
      expect(dry.out).toContain(`accept  ${SAID}`)
      expect(JSON.parse((await run(...accepting, '-o', 'json')).out)).toMatchObject({
        published: false,
        toAccept: [COUNTED],
      })
    }, 60_000)
})
