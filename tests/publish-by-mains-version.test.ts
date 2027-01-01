/** Story 927: a publish goes by Main's version, whatever version a workspace's `schema.ts` says. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atVersionOf } from '@crombolo/core'
import {
  currentSchemaState,
  fileHash,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { packCheckout } from '../packages/cli/src/support/site-bundle.ts'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, ORIGIN } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { writeFiles } from './support/schema-files.ts'
import { undone } from './support/undone.ts'
import { API, closeSites, site, type, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)

const SETTINGS = 'schema/schema.ts'
const NOTE = 'components/content-types/note.type.ts'
const NOTICE = 'components/content-types/notice.type.ts'
const URLS = `  urls: {
    hideTopLevel: false,
  },
`
const settings = (version: string, more = '') =>
  `import { siteSettings } from '@crombolo/crombolo/schema'

export const settings = siteSettings({
  version: '${version}',
${more}})
`

interface Staged {
  workspace: string
  conflicts: unknown[]
  files: Array<{ path: string }>
  notes?: Array<{ item: string; says: string }>
}
interface Plan {
  files: { conflicts: unknown[] }
  blockers?: string[]
}

async function opened() {
  const s = await site()
  await giveAdminsInstallCode(s.admin)
  const files = new WorkspaceFileRepository(s.db)
  const workspaces = new WorkspaceRepository(s.db)
  const version = async () => {
    const inFile = /version: '([^']+)'/.exec(readFileSync(join(s.root, SETTINGS), 'utf8'))?.[1]
    const { version } = await currentSchemaState(s.db)
    expect(inFile).toBe(version)
    return version
  }
  /** A checkout whose settings are these, and whose files are else the site's as it began. */
  const push = async (into: string, schema: string, changed: Record<string, string> = {}) => {
    const dir = mkdtempSync(join(s.root, 'checkout-'))
    writeFiles(dir, { [SETTINGS]: schema, ...changed })
    const bytes = packCheckout(dir, 'riverside')
    const response = await s.admin.server.fetch(
      new Request(`${ORIGIN}${API}/changes/from-site?source=${into}&into=${into}&base=now`, {
        method: 'PUT',
        body: bytes as BodyInit,
        headers: {
          'content-type': 'application/gzip',
          'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
          authorization: `Bearer ${await s.admin.bearer()}`,
        },
      }),
    )
    return (await (await s.ok(response)).json()) as Staged
  }
  const publish = async (key: string) => s.ok(await s.merge(s.admin, key, { accept: [] }))
  const heldIn = async (key: string) =>
    (await files.changes((await workspaces.byKey(key))?.id as number)).map((c) => c.path)
  const open = async (name: string) =>
    (
      (await (await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)).json()) as {
        key: string
      }
    ).key
  /** A file changed in a workspace, as the workspace's own edit. */
  const write = async (key: string, path: string, text: string) =>
    files.write((await workspaces.byKey(key))?.id as number, path, text, 'none')
  /** Main's version raised twice, by publishes of definitions made in workspaces. */
  const raised = async () => {
    for (const name of ['Memos', 'Jottings']) {
      const key = await open(name)
      await write(key, NOTE, type('note', name))
      await publish(key)
    }
  }
  const plan = async (key: string) =>
    (await (
      await s.ok(await s.call(s.admin, 'GET', `${WORKSPACES}/${key}/publish`))
    ).json()) as Plan
  const main = (path: string) => readFileSync(join(s.root, path), 'utf8')
  return {
    ...s,
    version,
    push,
    publish,
    heldIn,
    open,
    write,
    raised,
    plan,
    main,
    files,
    workspaces,
  }
}

describe(`a checkout pushed to a workspace (${dialectUnderTest}, story 927)`, () => {
  for (const [where, own] of [
    ['behind Main', '1.0.0'],
    ['ahead of Main', '9.3.1'],
  ] as const)
    test(`${where}, lists what it changes and is published at Main's next version`, async () => {
      const s = await opened()
      await s.raised()
      const staged = await s.push('CI', settings(own), { [NOTICE]: type('notice', 'Bulletin') })
      expect(staged.files.map((f) => f.path)).toEqual([NOTICE])
      expect(staged.conflicts).toEqual([])
      expect(await s.heldIn(staged.workspace)).toEqual([NOTICE])
      await s.publish(staged.workspace)
      expect(await s.version()).toBe('1.3.0')
      expect(s.main(NOTICE)).toContain('Bulletin')
      expect(s.main(NOTE)).toContain('Jottings')
    })

  test('says a version later than Main’s is not taken', async () => {
    const s = await opened()
    await s.raised()
    const behind = await s.push('CI', settings('1.0.0'), { [NOTICE]: type('notice', 'One') })
    expect(behind.notes ?? []).toEqual([])
    const ahead = await s.push('Next', settings('9.3.1'), { [NOTICE]: type('notice', 'Two') })
    expect(ahead.notes?.map((note) => note.says)).toEqual([
      'The version in schema.ts, 9.3.1, is not taken: Main has its own, which each publish raises.',
    ])
  })

  test('its URLs and environments merge, whatever its version', async () => {
    const s = await opened()
    await s.raised()
    const staged = await s.push('CI', settings('1.0.0', URLS))
    expect(staged.files.map((f) => f.path)).toEqual([SETTINGS])
    expect(await s.plan(staged.workspace)).toMatchObject({ files: { conflicts: [] } })
    await s.publish(staged.workspace)
    expect(await s.version()).toBe('1.3.0')
    expect(s.main(SETTINGS)).toContain('hideTopLevel: false')

    const more = await s.push('More', settings('1.1.0', `${URLS}  environments: ['staging'],\n`))
    await s.publish(more.workspace)
    expect(await s.version()).toBe('1.4.0')
    expect(s.main(SETTINGS)).toContain("environments: ['staging']")
  })
})

describe(`a workspace (${dialectUnderTest}, story 927)`, () => {
  test('keeps no edit that is a version alone, one an earlier release kept among them', async () => {
    const s = await opened()
    const key = await s.open('Sale')
    await s.write(key, SETTINGS, settings('4.0.0'))
    expect(await s.heldIn(key)).toEqual([])
    const text = settings('4.0.0')
    if (
      (
        await s.db.q
          .selectFrom('file_blob')
          .select('hash')
          .where('hash', '=', fileHash(text))
          .execute()
      ).length === 0
    )
      await s.db.q
        .insertInto('file_blob')
        .values({ hash: fileHash(text), text, size: text.length })
        .execute()
    await s.db.q
      .updateTable('workspace_file')
      .set({ hash: fileHash(text), class: 'none' })
      .where('path', '=', SETTINGS)
      .execute()
    expect(await s.heldIn(key)).toEqual([])
    await s.write(key, NOTICE, type('notice', 'Bulletin'))
    await s.raised()
    await s.publish(key)
    expect(await s.version()).toBe('1.3.0')
  })

  test('that removed its settings is published at Main’s next version', async () => {
    const s = await opened()
    const key = await s.open('Sale')
    await s.files.write((await s.workspaces.byKey(key))?.id as number, SETTINGS, null, 'none')
    await s.raised()
    await s.ok(
      await s.merge(s.admin, key, { accept: [`file-removed:${SETTINGS}`, 'file-removed'] }),
    )
    expect(await s.version()).toBe('1.3.0')
  })

  test('open while another is published, takes Main’s version by Update from Main', async () => {
    const s = await opened()
    const key = await s.open('Sale')
    await s.write(key, SETTINGS, settings('1.0.0', URLS))
    await s.raised()
    expect(await s.plan(key)).toMatchObject({ files: { conflicts: [] } })
    const updated = await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/update`, {}))
    expect(await updated.json()).toMatchObject({ conflicts: [] })
    expect(await s.heldIn(key)).toEqual([SETTINGS])
    const own = (await s.files.held((await s.workspaces.byKey(key))?.id as number, SETTINGS))?.text
    expect(own).toBe(settings('1.2.0', URLS))
    await s.publish(key)
    expect(await s.version()).toBe('1.3.0')
    expect(s.main(SETTINGS)).toContain('hideTopLevel: false')
  })

  test('published with others in a release, each raises it once', async () => {
    const s = await opened()
    await s.raised()
    const one = await s.push('One', settings('1.0.0', URLS), { [NOTE]: type('note', 'Slip') })
    const two = await s.push('Two', settings('1.1.0'), { [NOTICE]: type('notice', 'Bulletin') })
    const release = await make(s, s.admin, 'January', [one.workspace, two.workspace])
    expect(release.conflicts).toEqual([])
    await s.ok(await releaseCall(s, s.admin, 'POST', `${release.key}/publish`))
    expect(await s.version()).toBe('1.4.0')
    expect(s.main(SETTINGS)).toContain('hideTopLevel: false')
    expect(s.main(NOTICE)).toContain('Bulletin')
  })

  for (const scheduled of [false, true])
    test(`approved${scheduled ? ' for a time' : ''}, is published after Main’s version moved on`, async () => {
      const s = await opened()
      const terms = await s.page('policy', 'Terms')
      const workspace = await s.open('CI')
      await s.write(workspace, SETTINGS, settings('0.9.0'))
      await s.write(workspace, NOTICE, type('notice', 'Bulletin'))
      await s.ok(await s.edit(terms, 'Terms new', workspace, s.admin))
      const at = new Date(Date.now() + 3 * 3600_000)
      await s.ok(
        await s.call(s.admin, 'POST', `${WORKSPACES}/${workspace}/send`, {
          accept: [],
          ...(scheduled ? { at: at.toISOString() } : { hold: true }),
        }),
        201,
      )
      await s.approve(s.people.legal, workspace, scheduled ? {} : { hold: true })
      await s.raised()
      if (scheduled) {
        const done = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
        expect(done.published).toEqual([workspace])
      } else await s.publish(workspace)
      expect(await s.version()).toBe('1.3.0')
      expect((await s.inMain(terms)).body).toBe('Terms new')
    })
})

describe(`undoing a publish (${dialectUnderTest}, story 927)`, () => {
  test('puts its settings back at Main’s next version, after others raised it too', async () => {
    const s = await opened()
    const staged = await s.push('CI', settings('1.0.0', URLS), { [NOTICE]: type('notice', 'New') })
    await s.publish(staged.workspace)
    const { items } = await s.admin.json<{ items: Array<{ id: string }> }>(`${API}/changes`)
    await s.raised()
    expect(await s.version()).toBe('1.3.0')
    await undone(s.admin, items[0]?.id as string)
    expect(await s.version()).toBe('2.0.0')
    expect(s.main(SETTINGS)).not.toContain('hideTopLevel')
    expect(s.main(NOTICE)).toContain("'Notice'")
    expect(s.main(NOTE)).toContain('Jottings')
  })
})

describe(`a server behind its database (${dialectUnderTest}, story 927)`, () => {
  const behind = async (s: Awaited<ReturnType<typeof opened>>) =>
    s.db.q
      .insertInto('schema_state')
      .values({
        version: '5.0.0',
        revision: 0,
        hash: 'x',
        status: 'current',
        synced_at: new Date().toISOString(),
      } as never)
      .execute()
  const SAID =
    'This server has to be restarted to take the types that were published, so nothing was changed.'

  test('is told what to do, and not of versions', async () => {
    const s = await opened()
    const { workspace } = await s.push('CI', settings('1.0.0'), { [NOTICE]: type('notice', 'New') })
    const memo = await s.page('note', 'Memo')
    const pages = await s.workspace('Pages', [[memo, 'Memo new']])
    await behind(s)
    const refused = await s.merge(s.admin, workspace, { accept: [] })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as Plan).blockers).toEqual([SAID])
    const alone = await s.merge(s.admin, pages, { accept: [] })
    const said = await alone.text()
    expect(alone.status, said).toBe(409)
    expect(said).toContain(SAID)
    expect(said).not.toContain('5.0.0')
  })

  test('publishes nothing at its time, and leaves it scheduled', async () => {
    const s = await opened()
    const key = await s.open('CI')
    await s.write(key, NOTICE, type('notice', 'Bulletin'))
    const at = new Date(Date.now() + 3 * 3600_000)
    await s.ok(await s.merge(s.admin, key, { accept: [], at: at.toISOString() }))
    await behind(s)
    const run = await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect([run.published, run.failed]).toEqual([[], []])
    expect((await s.viewOf(key, s.admin)).goLive).toMatchObject({ state: 'scheduled' })
  })
})

describe('schema.ts at another’s version (story 927)', () => {
  const upgraded = `  upgradedFrom: {
    version: '1.0.0',
    hash: 'x',
  },
`
  test.each([
    ['its own version', settings('1.0.0', URLS), settings('2.0.0'), settings('2.0.0', URLS)],
    [
      'what it was raised from goes',
      settings('1.0.0', upgraded),
      settings('2.0.0'),
      settings('2.0.0'),
    ],
    ['Main’s comes', settings('2.0.0'), settings('1.0.0', upgraded), settings('1.0.0', upgraded)],
    [
      'comments and nested versions are left',
      `// version: 'no'\n${settings('1.0.0', "  urls: { version: '7' },\n")}`,
      settings('2.0.0'),
      `// version: 'no'\n${settings('2.0.0', "  urls: { version: '7' },\n")}`,
    ],
    [
      'one that does not read',
      'export const settings = {}',
      settings('2.0.0'),
      'export const settings = {}',
    ],
  ])('%s', (_, text, main, expected) => {
    expect(atVersionOf(SETTINGS, text, main)).toBe(expected)
    expect(atVersionOf(NOTE, text, main)).toBe(text)
  })
})
