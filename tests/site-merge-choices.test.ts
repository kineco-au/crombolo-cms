/**
 * Story 702: a site's own config asks a choice at a workspace's merge: declared in
 * `crombolo.config.ts` as an extension's are (story 696), each key `site.<key>`, listed after the
 * extensions' own, and asked and recorded wherever theirs are.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ChangeRepository, ContentTypeRepository } from '@crombolo/data'
import {
  LOG_FILE_PREFIX,
  type MergeChoice,
  type ServerBundle,
  siteChoiceProblems,
  siteChoices,
  siteStatus,
} from '@crombolo/server'
import { siteDeclaring } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, bootServer, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const RELEASE: MergeChoice = {
  key: 'release',
  label: 'Release',
  options: [
    { key: 'now', label: 'Publish now' },
    { key: 'wait', label: 'Wait for the next release' },
  ],
  default: 'now',
}
const NOTIFY: MergeChoice = {
  key: 'notify',
  label: 'Tell subscribers',
  options: [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  default: 'no',
}

const NOTE = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

describe('the choices a site declares (story 702)', () => {
  test('each key is site.<key>, in declared order', () => {
    expect(siteChoices([RELEASE, NOTIFY]).map((c) => [c.key, c.default])).toEqual([
      ['site.release', 'now'],
      ['site.notify', 'no'],
    ])
    expect(siteChoices(undefined)).toEqual([])
  })

  test('a bad declaration is refused, naming why', () => {
    expect(siteChoiceProblems([{ ...RELEASE, default: 'later' }], [])).toEqual([
      'mergeChoices in crombolo.config.ts: choice "release"\'s default is not one of its options.',
    ])
    expect(siteChoiceProblems('release', [])).toEqual([
      'mergeChoices in crombolo.config.ts: mergeChoices is a list of choices.',
    ])
  })

  test('an extension whose id is site is refused only while choices are declared', () => {
    expect(siteChoiceProblems([RELEASE], ['releases', 'site'])).toEqual([
      'An extension whose id is "site" is installed, and crombolo.config.ts declares mergeChoices, whose keys start "site.": remove one of them.',
    ])
    expect(siteChoiceProblems(undefined, ['site'])).toEqual([])
    expect(siteChoiceProblems([], ['site'])).toEqual([])
  })
})

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

/** A server whose config declares `mergeChoices`, beside an extension declaring its own. */
async function site(mergeChoices?: MergeChoice[]) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = siteDeclaring('site-merge-choices', {
    'releases-bundle': {
      json: { crombolo: { id: 'releases', server: 'releases', permissions: {} } },
    },
  })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/note.type.ts': NOTE,
    'components/content-types/note.tsx': 'export default () => <main />\n',
  })
  const releases = {
    id: 'releases',
    section: 'settings',
    capabilities: [],
    mergeChoices: [NOTIFY],
  } as unknown as ServerBundle
  const h = await signedInServer({
    server: { asBefore669: true },
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
      bundles: [releases],
      ...(mergeChoices ? { mergeChoices } : {}),
    },
  })
  open.push(h)
  return h
}

describe(`a site's own choice on a merge (${dialectUnderTest}, story 702)`, () => {
  test('listed after the extensions’, asked at the merge and recorded on the change, its event and the audit log', async () => {
    const h = await site([RELEASE])
    const listed = await h.json<{ choices: Array<{ key: string; default: string }> }>(
      `${WORKSPACES}/choices`,
    )
    expect(listed.choices.map((c) => [c.key, c.default])).toEqual([
      ['releases.notify', 'no'],
      ['site.release', 'now'],
    ])

    const types = new ContentTypeRepository(h.server.db)
    const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
    const made = await h.post(`${V1}/document`, {
      documentType: { id: (await types.byAlias('note'))?.key },
      template: null,
      parent: null,
      values: values('First'),
      variants: [{ culture: null, segment: null, name: 'Blog' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const page = made.headers.get('umb-generated-resource') as string
    const opened = await h.post(WORKSPACES, { name: 'Blog titles' })
    expect(opened.status, await opened.clone().text()).toBe(201)
    const ws = ((await opened.json()) as { key: string }).key
    const changed = await h.call(`${V1}/document/${page}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': ws },
      body: JSON.stringify({
        template: null,
        values: values('Changed'),
        variants: [{ culture: null, segment: null, name: 'Blog' }],
      }),
    })
    expect(changed.status, await changed.clone().text()).toBe(200)

    const plan = await h.json<{
      choices?: Array<{ key: string }>
      findings: Array<{ id: string }>
    }>(`${WORKSPACES}/${ws}/merge`)
    expect(plan.choices?.map((c) => c.key)).toEqual(['releases.notify', 'site.release'])
    const accept = plan.findings.map((f) => f.id)
    const unknown = await h.post(`${WORKSPACES}/${ws}/merge`, {
      accept,
      choices: { 'site.colour': 'red' },
    })
    expect(unknown.status).toBe(400)
    expect(((await unknown.json()) as { message: string }).message).toContain('"site.colour"')

    const merged = await h.post(`${WORKSPACES}/${ws}/merge`, {
      accept,
      choices: { 'site.release': 'wait' },
    })
    expect(merged.status, await merged.clone().text()).toBe(200)
    const done = (await merged.json()) as { changeId: string; choices: unknown[] }
    const recorded = [
      {
        key: 'releases.notify',
        label: 'Tell subscribers',
        option: 'no',
        optionLabel: 'No',
        default: true,
      },
      {
        key: 'site.release',
        label: 'Release',
        option: 'wait',
        optionLabel: 'Wait for the next release',
        default: false,
      },
    ]
    expect(done.choices).toEqual(recorded)
    expect((await new ChangeRepository(h.server.db).byId(done.changeId))?.choices).toEqual(recorded)
    const events = (
      await h.server.db.q
        .selectFrom('content_event')
        .select('facts')
        .where('entity_type', '=', 'Workspace')
        .execute()
    ).map(
      (e) =>
        (
          JSON.parse(String(e.facts)) as {
            webhook: { alias: string; change?: { choices?: unknown } }
          }
        ).webhook,
    )
    expect(events.find((e) => e.alias === 'Crombolo.WorkspaceMerged')?.change?.choices).toEqual(
      recorded,
    )
    const audit = await h.server.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('action', '=', 'Merge')
      .execute()
    expect(String(audit[0]?.detail)).toContain(
      'Tell subscribers: No (default); Release: Wait for the next release',
    )
  })

  test('with none declared, only the extensions’ are listed', async () => {
    const h = await site()
    const listed = await h.json<{ choices: Array<{ key: string }> }>(`${WORKSPACES}/choices`)
    expect(listed.choices.map((c) => c.key)).toEqual(['releases.notify'])
  })

  test('a bad declaration refuses to start, naming why', async () => {
    await expect(
      bootServer({
        config: { mergeChoices: [{ ...RELEASE, options: RELEASE.options.slice(0, 1) }] },
      }),
    ).rejects.toThrow(
      'mergeChoices in crombolo.config.ts: choice "release" needs two or more options.',
    )
  })

  test('story 704: an option not its own refuses to start, naming it', async () => {
    await expect(
      bootServer({ config: { mergeChoices: [{ ...RELEASE, defaults: { editor: 'later' } }] } }),
    ).rejects.toThrow(
      'choice "release"\'s default for "editor", "later", is not one of its options',
    )
  })

  test('story 704: a default for a group the site does not have is skipped, and said in the log and by status', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const logsDir = mkdtempSync(join(process.cwd(), 'output', 'choice-groups-'))
    const said =
      'Merge choice "site.release" gives a default for "nobody", which is not a user group: it is skipped.'
    try {
      const h = await signedInServer({
        config: {
          logsDir,
          // A file, so `crombolo status` reads the database the server installed.
          sqliteFile: join(logsDir, 'site.sqlite'),
          mergeChoices: [
            { ...RELEASE, default: 'now', defaults: { nobody: 'wait', writer: 'wait' } },
          ],
        },
      })
      open.push(h)
      // The administrator is in neither group: the plain default.
      const listed = await h.json<{ choices: Array<{ key: string; default: string }> }>(
        `${WORKSPACES}/choices`,
      )
      expect(listed.choices.find((c) => c.key === 'site.release')?.default).toBe('now')
      const logged = readdirSync(logsDir)
        .filter((file) => file.startsWith(LOG_FILE_PREFIX))
        .flatMap((file) => readFileSync(join(logsDir, file), 'utf8').split('\n'))
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as { '@l'?: string; problem?: string })
      expect(logged.find((event) => event.problem === said)?.['@l']).toBe('Warning')
      const status = await siteStatus(h.server.config)
      expect(status.warnings).toEqual([said])
      expect(status.problems.some((p) => p.includes('nobody'))).toBe(false)
    } finally {
      rmSync(logsDir, { recursive: true, force: true })
    }
  })

  test('story 704: a default for each group the site has starts, each group seeing its own', async () => {
    const h = await site([{ ...RELEASE, defaults: { admin: 'wait' } }])
    const listed = await h.json<{ choices: Array<{ key: string; default: string }> }>(
      `${WORKSPACES}/choices`,
    )
    expect(listed.choices.find((c) => c.key === 'site.release')?.default).toBe('wait')
  })

  test('an installed extension whose id is site refuses to start while choices are declared', async () => {
    const root = siteDeclaring('site-merge-choices-clash', {
      'site-bundle': { json: { crombolo: { id: 'site', server: 'site', permissions: {} } } },
    })
    const bundle = { id: 'site', section: 'settings', capabilities: [] } as unknown as ServerBundle
    await expect(
      bootServer({ config: { siteDir: root, bundles: [bundle], mergeChoices: [RELEASE] } }),
    ).rejects.toThrow('An extension whose id is "site" is installed')
  })
})
