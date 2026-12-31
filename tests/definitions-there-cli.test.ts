/**
 * Story 1256: a hosted site's workflows and member types changed from the command line with
 * `--profile`, by an administrator with none of its files, and what members would lose asked first.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { CliTokenPermissions } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { newMember, type ServerHandle, siteMemberPorts } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { REMOTE_DISCOVERY_PATH } from '../packages/server/src/remote-paths.ts'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'
import { secondServer } from './support/second-server.ts'
import { meanwhile } from './support/stopped-at.ts'
import { closeSites, type Site, site, workflow } from './support/waiting-workspaces.ts'

setDefaultTimeout(180_000)

const CUSTOMER = `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const customer = memberType({
  name: 'Customer',
  properties: {
    nickname: { type: textstring, name: 'Nickname' },
    city: { type: textstring, name: 'City' },
  },
})
`
const FILE = 'schema/member-types/customer.type.ts'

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

const fieldsOf = async (server: ServerHandle, h: Harness) => {
  const read = async <T>(path: string) =>
    (await (
      await server.fetch(
        new Request(`http://localhost${V1}/${path}`, { headers: { cookie: h.cookie() } }),
      )
    ).json()) as T
  const { items } = await read<{ items: Array<{ id: string; name: string }> }>(
    'tree/member-type/root?skip=0&take=100',
  )
  const id = items.find(({ name }) => name === 'Customer')?.id
  if (!id) return undefined
  const { properties } = await read<{ properties: Array<{ alias: string }> }>(`member-type/${id}`)
  return properties.map(({ alias }) => alias).sort()
}

describe(`with --profile (${dialectUnderTest})`, () => {
  let s: Site
  let other: ServerHandle
  let listening: ReturnType<typeof Bun.serve>
  let older = false
  let dir: string
  let admin: (...args: string[]) => ReturnType<typeof commandBeside>
  let editor: typeof admin

  const as = async (who: Harness) => {
    const made = await who.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'definitions' })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    const { token } = (await made.json()) as { token: string }
    return (...args: string[]) =>
      commandBeside([...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
  }
  const done = async (...args: string[]) => {
    const ran = await admin(...args, '-o', 'json')
    expect(ran.code, ran.out + ran.err).toBe(0)
    const said = JSON.parse(ran.out)
    return said.data ?? said
  }
  const member = async (email: string, sets: Array<[string, string]>) =>
    newMember(await siteMemberPorts(s.db, s.admin.server.config), ADMIN, {
      email,
      type: 'customer',
      sets,
    })
  const files = () => ({
    customer: existsSync(join(s.root, FILE)) && readFileSync(join(s.root, FILE), 'utf8'),
    legal: readFileSync(join(s.root, 'components/workflows/legalReview.ts'), 'utf8'),
  })

  beforeAll(async () => {
    s = await site({ files: { [FILE]: CUSTOMER }, cliTokens: true })
    other = await secondServer(s.admin.server)
    listening = Bun.serve({
      port: 0,
      async fetch(request) {
        const answer = await s.admin.server.fetch(request)
        if (!older || !request.url.endsWith(REMOTE_DISCOVERY_PATH)) return answer
        const found = (await answer.json()) as { capabilities: string[] }
        const capabilities = found.capabilities.filter(
          (one) => !/^(member-type|workflow)-edits$/.test(one),
        )
        return Response.json({ ...found, capabilities })
      },
    })
    dir = mkdtempSync(join(process.cwd(), 'output', 'definitions-there-'))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const groups = new UserGroupRepository(s.db)
    const group = await groups.byAlias('editor')
    if (!group) throw new Error('no editor group')
    await groups.save({
      ...group,
      permissions: [...new Set([...group.permissions, CliTokenPermissions.Create])],
    })
    admin = await as(s.admin)
    editor = await as(s.people.editor)
  })
  afterAll(async () => {
    await listening.stop(true)
    await other.close()
    await closeSites()
    rmSync(dir, { recursive: true, force: true })
  })

  test('only an administrator changes them, and a dry run changes nothing', async () => {
    const before = files()
    for (const args of [
      ['workflows', 'update', 'legalReview', '--name', 'Theirs'],
      ['types', 'property', 'add', 'customer', 'phone', '--type', 'textstring'],
    ]) {
      const refused = await editor(...args)
      expect(refused.code, refused.out).toBe(ERROR_KINDS.refused.exitCode)
      expect((await done(...args, '--dry-run')).changed).toBe(false)
    }
    expect(files()).toEqual(before)
  })

  test('a site of an earlier release is said to be one, and keeps what it has', async () => {
    const before = files()
    older = true
    try {
      for (const [kind, ...args] of [
        ['member types', 'types', 'update', 'customer', '--name', 'People'],
        ['workflows', 'workflows', 'update', 'legalReview', '--name', 'Theirs'],
      ]) {
        const refused = await admin(...args)
        expect(refused.code, refused.out).toBe(ERROR_KINDS.refused.exitCode)
        expect(refused.err).toContain(`The ${kind} of prod can't be changed from the command line.`)
        expect(refused.err).toContain('needs a newer crombolo')
      }
    } finally {
      older = false
    }
    expect(files()).toEqual(before)
  })

  test('a member type is made, changed and removed there, and every server has it', async () => {
    await done('types', 'property', 'add', 'customer', 'phone', '--type', 'textstring')
    expect(await fieldsOf(s.admin.server, s.admin)).toEqual(['city', 'nickname', 'phone'])
    const stop = Date.now() + 8_000
    while (!(await fieldsOf(other, s.admin))?.includes('phone') && Date.now() < stop)
      await Bun.sleep(200)
    expect(await fieldsOf(other, s.admin)).toContain('phone')
    await done('types', 'property', 'remove', 'customer', 'phone')
    await done('types', 'new', 'member-type', 'supplier', '--name', 'Supplier')
    const { items } = await done('types', 'list')
    expect(items.map(({ alias }: { alias: string }) => alias)).toEqual(
      expect.arrayContaining(['customer', 'supplier']),
    )
    expect((await done('types', 'show', 'supplier')).name).toBe('Supplier')
    await done('types', 'remove', 'supplier')
    expect(existsSync(join(s.root, 'schema/member-types/supplier.type.ts'))).toBe(false)
    expect(existsSync(join(dir, 'schema'))).toBe(false)
  })

  test('a field members filled in goes only with what was shown', async () => {
    await member('ana@example.com', [['nickname', 'Annie']])
    const remove = ['types', 'property', 'remove', 'customer', 'nickname']
    const asked = await admin(...remove)
    expect(asked.code).toBe(ERROR_KINDS.refused.exitCode)
    for (const word of ['Nickname', 'Customer', '1 member ', '--accept customer.nickname:1'])
      expect(asked.err).toContain(word)
    await member('bo@example.com', [['nickname', 'Bo']])
    const more = await admin(...remove, '--accept', 'customer.nickname:1')
    expect(more.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(await fieldsOf(s.admin.server, s.admin)).toEqual(['city', 'nickname'])
    await done(...remove, '--accept', 'customer.nickname:2')
    expect(await fieldsOf(s.admin.server, s.admin)).toEqual(['city'])
  })

  test('one sent while an earlier change waits for its files says so, and goes in after', async () => {
    const HELD = 'components/workflows/held/heldReview.ts'
    const inTheWay = join(s.root, 'components/workflows/held')
    const text = workflow('heldReview', 'Held', 'note', 'legal').replace(
      '../../components/',
      '../../',
    )
    const send = (edits: Record<string, string | null>) =>
      s.remote(s.admin, 'POST', 'definitions/edits', { edits })
    await meanwhile(
      'definitions:committed',
      async () => writeFileSync(inTheWay, ''),
      () => send({ [HELD]: text }),
    )
    const before = files()
    const update = ['workflows', 'update', 'legalReview', '--name', 'Counsel']
    const ran = await admin(...update)
    expect(ran.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(ran.err).toContain(
      'Nothing was changed: prod would not take it: a change saved earlier isn’t in the site’s files yet',
    )
    expect(ran.err).toContain(HELD)
    expect(files()).toEqual(before)
    rmSync(inTheWay)
    await done(...update)
    expect(files().legal).toContain('Counsel')
    await done('workflows', 'update', 'legalReview', '--name', 'Legal')
    await s.ok(await send({ [HELD]: null }))
  })

  test('nothing but a member type or a workflow is changed so', async () => {
    const page = await admin('types', 'update', 'policy', '--name', 'Rules')
    expect(page.code).not.toBe(0)
    const kind = await admin('types', 'new', 'content-type', 'extra')
    expect(kind.code).toBe(ERROR_KINDS.usage.exitCode)
    const both = await admin('types', 'update', 'customer', '--name', 'People', '--to', 'prod')
    expect(both.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(existsSync(join(s.root, 'components/content-types/extra.type.ts'))).toBe(false)
  })

  test('a workflow is made, changed and removed there, and what waits on it is said', async () => {
    await done('workflows', 'new', 'noteReview', '--content-type', 'note', '--approver', 'legal')
    await done('workflows', 'stage', 'add', 'noteReview', 'brand', '--approver', 'brand')
    await done('workflows', 'stage', 'update', 'noteReview', 'brand', '--name', 'Brand team')
    await done('workflows', 'update', 'noteReview', '--name', 'Notes')
    const shown = await done('workflows', 'show', 'noteReview')
    expect(shown).toMatchObject({ name: 'Notes', waiting: 0 })
    expect(shown.stages.map((stage: { name?: string }) => stage.name)).toContain('Brand team')
    const unknown = await admin('workflows', 'stage', 'add', 'noteReview', 'x', '--approver', 'who')
    expect(unknown.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(unknown.err).toContain('"who"')
    await done('workflows', 'stage', 'remove', 'noteReview', 'brand')

    const page = await s.page('note', 'Lunch')
    await s.send(await s.workspace('Lunch', [[page, 'Lunch changed']]))
    const { items } = await done('workflows', 'list')
    expect(items).toContainEqual(expect.objectContaining({ alias: 'noteReview', waiting: 1 }))
    expect((await done('workflows', 'check')).stages).toEqual([])
    const gone = await admin('workflows', 'remove', 'noteReview')
    expect(gone.code, gone.err).toBe(0)
    expect(gone.out).toContain('withdrawn')
    expect((await done('workflows', 'list')).items).toHaveLength(2)
    expect(existsSync(join(s.root, 'components/workflows/noteReview.ts'))).toBe(false)
  })
})

test('in a site’s folder a field members filled in goes only with what was shown', async () => {
  const here = localSite('definitions-here')
  writeFiles(here.dir, { [FILE]: CUSTOMER })
  try {
    const run = (...args: string[]) => cli(here, args)
    for (const args of [
      ['types', 'sync'],
      ['members', 'new', 'ana@example.com', '--type', 'customer', '--set', 'nickname=Annie'],
    ]) {
      const ran = run(...args)
      expect(ran.code, ran.err).toBe(0)
    }
    const remove = ['types', 'property', 'remove', 'customer', 'nickname']
    const asked = run(...remove)
    expect(asked.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(asked.err).toContain('--accept customer.nickname:1')
    expect(readFileSync(join(here.dir, FILE), 'utf8')).toBe(CUSTOMER)
    const done = run(...remove, '--accept', 'customer.nickname:1')
    expect(done.code, done.err).toBe(0)
    expect(readFileSync(join(here.dir, FILE), 'utf8')).not.toContain('nickname')
  } finally {
    rmSync(here.dir, { recursive: true, force: true })
  }
})
