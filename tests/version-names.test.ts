/** Story 917: an earlier version of a page or a Library item says the names it had. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { compareVersions, rollsBack } from '../packages/server/src/page-history.ts'
import { unpackChange } from '../packages/server/src/remote-changes.ts'
import { pageVersion } from '../packages/server/src/undo.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'

setDefaultTimeout(60_000)

const API = `${BACKOFFICE}/crombolo/api`
const open: Array<{ close(): Promise<void> }> = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

type Names = Record<string, string>
type Kind = 'document' | 'element'

async function site(kind: Kind, varies = true) {
  const s = await languageSite({ varies: kind === 'document' && varies, workspaces: true })
  open.push(s)
  const typeKey = kind === 'document' ? s.typeKey : s.elementKey
  if (kind === 'element' && varies) await s.vary(true, true, typeKey)
  const call = (method: string, path: string, body?: unknown, workspace?: string) =>
    s.h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const model = (names: Names | string) => {
    const each = typeof names === 'string' ? [[null, names] as const] : Object.entries(names)
    return {
      values: each.map(([culture]) => ({ alias: 'title', culture, segment: null, value: 'Same' })),
      variants: each.map(([culture, name]) => ({ culture, segment: null, name })),
    }
  }
  const made = await ok(
    await call('POST', `${V1}/${kind}`, {
      documentType: { id: typeKey },
      parent: null,
      ...model(varies ? { [EN]: 'Home' } : 'Home'),
    }),
    201,
  )
  const key = made.headers.get('umb-generated-resource') as string
  const save = async (names: Names | string, workspace?: string) =>
    ok(await call('PUT', `${V1}/${kind}/${key}`, model(names), workspace))
  const repo = () => new DocumentRepository(s.db, { kind, nodeState: s.h.server.schema.nodeState })
  /** Its versions, oldest first: Main's, and a workspace's own. */
  const versions = async (workspace?: string) => {
    const opened = workspace && (await new WorkspaceRepository(s.db).byKey(workspace))
    const here = opened ? repo().inWorkspace(opened.id) : repo()
    return (await here.versionsHere(key))
      .map(({ id }) => String(id))
      .sort((a, b) => Number(a) - Number(b))
  }
  const namesIn = async (version: string, workspace?: string): Promise<Names> => {
    const { variants } = (await (
      await ok(await call('GET', `${V1}/${kind}-version/${version}`, undefined, workspace))
    ).json()) as { variants: Array<{ culture: string | null; name: string }> }
    return Object.fromEntries(variants.map((v) => [v.culture ?? 'all', v.name]))
  }
  const allNames = async (workspace?: string) => {
    const said: Names[] = []
    for (const version of await versions(workspace)) said.push(await namesIn(version, workspace))
    return said
  }
  const now = async (workspace?: string) => {
    const { variants } = (await (
      await ok(await call('GET', `${V1}/${kind}/${key}`, undefined, workspace))
    ).json()) as { variants: Array<{ culture: string; name: string }> }
    return Object.fromEntries(variants.map((v) => [v.culture, v.name]))
  }
  const opened = async (name = 'Spring') =>
    (
      (await (await ok(await call('POST', `${API}/workspaces`, { name }), 201)).json()) as {
        key: string
      }
    ).key
  const publish = async (workspace: string) =>
    (
      (await (
        await ok(await call('POST', `${API}/workspaces/${workspace}/publish`, {}))
      ).json()) as { changeId: string }
    ).changeId
  return {
    ...s,
    kind,
    key,
    call,
    ok,
    save,
    repo,
    versions,
    namesIn,
    allNames,
    now,
    opened,
    publish,
  }
}

describe.each(['document', 'element'] as const)(
  `a version's names: %s (${dialectUnderTest})`,
  (kind) => {
    test('each says the names it had, and none of a language added since', async () => {
      const s = await site(kind)
      await s.save({ [EN]: 'Start' })
      await s.save({ [EN]: 'Start', [DA]: 'Hjem' })
      await s.save({ [EN]: 'Start', [DA]: 'Forside' })
      await s.save({ [EN]: 'Welcome' })
      expect(await s.allNames()).toEqual([
        { [EN]: 'Home' },
        { [EN]: 'Start' },
        { [EN]: 'Start', [DA]: 'Hjem' },
        { [EN]: 'Start', [DA]: 'Forside' },
        { [EN]: 'Welcome', [DA]: 'Forside' },
      ])
    })

    test('in a workspace, its own versions and Main’s, one saved in one language too', async () => {
      const s = await site(kind)
      await s.save({ [EN]: 'Home', [DA]: 'Hjem' })
      const spring = await s.opened()
      await s.save({ [EN]: 'Spring', [DA]: 'Hjem' }, spring)
      await s.save({ [DA]: 'Forår' }, spring)
      await s.save({ [EN]: 'Early spring', [DA]: 'Tidligt forår' }, spring)
      // Main's own rename, after the workspace began, is no version of the workspace's.
      await s.save({ [EN]: 'Main', [DA]: 'Hoved' })
      const said = await s.allNames(spring)
      const own: Names[] = [
        { [EN]: 'Home' },
        { [EN]: 'Home', [DA]: 'Hjem' },
        { [EN]: 'Spring', [DA]: 'Hjem' },
        { [EN]: 'Spring', [DA]: 'Forår' },
        { [EN]: 'Early spring', [DA]: 'Tidligt forår' },
      ]
      for (const names of own) expect(said).toContainEqual(names)
      expect((await s.allNames()).at(-1)).toEqual({ [EN]: 'Main', [DA]: 'Hoved' })
    })

    test('one kept without names, or with some of them, still reads', async () => {
      const s = await site(kind)
      await s.save({ [EN]: 'Start', [DA]: 'Hjem' })
      await s.save({ [EN]: 'Welcome', [DA]: 'Forside' })
      await s.save({ [EN]: 'Today', [DA]: 'I dag' })
      const [first, second, third] = await s.versions()
      const drop = (version: string | undefined) =>
        s.db.q
          .deleteFrom('content_version_culture_variation')
          .where('version_id', '=', Number(version))
      await drop(first).execute()
      expect(await s.namesIn(first as string)).toEqual({ [EN]: 'Home' })
      const danish = await s.db.q
        .selectFrom('language')
        .select('id')
        .where('iso_code', '=', DA)
        .executeTakeFirstOrThrow()
      // As a release before 0.116 kept one saved in English alone.
      await drop(third).where('language_id', '=', Number(danish.id)).execute()
      expect(await s.namesIn(third as string)).toEqual({ [EN]: 'Welcome', [DA]: 'Hjem' })
      await drop(third).execute()
      expect(await s.namesIn(third as string)).toEqual({ [EN]: 'Welcome', [DA]: 'Hjem' })
      expect(await s.namesIn(second as string)).toEqual({ [EN]: 'Start', [DA]: 'Hjem' })
    })

    test('one from before its type varied says its one name in the default language', async () => {
      const s = await site(kind, false)
      await s.save('Start')
      await s.vary(true, true, kind === 'document' ? s.typeKey : s.elementKey)
      await s.save({ [EN]: 'Welcome', [DA]: 'Velkommen' })
      expect(await s.allNames()).toEqual([
        { [EN]: 'Home' },
        { [EN]: 'Start' },
        { [EN]: 'Welcome', [DA]: 'Velkommen' },
      ])
      const [first, , third] = await s.versions()
      const rows = (await compareVersions(s.db, s.key, first, third))?.rows
      expect(rows?.filter((r) => r.property === '@name')).toMatchObject([
        { culture: DA, from: null, to: 'Velkommen' },
        { culture: EN, from: 'Home', to: 'Welcome' },
      ])
      // It keeps the names it has, as rolling back to it always has.
      const says = await rollsBack(s.db, first as string)
      expect(says?.rows.filter((r) => r.property === '@name')).toEqual([])
      await s.ok(await s.call('POST', `${V1}/${kind}-version/${first}/rollback`))
      expect(await s.now()).toEqual({ [EN]: 'Welcome', [DA]: 'Velkommen' })
    })

    test('comparing, and the version as the command line reads it, say a rename in one language', async () => {
      const s = await site(kind)
      await s.save({ [EN]: 'Home', [DA]: 'Hjem' })
      await s.save({ [EN]: 'Home', [DA]: 'Forside' })
      const [, second, third] = await s.versions()
      for (const to of [third, undefined])
        expect(
          (await compareVersions(s.db, s.key, second, to))?.rows.filter((r) => !r.same),
        ).toMatchObject([{ property: '@name', culture: DA, from: 'Hjem', to: 'Forside' }])
      expect(await pageVersion(s.db, second as string)).toMatchObject({
        name: 'Home',
        names: { [EN]: 'Home', [DA]: 'Hjem' },
      })
      await s.save({ [EN]: 'Welcome', [DA]: 'Forside' })
      expect((await pageVersion(s.db, second as string))?.name).toBe('Home')
    })

    test('rolling back gives the names back, one language alone too', async () => {
      const s = await site(kind)
      await s.save({ [EN]: 'Home', [DA]: 'Hjem' })
      await s.save({ [EN]: 'Start', [DA]: 'Forside' })
      const [, second] = await s.versions()
      const [first] = await s.versions()
      const said = async (version: string | undefined) =>
        (await rollsBack(s.db, version as string))?.rows
          .filter((r) => r.property === '@name')
          .map((r) => [r.culture, r.now, r.atVersion])
      expect(await said(second)).toEqual([
        [DA, 'Forside', 'Hjem'],
        [EN, 'Start', 'Home'],
      ])
      expect(await said(first)).toEqual([[EN, 'Start', 'Home']])
      const back = `${V1}/${kind}-version/${second}/rollback`
      await s.ok(await s.call('POST', `${back}?culture=${DA}`))
      expect(await s.now()).toEqual({ [EN]: 'Start', [DA]: 'Hjem' })
      await s.ok(await s.call('POST', back))
      expect(await s.now()).toEqual({ [EN]: 'Home', [DA]: 'Hjem' })
    })
  },
)

describe(`a change that renames a page in one language (${dialectUnderTest})`, () => {
  async function renamed() {
    const s = await site('document')
    await s.save({ [EN]: 'Home', [DA]: 'Hjem' })
    const spring = await s.opened()
    await s.save({ [EN]: 'Home', [DA]: 'Forår' }, spring)
    return { ...s, change: await s.publish(spring) }
  }

  test('is sent to another site from the name it had', async () => {
    const s = await renamed()
    await s.save({ [EN]: 'Later', [DA]: 'Senere' })
    const sent = await s.h.server.fetch(
      new Request(`${ORIGIN}${API}/changes/${s.change}/bundle`, {
        headers: { authorization: `Bearer ${await s.h.bearer()}` },
      }),
    )
    expect(sent.status, sent.status === 200 ? '' : await sent.clone().text()).toBe(200)
    const dir = mkdtempSync(join(process.cwd(), 'output', 'version-names-'))
    dirs.push(dir)
    const file = join(dir, 'change.tgz')
    writeFileSync(file, new Uint8Array(await sent.arrayBuffer()))
    const [page] = (await unpackChange(file)).change.pages
    expect(page?.before?.names).toEqual({ [EN]: 'Home', [DA]: 'Hjem' })
    expect(page?.after?.names).toEqual({ [EN]: 'Home', [DA]: 'Forår' })
  })

  test('is told as that in Changes, and undone', async () => {
    const s = await renamed()
    const { items } = await s.h.json<{ items: Array<{ id: string }> }>(
      `${API}/history/content/${s.key}/changes`,
    )
    const found = await s.h.json<{
      compared: { rows: Array<{ property: string; culture: string; same: boolean }> }
    }>(`${API}/history/content/${s.key}/changes/${items[0]?.id}`)
    expect(found.compared.rows.filter((r) => !r.same)).toMatchObject([
      { property: '@name', culture: DA, from: 'Hjem', to: 'Forår' },
    ])
    await s.ok(await s.call('POST', `${API}/changes/${s.change}/revert`, {}))
    expect(await s.now()).toEqual({ [EN]: 'Home', [DA]: 'Hjem' })
  })

  test('is opened again in a workspace with the name it gave', async () => {
    const s = await renamed()
    const { workspace } = (await (
      await s.ok(await s.call('POST', `${API}/changes/${s.change}/revert`, { toWorkspace: true }))
    ).json()) as { workspace: string }
    expect(await s.now(workspace)).toEqual({ [EN]: 'Home', [DA]: 'Forår' })
  })
})
