/**
 * Story 921: a rollback in a workspace restores the name each language had at the version, and a
 * media version from before its type varied says the name it had.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'
import { DA, EN } from './support/language-site.ts'
import { DE, FR, mediaLanguageSite } from './support/media-languages.ts'
import { API, type Kind, versionNamesSite } from './support/version-names.ts'

setDefaultTimeout(60_000)

const open: Array<{ close(): Promise<void> }> = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

/** An item in a workspace, renamed in Danish alone and then in both. */
async function renamed(kind: Kind) {
  const s = await versionNamesSite(kind)
  open.push(s)
  const editor = await signInAsGroup(s.h, 'editor')
  open.push({ close: () => editor.db.close().catch(() => {}) })
  await s.save({ [EN]: 'Home', [DA]: 'Hjem' })
  const spring = await s.opened('Spring', editor)
  await s.save({ [EN]: 'Spring', [DA]: 'Hjem' }, spring, editor)
  await s.save({ [DA]: 'Forår' }, spring, editor)
  const danish = (await s.versions(spring)).at(-1) as string
  await s.save({ [EN]: 'Early', [DA]: 'Tidligt' }, spring, editor)
  const history = `${API}/history/content/versions/${danish}`
  /** The names rolling back to the Danish version says it changes: now, and then. */
  const said = async () => {
    const answer = await s.ok(
      await s.call('GET', `${history}/rolls-back`, undefined, spring, editor),
    )
    const { rows } = (await answer.json()) as {
      rows: Array<{ property: string; culture: string; now: string; atVersion: string }>
    }
    return rows
      .filter((r) => r.property === '@name')
      .map((r) => [r.culture, r.now, r.atVersion])
      .sort()
  }
  const back = (body: unknown = {}, who = editor) =>
    s.call('POST', `${history}/rollback`, body, spring, who)
  const here = () => s.now(spring, editor)
  return { ...s, editor, spring, danish, said, back, here }
}

describe.each(['document', 'element'] as const)(
  `rolling back in a workspace: %s (${dialectUnderTest})`,
  (kind) => {
    test('to a version saved in one language, each has its name back, as is said first', async () => {
      const s = await renamed(kind)
      expect(await s.said()).toEqual([
        [DA, 'Tidligt', 'Forår'],
        [EN, 'Early', 'Spring'],
      ])
      await s.ok(await s.back())
      expect(await s.here()).toEqual({ [EN]: 'Spring', [DA]: 'Forår' })
      expect(await s.said()).toEqual([])
      expect(await s.now()).toEqual({ [EN]: 'Home', [DA]: 'Hjem' })
      await s.publish(s.spring, s.editor)
      expect(await s.now()).toEqual({ [EN]: 'Spring', [DA]: 'Forår' })
    })

    test('one language, or chosen fields, restore only what they name', async () => {
      const s = await renamed(kind)
      await s.ok(await s.back({ cultures: [DA] }))
      expect(await s.here()).toEqual({ [EN]: 'Early', [DA]: 'Forår' })
      await s.ok(await s.back({ properties: [{ alias: 'title', culture: EN }] }))
      expect(await s.here()).toEqual({ [EN]: 'Early', [DA]: 'Forår' })
      await s.ok(await s.back({ properties: [{ alias: '@name', culture: EN }] }))
      expect(await s.here()).toEqual({ [EN]: 'Spring', [DA]: 'Forår' })
    })

    test('a language the version had no name in keeps the one it has', async () => {
      const s = await versionNamesSite(kind)
      open.push(s)
      const spring = await s.opened()
      await s.save({ [EN]: 'Spring' }, spring)
      const english = (await s.versions(spring)).at(-1)
      await s.save({ [EN]: 'Early', [DA]: 'Tidligt' }, spring)
      // A name Main has given since is no name the workspace's version had.
      await s.save({ [EN]: 'Home', [DA]: 'Hoved' })
      await s.ok(
        await s.call('POST', `${V1}/${kind}-version/${english}/rollback`, undefined, spring),
      )
      expect(await s.now(spring)).toEqual({ [EN]: 'Spring', [DA]: 'Tidligt' })
    })

    test('someone who has Danish alone is held to it', async () => {
      const s = await renamed(kind)
      const groups = new UserGroupRepository(s.db)
      const group = (await groups.byAlias('editor')) as NonNullable<
        Awaited<ReturnType<typeof groups.byAlias>>
      >
      await groups.save({ ...group, hasAccessToAllLanguages: false, languages: [DA] })
      const refused = await s.back()
      expect(refused.status).toBe(403)
      expect(await refused.text()).toContain(EN)
      expect(await s.here()).toEqual({ [EN]: 'Early', [DA]: 'Tidligt' })
      expect((await s.back({ properties: [{ alias: '@name', culture: EN }] })).status).toBe(403)
      await s.ok(await s.back({ cultures: [DA] }))
      expect(await s.here()).toEqual({ [EN]: 'Early', [DA]: 'Forår' })
    })
  },
)

describe(`a media version from before its type varied (${dialectUnderTest})`, () => {
  /** An item renamed, whose type then varies, and renamed in two languages. */
  async function varied() {
    const s = await mediaLanguageSite({ type: { varies: false } })
    open.push(s)
    const key = await s.create('Hours', [await s.file(null, 'hours.png')])
    await s.save(key, 'Times', [])
    await s.retype({ varies: true })
    await s.save(key, { [EN]: 'Today', [DE]: 'Heute' }, [await s.file(DE, 'de.png')])
    const versions = (await s.repo().versions(key)).map(({ id }) => String(id)).reverse()
    const path = `${BACKOFFICE}/crombolo/api/media-history/${key}`
    const names = async (version: string | undefined) =>
      Object.fromEntries(
        ((await s.repo().atVersion(version as string))?.document.variants ?? []).map((v) => [
          v.culture ?? 'all',
          v.name,
        ]),
      )
    const back = (version: string | undefined, cultures?: string[], workspace?: string) =>
      s.send(
        'POST',
        `${path}/versions/${version}/rollback`,
        cultures ? { cultures } : {},
        workspace ? { workspace } : {},
      )
    return { ...s, key, versions, path, names, back }
  }

  test('says the name it had, and so does comparing it', async () => {
    const s = await varied()
    const [first] = s.versions
    expect(await s.names(first)).toEqual({ [EN]: 'Hours' })
    expect(await s.names(s.versions[1])).toEqual({ [EN]: 'Times' })
    expect(await s.names(s.versions.at(-1))).toEqual({ [EN]: 'Today', [DE]: 'Heute' })
    const { rows } = await s.h.json<{
      rows: Array<{ property: string; culture: string | null; from: unknown; to: unknown }>
    }>(`${s.path}/compare?from=${first}`)
    expect(
      rows
        .filter((r) => r.property === '@name')
        .map((r) => [r.culture, r.from, r.to])
        .sort(),
    ).toEqual([
      [DE, null, 'Heute'],
      [EN, 'Hours', 'Today'],
    ])
  })

  test('is restored as before: each language keeps its name, and one the item is not in is refused', async () => {
    const s = await varied()
    const [first] = s.versions
    const spring = await s.workspace()
    for (const workspace of [spring, undefined]) {
      const where = workspace ? { workspace } : {}
      const refused = await s.back(first, [FR], workspace)
      expect([refused.status, await refused.text()]).toEqual([
        400,
        expect.stringContaining(`It was not in ${FR} then.`),
      ])
      await s.done(await s.back(first, [DE], workspace))
      await s.done(await s.back(first, undefined, workspace))
      expect((await s.held(s.key, where)).names).toEqual({ [EN]: 'Today', [DE]: 'Heute' })
      expect(await s.src(s.key, EN, where)).toContain('hours.png')
    }
  })
})
