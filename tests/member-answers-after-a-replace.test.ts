/**
 * What becomes of members' answers in a replace. Before 0.118.0 it took a member type's field, or
 * the type, that its file lacked: the answers were kept, and are shown again once it is put back.
 * From 0.118.0 a replace leaves the site's member types, workflows and user groups (story 1222).
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import {
  changeMember,
  checkBundleContent,
  exportSite,
  extractTarball,
  installBundleContent,
  type LeftHere,
  type MemberPorts,
  newMember,
  showMember,
  siteMemberPorts,
  syncSchemaDirectory,
} from '@crombolo/server'
import { treeSite, writeTreeSchema } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const typed = (name: string, fields: Record<string, string>) => ({
  [`schema/member-types/${name}.type.ts`]: `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const ${name} = memberType({
  name: '${name}',
  properties: {
${Object.entries(fields)
  .map(([alias, label]) => `    ${alias}: { type: textstring, name: '${label}' },`)
  .join('\n')}
  },
})
`,
})
const OURS = {
  ...typed('customer', { nickname: 'Nickname', city: 'City' }),
  ...typed('supplier', { company: 'Company' }),
}
const THEIRS = typed('customer', { city: 'City' })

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

const folder = (name: string, files: Record<string, string>) => {
  const here = localSite(name)
  mkdirSync(join(here.dir, 'public'), { recursive: true })
  writeTreeSchema(here.dir)
  writeFiles(here.dir, files)
  cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
  return here
}

async function started(here: LocalSite, keepDatabase: boolean): Promise<Harness> {
  const { config } = here
  const { h } = await treeSite({
    root: here.dir,
    keepDatabase,
    config: {
      siteDir: here.dir,
      stylesheetsDir: config.stylesheetsDir,
      scriptsDir: config.scriptsDir,
      mediaDir: config.mediaDir,
      publicDir: join(here.dir, 'public'),
      sqliteFile: config.sqliteFile,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  return h
}

interface Shown {
  type: string
  values: Record<string, unknown>
}

/** A member as the back office opens them, and as `crombolo members show` answers. */
async function shown(here: LocalSite, h: Harness, ports: MemberPorts, ref: string) {
  const own = await showMember(ports, ADMIN, ref)
  const command: Shown = {
    type: own.type,
    values: Object.fromEntries(own.values.map((v) => [v.property, v.value])),
  }
  if (dialectUnderTest === 'sqlite') {
    const run = cliLive(here, ['members', 'show', ref, '-o', 'json'])
    expect(run.code, run.err).toBe(0)
    const said = JSON.parse(run.out)
    const { values } = (said.data ?? said) as typeof own
    expect(Object.fromEntries(values.map((v) => [v.property, v.value]))).toEqual(command.values)
  }
  const opened = await h.call(`${V1}/member/${own.key}`)
  expect(opened.status).toBe(200)
  const { values } = (await opened.json()) as { values: Array<{ alias: string; value: unknown }> }
  return {
    command: command.values,
    backOffice: Object.fromEntries(values.map((v) => [v.alias, v.value])),
  }
}

const both = (values: Record<string, unknown>) => ({ command: values, backOffice: values })

/** Saved as the back office does, with the fields it shows. */
async function savedInBackOffice(h: Harness, ports: MemberPorts, ref: string) {
  const { key } = await showMember(ports, ADMIN, ref)
  const now = (await (await h.call(`${V1}/member/${key}`)).json()) as {
    values: Array<Record<string, unknown>>
  }
  return h.put(`${V1}/member/${key}`, {
    email: ref,
    username: ref,
    isApproved: true,
    isLockedOut: false,
    isTwoFactorEnabled: false,
    groups: [],
    values: now.values.map(({ alias, value }) => ({ alias, culture: null, segment: null, value })),
    variants: [{ culture: null, segment: null, name: 'Saved since' }],
  })
}

/** The member types as a replace before 0.118.0 left them: the file's alone. */
async function takenByAnOlderReplace(here: LocalSite, h: Harness) {
  rmSync(join(here.dir, 'schema/member-types'), { recursive: true })
  writeFiles(here.dir, THEIRS)
  const { config, db } = h.server
  const report = await syncSchemaDirectory(
    db,
    config,
    { nodeId: config.nodeId, revision: config.schemaRevision },
    { running: true, forceRetireTypes: true, takeFiles: true },
  )
  expect(report.action, report.reason).toBe('applied')
}

/** A whole-site file of a site with these files. */
async function siteFile(files: Record<string, string>) {
  const there = folder('answers-theirs', files)
  const other = await started(there, false)
  const file = join(there.dir, 'site-file.tgz')
  await exportSite(other.server.db, other.server.config, { out: file })
  await other.db.close()
  const dir = join(there.dir, 'opened')
  await extractTarball(file, dir)
  return dir
}

describe(`members' answers after an older replace (${dialectUnderTest})`, () => {
  for (const [since, by] of [
    ['nothing', 'its file'],
    ['the back office', 'its file'],
    ['members update', 'its file'],
    ['members update', 'a new field of its alias'],
  ] as const)
    test(`a field and a type put back by ${by} show them again, with ${since === 'nothing' ? 'nothing saved' : `the member saved by ${since}`} since`, async () => {
      const here = folder('answers-ours', OURS)
      let h = await started(here, false)
      let ports = await siteMemberPorts(h.server.db, h.server.config)
      const again = async () => {
        await h.db.close()
        h = await started(here, true)
        ports = await siteMemberPorts(h.server.db, h.server.config)
      }
      const [ana, bo] = ['ana@example.com', 'bo@example.com']
      await newMember(ports, ADMIN, {
        email: ana,
        type: 'customer',
        sets: [
          ['nickname', 'Annie'],
          ['city', 'Perth'],
        ],
      })
      await newMember(ports, ADMIN, { email: bo, type: 'supplier', sets: [['company', 'Acme']] })
      expect(await shown(here, h, ports, ana)).toEqual(both({ nickname: 'Annie', city: 'Perth' }))

      await takenByAnOlderReplace(here, h)
      await again()
      expect(await shown(here, h, ports, ana)).toEqual(both({ city: 'Perth' }))
      // Their type is retired; they are shown with its fields still.
      expect(await shown(here, h, ports, bo)).toEqual(both({ company: 'Acme' }))

      for (const ref of [ana, bo]) {
        if (since === 'the back office')
          expect((await savedInBackOffice(h, ports, ref)).status).toBe(200)
        if (since === 'members update')
          expect((await changeMember(ports, ADMIN, ref, { name: 'Saved since' })).changed).toBe(
            true,
          )
      }

      writeFiles(here.dir, OURS)
      if (by !== 'its file') {
        const file = join(here.dir, 'schema/member-types/customer.type.ts')
        const text = readFileSync(file, 'utf8')
        const keyed = text.replace('nickname: { ', `nickname: { key: '${crypto.randomUUID()}', `)
        expect(keyed).not.toBe(text)
        writeFileSync(file, keyed)
      }
      await again()
      expect({
        ana: await shown(here, h, ports, ana),
        bo: await shown(here, h, ports, bo),
      }).toEqual({ ana: both({ nickname: 'Annie', city: 'Perth' }), bo: both({ company: 'Acme' }) })
    })
})

const workflowOf = (alias: string) => ({
  [`components/workflows/${alias}.ts`]: `import { workflow } from '@crombolo/crombolo/schema'

export const ${alias} = workflow({
  name: '${alias}',
  appliesTo: { kinds: ['types'] },
  stages: [{ alias: 'review', name: 'Review', approvers: ['admin'], sendBack: 'editor' }],
})
`,
})
const groupOf = (alias: string, permissions = '') => ({
  [`schema/user-groups/${alias}.ts`]: `import { userGroup } from '@crombolo/crombolo/schema'

export const ${alias} = userGroup({ name: '${alias}', sections: ['content'], permissions: [${permissions}] })
`,
})

describe(`a replace of a site in use (story 1222, ${dialectUnderTest})`, () => {
  test('leaves its member types with members’ answers, its workflows and its user groups, and names those that differ', async () => {
    const file = await siteFile({
      ...THEIRS,
      ...typed('visitor', { company: 'Company' }),
      ...workflowOf('theirs'),
      ...groupOf('both', "'Umb.Document.Delete'"),
      ...groupOf('same'),
      ...groupOf('theirs'),
    })
    const mine = {
      ...OURS,
      ...workflowOf('mine'),
      ...groupOf('both'),
      ...groupOf('same'),
      ...groupOf('mine'),
    }
    const here = folder('answers-ours', mine)
    let h = await started(here, false)
    let ports = await siteMemberPorts(h.server.db, h.server.config)
    const [ana, bo] = ['ana@example.com', 'bo@example.com']
    await newMember(ports, ADMIN, {
      email: ana,
      type: 'customer',
      sets: [
        ['nickname', 'Annie'],
        ['city', 'Perth'],
      ],
    })
    await newMember(ports, ADMIN, { email: bo, type: 'supplier', sets: [['company', 'Acme']] })

    const left: LeftHere[] = [
      { kind: 'member-type', name: 'customer', how: 'differs' },
      { kind: 'member-type', name: 'supplier', how: 'only-here' },
      { kind: 'member-type', name: 'visitor', how: 'only-in-file' },
      { kind: 'user-group', name: 'both', how: 'differs' },
      { kind: 'user-group', name: 'mine', how: 'only-here' },
      { kind: 'user-group', name: 'theirs', how: 'only-in-file' },
      { kind: 'workflow', name: 'mine', how: 'only-here' },
      { kind: 'workflow', name: 'theirs', how: 'only-in-file' },
    ]

    const done = await installBundleContent(h.server.db, h.server.config, {
      bundle: file,
      replace: 'replace',
      installTemplates: true,
      backupTaken: true,
      // Before 1222 the workflow here covered the member types that came in.
      skipWorkflows: true,
    })
    expect(done.problems).toEqual([])
    expect(done.runId).toBeString()
    expect(done.left).toEqual(left)
    await h.db.close()
    h = await started(here, true)
    ports = await siteMemberPorts(h.server.db, h.server.config)
    expect({
      ana: await shown(here, h, ports, ana),
      bo: await shown(here, h, ports, bo),
    }).toEqual({ ana: both({ nickname: 'Annie', city: 'Perth' }), bo: both({ company: 'Acme' }) })
    for (const [path, text] of Object.entries(mine))
      expect(readFileSync(join(here.dir, path), 'utf8'), path).toBe(text)
    for (const path of [
      'schema/member-types/visitor.type.ts',
      'schema/user-groups/theirs.ts',
      'components/workflows/theirs.ts',
    ])
      expect(existsSync(join(here.dir, path)), path).toBe(false)

    if (dialectUnderTest === 'sqlite') {
      const run = cliLive(here, ['site', 'import', file, '--replace', '-o', 'json'])
      expect(run.code, run.err).toBe(0)
      const said = JSON.parse(run.out)
      expect((said.data ?? said).left).toEqual(left)
    }
  })

  const SHELF = {
    'components/data-types/shelf.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const shelf = dataType({ name: 'Shelf', editor: 'Umbraco.TextBox' })
`,
    'schema/member-types/customer.type.ts': `import { memberType } from '@crombolo/crombolo/schema'
import { shelf } from '../../components/data-types/shelf.type.ts'

export const customer = memberType({
  name: 'Customer',
  properties: { nickname: { type: shelf, name: 'Nickname' } },
})
`,
  }
  const OFFERS = {
    'components/content-types/offer.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const offer = pageType({ name: 'Offer', allowAtRoot: true })
`,
    'components/workflows/offers.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { offer } from '../content-types/offer.type.ts'

export const offers = workflow({
  name: 'Offers for sale',
  appliesTo: { contentTypes: [offer] },
  stages: [{ alias: 'review', name: 'Review', approvers: ['admin'], sendBack: 'editor' }],
})
`,
  }
  const SHELF_NEEDED = `The member type "Customer" here uses the data type "Shelf" (components/data-types/shelf.type.ts), which the file doesn't have.`
  const OFFER_NEEDED = `The workflow "Offers for sale" here uses the page type "Offer" (components/content-types/offer.type.ts), which the file doesn't have.`
  const ONE = 'Change it first, or add that to the file.'
  const MORE = 'Change these first, or add what they use to the file.'
  const UNCHANGED = 'Nothing was changed.'
  for (const [what, files, checked, refused] of [
    ['a member type', SHELF, [`${SHELF_NEEDED} ${ONE}`], [`${SHELF_NEEDED} ${ONE} ${UNCHANGED}`]],
    ['a workflow', OFFERS, [`${OFFER_NEEDED} ${ONE}`], [`${OFFER_NEEDED} ${ONE} ${UNCHANGED}`]],
    [
      'one of each',
      { ...SHELF, ...OFFERS },
      [OFFER_NEEDED, SHELF_NEEDED, MORE],
      [OFFER_NEEDED, SHELF_NEEDED, `${MORE} ${UNCHANGED}`],
    ],
  ] as const)
    test(`is refused, changing nothing, where ${what} here uses what the file lacks`, async () => {
      const file = await siteFile(THEIRS)
      const here = folder('answers-ours', {
        ...typed('customer', { nickname: 'Nickname' }),
        ...files,
      })
      const h = await started(here, false)
      const ports = await siteMemberPorts(h.server.db, h.server.config)
      await newMember(ports, ADMIN, {
        email: 'ana@example.com',
        type: 'customer',
        sets: [['nickname', 'Annie']],
      })
      const asIs = async () => {
        for (const [path, text] of Object.entries(files))
          expect(readFileSync(join(here.dir, path), 'utf8'), path).toBe(text)
        expect(await shown(here, h, ports, 'ana@example.com')).toEqual(both({ nickname: 'Annie' }))
      }
      const check = await checkBundleContent(h.server.db, h.server.config, {
        bundle: file,
        replace: 'replace',
        skipWorkflows: true,
      })
      expect(check.problems).toEqual([...checked])
      expect(check.clean).toBe(false)
      const done = await installBundleContent(h.server.db, h.server.config, {
        bundle: file,
        replace: 'replace',
        installTemplates: true,
        backupTaken: true,
        skipWorkflows: true,
      })
      expect(done.runId).toBeUndefined()
      expect(done.problems).toEqual([...refused])
      await asIs()

      if (dialectUnderTest === 'sqlite') {
        const summary = cliLive(here, ['site', 'import', file])
        expect(summary.code).not.toBe(0)
        const run = cliLive(here, ['site', 'import', file, '--replace'])
        expect(run.code).not.toBe(0)
        for (const line of checked) {
          expect(summary.out + summary.err).toContain(line)
          expect(run.out + run.err).toContain(line)
        }
        for (const line of refused) expect(run.out + run.err).toContain(line)
        expect(summary.out + summary.err + run.out + run.err).not.toContain('the schema')
        await asIs()
      }
    })

  test('a new site has its first member types, workflows and user groups from the file', async () => {
    const files = { ...THEIRS, ...workflowOf('theirs'), ...groupOf('theirs') }
    const file = await siteFile(files)
    const here = folder('answers-new', {})
    const h = await started(here, false)
    const done = await installBundleContent(h.server.db, h.server.config, {
      bundle: file,
      replace: 'replace',
      installTemplates: true,
      backupTaken: true,
      firstContent: true,
    })
    expect(done.problems).toEqual([])
    expect(done.left).toBeUndefined()
    for (const path of Object.keys(files)) expect(existsSync(join(here.dir, path)), path).toBe(true)
  })
})
