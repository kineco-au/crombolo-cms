/**
 * What becomes of members' answers where a replace takes a member type's field, or the type, and it
 * is put back: they were kept, and are shown again.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import {
  changeMember,
  exportSite,
  type MemberPorts,
  newMember,
  showMember,
  siteMemberPorts,
} from '@crombolo/server'
import { treeSite, writeTreeSchema } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { replacedDirectly } from './support/direct-import.ts'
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

describe(`members' answers after a replace (${dialectUnderTest})`, () => {
  for (const [since, by] of [
    ['nothing', 'its file'],
    ['the back office', 'its file'],
    ['members update', 'its file'],
    ['members update', 'a new field of its alias'],
  ] as const)
    test(`a field and a type put back by ${by} show them again, with ${since === 'nothing' ? 'nothing saved' : `the member saved by ${since}`} since`, async () => {
      const there = folder('answers-theirs', THEIRS)
      const other = await started(there, false)
      const file = join(there.dir, 'site-file.tgz')
      await exportSite(other.server.db, other.server.config, { out: file })
      await other.db.close()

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

      await replacedDirectly(h.server.db, h.server.config, file)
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
