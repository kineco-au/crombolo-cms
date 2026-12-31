/** What the recycle bin tells of from the command line and the remote protocol: what whoever asks may open. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentPermissions as D } from '@crombolo/core'
import { type Db, UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signInAsGroup } from './support/harness.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { remoteAs } from './support/remote-as.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** Pages a group's own rights leave out: it may do something to each, and not open it. */
async function closeTo(db: Db, alias: string, keys: readonly string[]) {
  const groups = new UserGroupRepository(db)
  const group = await groups.byAlias(alias)
  if (!group) throw new Error(`no group ${alias}`)
  const permission = group.permissions.find((p) => p !== D.Read) as string
  const granular = keys.map((key) => ({ key, permission, context: 'Document' }))
  expect(await groups.save({ ...group, granular } as never)).toBe('saved')
}

interface Listed {
  items: Array<{
    key: string
    name: string
    from: { path: string | null }
    lacks?: { uses: string[] }
  }>
  hidden?: number
}

describe(`the recycle bin by the remote protocol (${dialectUnderTest})`, () => {
  async function site() {
    const s: OperationsSite = await operationsSite({
      config: {
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 3,
        },
      },
    } as never)
    cleanup.push(() => s.close() as Promise<void>)
    const groups = new UserGroupRepository(s.db)
    const { id: _, ...admins } = (await groups.byAlias('admin')) as { id: number }
    const some = { ...admins, key: crypto.randomUUID(), alias: 'some', name: 'Some' }
    expect(await groups.save(some as never)).toBe('saved')
    const place = await s.make('document', 'Quiet place')
    const seen = await s.make('document', 'Seen', place)
    const shut = await s.make('document', 'Shut')
    const within = await s.make('document', 'Within', shut)
    for (const key of [seen, shut]) await s.ok('PUT', `/document/${key}/move-to-recycle-bin`, {})
    await closeTo(s.db, 'some', [place, shut])
    const who: Harness = await signInAsGroup(s.h, 'some')
    return { s, seen, shut, within, admin: await remoteAs(s.h), some: await remoteAs(who) }
  }

  test('what somebody may not open is counted, and an item’s place says no name of it', async () => {
    const { seen, admin, some } = await site()
    const all = (await (await admin('recycle-bin?kind=content')).json()) as Listed
    expect(all.items.map(({ name }) => name).sort()).toEqual(['Seen', 'Shut'])
    expect(all.hidden).toBe(0)
    const answer = await some('recycle-bin?kind=content')
    expect(answer.status).toBe(200)
    const text = await answer.text()
    expect(text).not.toContain('Shut')
    expect(text).not.toContain('Quiet place')
    const found = JSON.parse(text) as Listed
    expect(found.items).toMatchObject([{ key: seen, name: 'Seen', from: { path: '/…' } }])
    expect(found.hidden).toBe(1)
  })

  test('one they may not open isn’t there to restore, nor what it took along said with its name', async () => {
    const { shut, within, seen, some } = await site()
    const refused = await some(`recycle-bin/${shut}/restore`, 'POST', {})
    expect(refused.status).toBe(404)
    expect(await refused.text()).not.toContain('Shut')
    const nested = await some(`recycle-bin/${within}/restore`, 'POST', {})
    expect([404, 409]).toContain(nested.status)
    expect(await nested.text()).not.toContain('Shut')
    expect((await some(`recycle-bin/${seen}/restore`, 'POST', { target: null })).status).toBe(200)
  })
})

for (const [where, place] of [
  ['in this folder', folderSite],
  ['with --profile', hostedSite],
] as const)
  describe(`crombolo recycle-bin ${where} (${dialectUnderTest})`, () => {
    test('counts what whoever runs it may not open, and restores none of it', async () => {
      const at = await place(cleanup, {}, false)
      const ok = async (...args: string[]) => {
        const ran = await at.run('admin', ...args, '-o', 'json')
        expect(ran.code, args.join(' ') + ran.out + ran.err).toBe(0)
        return JSON.parse(ran.out)
      }
      const page = async (path: string) =>
        (await ok('content', 'new', path, '--type', 'contentPage')).key as string
      const [shut, seen] = [await page('/Shut'), await page('/Seen')]
      await ok('content', 'delete', shut)
      await ok('content', 'delete', seen)
      await at.inDb((db) => closeTo(db, 'german', [shut]))

      const listed = await at.run('german', 'recycle-bin', 'list', '--content', '-o', 'json')
      expect(listed.code, listed.err).toBe(0)
      expect(JSON.parse(listed.out)).toMatchObject({ items: [{ key: seen }], hidden: 1 })
      expect(listed.out).not.toContain('Shut')
      const said = await at.run('german', 'recycle-bin', 'list')
      expect(said.out).toContain('1 item you may not open')
      const refused = await at.run('german', 'recycle-bin', 'restore', shut)
      expect(refused.code).not.toBe(0)
      expect(refused.out + refused.err).not.toContain('Shut')
      const still = (await ok('recycle-bin', 'list')) as Listed
      expect(still.items.map(({ key }) => key)).toContain(shut)
      expect(still.hidden ?? 0).toBe(0)
    })
  })
