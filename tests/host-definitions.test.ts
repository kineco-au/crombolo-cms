/**
 * Stories 1256 and 946: the code that runs a site sets its member types and languages while it is
 * in use, from a process of its own beside the servers, which take each change up as they run.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { LanguageRepository, notAccepted } from '@crombolo/data'
import {
  type ContentCheckResult,
  type CromboloConfig,
  changeMember,
  exportSite,
  extractTarball,
  newMember,
  type RemoveLanguageResult,
  type SetDefinitionsResult,
  type SetLanguageResult,
  siteMemberPorts,
  syncSchemaDirectory,
} from '@crombolo/server'
import { treeSite, writeTreeSchema } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, resumed, V1 } from './support/harness.ts'
import { type HostCall, hostCalls } from './support/host-process.ts'
import { localSite } from './support/local-site.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'
import { secondServer } from './support/second-server.ts'

setDefaultTimeout(180_000)

const FILE = 'schema/member-types/customer.type.ts'
/** A poll, and what a busy machine adds to it. */
const WITHIN = 5_000 + 3_000

const memberTypeFile = (alias: string, fields: Record<string, string>) =>
  `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = memberType({
  name: 'Customer',
  properties: {
${Object.entries(fields)
  .map(([field, more]) => `    ${field}: { type: textstring, name: '${field}'${more} },`)
  .join('\n')}
  },
})
`
const STORY = 'components/content-types/story.type.ts'
const STORY_TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const story = pageType({ name: 'Story', allowAtRoot: true, variesByCulture: true })
`
const customer = (...fields: string[]) =>
  memberTypeFile('customer', Object.fromEntries(fields.map((field) => [field, ''])))

const ADMIN = {
  id: crypto.randomUUID(),
  name: 'Someone',
  groups: ['admin', 'sensitiveData'].map((alias) => ({
    key: alias,
    alias,
    defaults: [],
    granular: new Map(),
  })),
} as unknown as Principal

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

interface Site {
  h: Harness
  dir: string
  config: CromboloConfig
  call<T>(name: HostCall, input: unknown): Promise<T>
  /** A member of the type, with these answers. */
  member(email: string, answers: Record<string, string>): Promise<void>
}

async function site(
  options: { files?: Record<string, string>; config?: Partial<CromboloConfig> } = {},
): Promise<Site> {
  const here = localSite('host-definitions')
  mkdirSync(join(here.dir, 'public'), { recursive: true })
  writeTreeSchema(here.dir)
  writeFiles(here.dir, options.files ?? { [FILE]: customer('nickname', 'city') })
  cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
  const { config } = here
  const { h } = await treeSite({
    root: here.dir,
    config: {
      siteDir: here.dir,
      stylesheetsDir: config.stylesheetsDir,
      scriptsDir: config.scriptsDir,
      mediaDir: config.mediaDir,
      publicDir: join(here.dir, 'public'),
      sqliteFile: config.sqliteFile,
      ...options.config,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  return {
    h,
    dir: here.dir,
    config: h.server.config,
    call: (name, input) => hostCalls(h.server.config, name, input),
    async member(email, answers) {
      const ports = await siteMemberPorts(h.server.db, h.server.config)
      await newMember(ports, ADMIN, { email, type: 'customer', sets: Object.entries(answers) })
    },
  }
}

/** The fields the running server gives the member type, by whether each is required. */
async function served(h: Harness): Promise<Record<string, boolean>> {
  const { items } = await h.json<{ items: Array<{ id: string; name: string }> }>(
    `${V1}/tree/member-type/root?skip=0&take=100`,
  )
  const id = items.find(({ name }) => name === 'Customer')?.id
  if (!id) return {}
  const { properties } = await h.json<{
    properties: Array<{ alias: string; validation: { mandatory: boolean } }>
  }>(`${V1}/member-type/${id}`)
  return Object.fromEntries(properties.map((p) => [p.alias, p.validation.mandatory]))
}

const languagesServed = async (h: Harness) =>
  (await h.json<{ items: Array<{ isoCode: string }> }>(`${V1}/language?skip=0&take=100`)).items
    .map(({ isoCode }) => isoCode)
    .sort()

async function until(read: () => Promise<unknown>, wanted: unknown) {
  const stop = Date.now() + WITHIN
  let last = await read()
  while (JSON.stringify(last) !== JSON.stringify(wanted) && Date.now() < stop) {
    await Bun.sleep(200)
    last = await read()
  }
  expect(last).toEqual(wanted)
}

const audited = async ({ h }: Site) =>
  (
    await h.server.db.q
      .selectFrom('audit_entry')
      .select(['action', 'detail'])
      .where('user_name', '=', 'The host')
      .orderBy('id')
      .execute()
  ).map(({ action, detail }) => [action, detail])

test('what a host accepted covers as many members as were shown, and no more', () => {
  const lost = (type: string, field: string | null, members: number) => ({
    id: `${type}${field ? `.${field}` : ''}:${members}`,
    type,
    typeName: type,
    field,
    fieldName: field,
    fieldType: field && 'Textstring',
    members,
  })
  const nickname = lost('customer', 'nickname', 2)
  const whole = lost('customer', null, 3)
  for (const [what, accept, left] of [
    [[nickname], [], [nickname]],
    [[nickname], ['customer.nickname:2'], []],
    [[nickname], ['customer.nickname:5'], []],
    [[nickname], ['customer.nickname:1'], [nickname]],
    [[nickname], ['customer.city:2'], [nickname]],
    [[nickname], ['nonsense', ''], [nickname]],
    [[whole, nickname], ['customer:3'], []],
    [[whole, nickname], ['customer:2'], [whole, nickname]],
    [[whole, nickname], ['customer.nickname:2'], [whole]],
    [[], ['customer:2'], []],
  ] as const)
    expect(notAccepted(what, accept)).toEqual([...left])
})

describe(`member types set by the host (${dialectUnderTest})`, () => {
  test('a field is added with nothing asked, and a running server has it', async () => {
    const s = await site({ config: { runtimeInstalls: false, contentEditing: 'locked' } })
    await s.member('ana@example.com', { nickname: 'Annie' })
    const done = await s.call<SetDefinitionsResult>('setDefinitions', {
      files: { [FILE]: customer('nickname', 'city', 'phone') },
    })
    expect(done).toMatchObject({ changed: true, problems: [], lost: [] })
    await until(() => served(s.h), { nickname: false, city: false, phone: false })
    expect(await audited(s)).toEqual([
      ['Save', "by the site's host: wrote member-types/customer.type.ts"],
    ])

    const again = await s.call<SetDefinitionsResult>('setDefinitions', {
      files: { [FILE]: customer('nickname', 'city', 'phone') },
    })
    expect(again).toMatchObject({ changed: false, problems: [] })
    expect(await audited(s)).toHaveLength(1)
  })

  test('a check names what members would lose, and that much may go later and no more', async () => {
    const s = await site()
    await s.member('ana@example.com', { nickname: 'Annie', city: 'Perth' })
    await s.member('bo@example.com', { nickname: 'Bo' })
    await s.member('cy@example.com', { city: 'Hobart' })
    const files = { [FILE]: customer('city') }
    const lost = {
      type: 'customer',
      typeName: 'Customer',
      field: 'nickname',
      fieldName: 'nickname',
      fieldType: 'Textstring',
      members: 2,
    }

    const checked = await s.call<SetDefinitionsResult>('setDefinitions', { files, check: true })
    expect(checked).toMatchObject({ changed: false, problems: [], lost: [lost] })
    expect(await served(s.h)).toEqual({ nickname: false, city: false })
    const accept = checked.lost.map(({ id }) => id)

    const unasked = await s.call<SetDefinitionsResult>('setDefinitions', { files })
    expect(unasked).toMatchObject({ changed: false, lost: [lost] })
    expect(unasked.problems.length).toBeGreaterThan(0)

    await s.member('di@example.com', { nickname: 'Di' })
    const more = await s.call<SetDefinitionsResult>('setDefinitions', { files, accept })
    expect(more).toMatchObject({ changed: false, lost: [{ ...lost, members: 3 }] })
    expect(readFileSync(join(s.dir, FILE), 'utf8')).toBe(customer('nickname', 'city'))
    expect(await served(s.h)).toEqual({ nickname: false, city: false })
    expect(await audited(s)).toEqual([])

    const ports = await siteMemberPorts(s.h.server.db, s.config)
    await changeMember(ports, ADMIN, 'di@example.com', { sets: [['nickname', '']] })
    const done = await s.call<SetDefinitionsResult>('setDefinitions', { files, accept })
    expect(done).toMatchObject({ changed: true, problems: [], lost: [lost] })
    await until(() => served(s.h), { city: false })
  })

  test('a type goes with its members once that was accepted', async () => {
    const s = await site()
    await s.member('ana@example.com', { nickname: 'Annie' })
    const files = { [FILE]: null }
    const checked = await s.call<SetDefinitionsResult>('setDefinitions', { files, check: true })
    expect(checked.problems).toEqual([])
    expect(checked.lost.map(({ field, members }) => [field, members])).toContainEqual([null, 1])
    expect((await s.call<SetDefinitionsResult>('setDefinitions', { files })).changed).toBe(false)
    const accept = checked.lost.map(({ id }) => id)
    const done = await s.call<SetDefinitionsResult>('setDefinitions', { files, accept })
    expect(done).toMatchObject({ changed: true, problems: [] })
    expect(existsSync(join(s.dir, FILE))).toBe(false)
    await until(() => served(s.h), {})
  })

  test('a server with files of its own takes it up, and starts again in production', async () => {
    const s = await site()
    const own = `${s.dir}-own`
    cpSync(s.dir, own, { recursive: true, filter: (path) => !path.includes('site.sqlite') })
    cleanup.push(() => rmSync(own, { recursive: true, force: true }))
    const config = {
      siteDir: own,
      schemaDir: join(own, 'schema'),
      componentsDir: join(own, 'components'),
      schemaWritable: false,
      development: false,
    }
    const other = await secondServer(s.h.server, config)
    const wanted = { nickname: false, city: false, phone: false }
    try {
      await s.call('setDefinitions', { files: { [FILE]: customer('nickname', 'city', 'phone') } })
      await until(() => served(resumed(other, s.h.cookie())), wanted)
    } finally {
      await other.close()
    }
    expect(readFileSync(join(own, FILE), 'utf8')).toBe(customer('nickname', 'city'))
    const again = await secondServer(s.h.server, config)
    try {
      expect(await served(resumed(again, s.h.cookie()))).toEqual(wanted)
    } finally {
      await again.close()
    }
  })

  test('it is set where the site takes its definitions from its own code', async () => {
    const s = await site({ config: { schemaWritable: false } })
    const done = await s.call<SetDefinitionsResult>('setDefinitions', {
      files: { [FILE]: customer('nickname', 'city', 'phone') },
    })
    expect(done).toMatchObject({ changed: true, problems: [] })
    await until(() => served(s.h), { nickname: false, city: false, phone: false })
  })

  test('only member types are taken, and one that is refused stops them all', async () => {
    const s = await site()
    const phone = { [FILE]: customer('nickname', 'city', 'phone') }
    for (const [path, text] of [
      ['components/workflows/news.ts', 'export {}\n'],
      ['components/content-types/other.type.ts', 'export {}\n'],
      ['schema/user-groups/editors.ts', 'export {}\n'],
      ['schema/member-types/../../crombolo.config.type.ts', 'export {}\n'],
      ['schema/member-types/broken.type.ts', 'export const broken = nothing(\n'],
    ] as const) {
      const done = await s.call<SetDefinitionsResult>('setDefinitions', {
        files: { ...phone, [path]: text },
      })
      expect(done.changed, path).toBe(false)
      expect(done.problems.join('\n'), path).toContain(path.split('/').at(-1) as string)
    }
    expect(readFileSync(join(s.dir, FILE), 'utf8')).toBe(customer('nickname', 'city'))
    expect(await served(s.h)).toEqual({ nickname: false, city: false })
    expect(await audited(s)).toEqual([])
  })

  test('a required field is required on a site taken to a lower version', async () => {
    const s = await site({
      files: { [FILE]: customer('nickname'), 'schema/schema.ts': schemaTs('1.2.0') },
    })
    const { db } = s.h.server
    writeFiles(s.dir, { 'schema/schema.ts': schemaTs('1.0.0') })
    const lowered = await syncSchemaDirectory(
      db,
      s.config,
      { nodeId: s.config.nodeId, revision: s.config.schemaRevision },
      { running: true, takeFiles: true },
    )
    expect(lowered.action, lowered.reason).toBe('applied')
    const done = await s.call<SetDefinitionsResult>('setDefinitions', {
      files: { [FILE]: memberTypeFile('customer', { nickname: '', phone: ', mandatory: true' }) },
    })
    expect(done).toMatchObject({ changed: true, problems: [] })
    await until(() => served(s.h), { nickname: false, phone: true })
    const ports = await siteMemberPorts(db, s.config)
    await expect(
      newMember(ports, ADMIN, { email: 'eve@example.com', type: 'customer', sets: [] }),
    ).rejects.toThrow()
  })
})

describe(`languages set by the host (${dialectUnderTest})`, () => {
  test('one is added, changed and removed, and a running server has each', async () => {
    const s = await site({ config: { runtimeInstalls: false, contentEditing: 'locked' } })
    expect(await languagesServed(s.h)).toEqual(['en-US'])
    const input = { isoCode: 'fr-FR', name: 'French', fallback: 'en-US' }
    expect(await s.call<SetLanguageResult>('setLanguage', input)).toEqual({
      changed: true,
      problems: [],
    })
    await until(() => languagesServed(s.h), ['en-US', 'fr-FR'])
    expect(await s.call<SetLanguageResult>('setLanguage', input)).toEqual({
      changed: false,
      problems: [],
    })
    expect(await s.call<SetLanguageResult>('setLanguage', { isoCode: 'fr-FR' })).toEqual({
      changed: false,
      problems: [],
    })
    await s.call('setLanguage', { isoCode: 'fr-FR', mandatory: true })
    const languages = new LanguageRepository(s.h.server.db)
    expect(await languages.byIso('fr-FR')).toMatchObject({
      cultureName: 'French',
      isMandatory: true,
      fallbackIsoCode: 'en-US',
    })

    const checked = await s.call<RemoveLanguageResult>('removeLanguage', {
      isoCode: 'fr-FR',
      check: true,
    })
    expect(checked).toMatchObject({ changed: false, problems: [], accept: null })
    expect(await languagesServed(s.h)).toEqual(['en-US', 'fr-FR'])
    const gone = await s.call<RemoveLanguageResult>('removeLanguage', { isoCode: 'fr-FR' })
    expect(gone).toMatchObject({ changed: true, problems: [] })
    await until(() => languagesServed(s.h), ['en-US'])
    expect((await audited(s)).map(([action]) => action).sort()).toEqual(['Delete', 'Save', 'Save'])
  })

  test('one with something in it goes only with what was shown', async () => {
    const s = await site()
    await s.call('setLanguage', { isoCode: 'fr-FR', name: 'French' })
    await until(() => languagesServed(s.h), ['en-US', 'fr-FR'])
    const translated = async (key: string) => {
      const made = await s.h.post(`${V1}/dictionary`, {
        name: key,
        parent: null,
        translations: [{ isoCode: 'fr-FR', translation: key }],
      })
      expect(made.status).toBe(201)
    }
    await translated('Bonjour')
    const input = { isoCode: 'fr-FR' }
    const checked = await s.call<RemoveLanguageResult>('removeLanguage', { ...input, check: true })
    expect(checked.problems).toEqual([])
    expect(checked.language?.name).toBe('French')
    expect(checked.accept).toBeString()

    const unasked = await s.call<RemoveLanguageResult>('removeLanguage', input)
    expect(unasked.changed).toBe(false)
    expect(unasked.problems.length).toBeGreaterThan(0)
    await translated('Merci')
    const { accept } = checked
    const more = await s.call<RemoveLanguageResult>('removeLanguage', { ...input, accept })
    expect(more.changed).toBe(false)
    expect(more.accept).not.toBe(accept)
    expect(await languagesServed(s.h)).toEqual(['en-US', 'fr-FR'])
    const done = await s.call<RemoveLanguageResult>('removeLanguage', {
      ...input,
      accept: more.accept,
    })
    expect(done).toMatchObject({ changed: true, problems: [] })
    await until(() => languagesServed(s.h), ['en-US'])
  })

  test('a file says the languages the site lacks, as it has them', async () => {
    const there = await site({ files: { [STORY]: STORY_TYPE } })
    await there.call('setLanguage', {
      isoCode: 'fr-FR',
      name: 'French',
      fallback: 'en-US',
      mandatory: true,
    })
    await until(() => languagesServed(there.h), ['en-US', 'fr-FR'])
    await there.call('setLanguage', { isoCode: 'de-DE', name: 'German' })
    await until(() => languagesServed(there.h), ['de-DE', 'en-US', 'fr-FR'])
    const { items } = await there.h.json<{ items: Array<{ id: string; name: string }> }>(
      `${V1}/tree/document-type/root?skip=0&take=100`,
    )
    const made = await there.h.post(`${V1}/document`, {
      parent: null,
      documentType: { id: items.find(({ name }) => name === 'Story')?.id },
      template: null,
      values: [],
      variants: [
        { culture: 'en-US', segment: null, name: 'Home' },
        { culture: 'fr-FR', segment: null, name: 'Accueil' },
      ],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const file = join(there.dir, 'site-file.tgz')
    await exportSite(there.h.server.db, there.config, { out: file })
    const bundle = join(there.dir, 'opened')
    await extractTarball(file, bundle)
    await there.h.db.close()

    const s = await site({ files: { [STORY]: STORY_TYPE } })
    const french = {
      isoCode: 'fr-FR',
      name: 'French',
      fallback: 'en-US',
      mandatory: false,
      default: false,
      used: false,
    }
    const lacking = await s.call<ContentCheckResult>('contentCheck', { bundle })
    expect(lacking.missingLanguages).toEqual([
      { ...french, mandatory: true, used: true },
      { ...french, isoCode: 'de-DE', name: 'German', fallback: null },
    ])
    for (const { isoCode, name, fallback, mandatory } of lacking.missingLanguages ?? [])
      await s.call('setLanguage', { isoCode, name: name ?? undefined, fallback, mandatory })
    const now = await s.call<ContentCheckResult>('contentCheck', { bundle })
    expect(now.missingLanguages).toBeUndefined()
  })

  test('one that cannot be set or removed says why, and nothing is changed', async () => {
    const s = await site()
    for (const [call, input] of [
      ['setLanguage', { isoCode: 'not a code' }],
      ['setLanguage', { isoCode: 'fr-FR', fallback: 'de-DE' }],
      ['setLanguage', { isoCode: 'en-US', fallback: 'en-US' }],
      ['setLanguage', { isoCode: 'en-US', default: false }],
      ['removeLanguage', { isoCode: 'en-US' }],
    ] as const) {
      const done = await s.call<SetLanguageResult>(call, input)
      expect(done.changed).toBe(false)
      expect(done.problems, JSON.stringify(input)).toHaveLength(1)
    }
    expect(await s.call<RemoveLanguageResult>('removeLanguage', { isoCode: 'de-DE' })).toEqual({
      changed: false,
      problems: [],
      language: null,
      accept: null,
      inFiles: false,
      heldBy: [],
    })
    expect(await languagesServed(s.h)).toEqual(['en-US'])
  })
})
