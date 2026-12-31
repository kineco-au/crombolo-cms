/**
 * Story 980: an import staged into a workspace keeps what was changed in Main since the last one,
 * as one straight to Main does, and stops where both changed the same thing.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { contentCheck, contentImport, importStager } from '@crombolo/cli'
import { WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { closeSites, importingSite, type TypeAlias, WAYS } from './support/import-ways.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)

const API = `${BACKOFFICE}/crombolo/api`
type Site = Awaited<ReturnType<typeof importingSite>>
type Asked = Partial<Parameters<typeof contentImport>[1]>
interface Stager {
  publishes?: boolean
  workspace?: string
  editable?: boolean
}

/** Each difference compared, with nothing answered. */
const UNANSWERED: Asked = { resolveAll: undefined }

const through = async <T>(
  s: Site,
  asked: Stager,
  run: (stage: ReturnType<typeof importStager>['stage']) => Promise<T>,
) => {
  const stager = importStager(s.h.server.config, { server: s.h.server, publishes: true, ...asked })
  return run(stager.stage).finally(async () => {
    await stager.close()
    await s.h.server.poll()
  })
}
/** An import as it is asked for, whatever comes of it. */
const attempt = (s: Site, bundle: string, options: Asked = {}, stager: Stager = {}) =>
  through(s, stager, (stage) =>
    contentImport(s.h.server.config, {
      bundle,
      publish: true,
      backupTaken: true,
      server: s.h.server,
      stage,
      ...options,
    }),
  )
const checked = (s: Site, bundle: string, options: Asked = {}) =>
  through(s, {}, (stage) =>
    contentCheck(s.h.server.config, { bundle, publish: true, stage, ...options }),
  )
/** What stopped it, as `Item: field`. */
const stops = (result: {
  check: {
    outstanding: Array<{ code: string; subjectName: string | null; propertyAlias: string | null }>
  }
}) => result.check.outstanding.map((f) => `${f.subjectName}: ${f.propertyAlias ?? f.code}`).sort()
const noted = (result: Awaited<ReturnType<typeof attempt>>) =>
  (result.staged?.notes ?? result.notes ?? []).join('\n')

const post = async (s: Site, path: string, body: unknown = {}) => {
  const response = await s.h.call(`${API}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  expect(response.status, text).toBeLessThan(300)
  await s.h.server.poll()
  return text ? JSON.parse(text) : {}
}
const publishWorkspace = (s: Site, key: string) => post(s, `workspaces/${key}/publish`)

/** Saves over what is there and publishes it, as an editor's change to Main. */
const edit = async (s: Site, type: TypeAlias, key: string, fields: Parameters<Site['save']>[1]) => {
  await s.save(key, fields)
  if (type !== 'photo') await s.publish(key)
}

for (const way of WAYS)
  describe(`an import after another, ${way} (story 980, ${dialectUnderTest})`, () => {
    for (const type of ['plain', 'quote', 'photo'] as const) {
      /** An item an import brought, and a file with another title and another name. */
      const brought = async () => {
        const s = await importingSite(way)
        const key = await s.make(type, { name: 'Item', title: 'First', intro: 'First' })
        const first = await s.file()
        await edit(s, type, key, { name: 'Next', title: 'Second' })
        const second = await s.file()
        await edit(s, type, key, { name: 'Before', title: 'Before', intro: 'Before' })
        await s.take(first)
        expect(await s.draft(key)).toEqual({ name: 'Item', title: 'First', intro: 'First' })
        return { s, key, first, second }
      }

      test(`what an editor changed is kept, and what the file changed is taken (${type})`, async () => {
        const { s, key, first, second } = await brought()
        await edit(s, type, key, { intro: 'Editor' })
        await s.take(first, UNANSWERED, true)
        expect(await s.draft(key)).toEqual({ name: 'Item', title: 'First', intro: 'Editor' })
        const result = await s.take(second, UNANSWERED)
        expect(await s.draft(key)).toEqual({ name: 'Next', title: 'Second', intro: 'Editor' })
        if (way !== 'straight to Main') expect(noted(result)).toContain('intro stays as it is')
      })

      test(`what both changed stops it, naming each, until it is answered (${type})`, async () => {
        const { s, key, second } = await brought()
        await edit(s, type, key, { name: 'Editor', title: 'Editor' })
        const here = await s.draft(key)
        const refused = await attempt(s, second)
        expect(stops(refused)).toEqual(['Next: @name', 'Next: title'])
        expect(refused.staged).toBeUndefined()
        expect(stops(await checked(s, second))).toEqual(stops(refused))
        expect(await s.draft(key)).toEqual(here)
        await s.take(second, {
          ...UNANSWERED,
          resolutions: { [key]: { title: 'take-bundle', '@name': 'keep-local' } },
        })
        expect(await s.draft(key)).toEqual({ name: 'Editor', title: 'Second', intro: 'First' })
        await edit(s, type, key, { title: 'Again' })
        await s.take(second, UNANSWERED, true)
        expect((await s.draft(key))?.title).toBe('Again')
        await s.take(second)
        expect(await s.draft(key)).toEqual({ name: 'Next', title: 'Second', intro: 'First' })
      })
    }

    test('a place an editor gave is kept, one the file gives is taken, and both stop it', async () => {
      const s = await importingSite(way)
      const [news, blog, shop] = [
        await s.make('plain', { name: 'News' }),
        await s.make('plain', { name: 'Blog' }),
        await s.make('plain', { name: 'Shop' }),
      ]
      const story = await s.make('plain', { name: 'Story' }, { parent: news })
      const inNews = await s.file()
      await s.misplace(story, blog)
      const inBlog = await s.file()
      await s.take(inNews)
      expect(await s.names('plain', news)).toEqual(['Story'])
      await s.misplace(story, shop)
      await s.take(inNews, UNANSWERED, true)
      expect(await s.names('plain', shop)).toEqual(['Story'])
      expect(stops(await attempt(s, inBlog))).toEqual(['Story: @parent'])
      await s.misplace(story, news)
      await s.take(inBlog, UNANSWERED)
      expect(await s.names('plain', blog)).toEqual(['Story'])
    })
  })

const STAGED = 'staged and published'

describe(`what a staged import remembers (story 980, ${dialectUnderTest})`, () => {
  /** An item, a file of it as it was made, and Main's title since. */
  const site = async () => {
    const s = await importingSite(STAGED)
    const key = await s.make('plain', { name: 'Item', title: 'File', intro: 'File' })
    const file = await s.file()
    await edit(s, 'plain', key, { title: 'Here' })
    return { s, key, file }
  }

  for (const type of ['plain', 'photo', 'quote'] as const)
    test(`an order an editor gave is kept, one the file gives is taken, and both stop it (${type})`, async () => {
      const s = await importingSite(STAGED)
      const keys: string[] = []
      for (const name of ['A', 'B', 'C']) keys.push(await s.make(type, { name }))
      const [a, b, c] = keys as [string, string, string]
      const abc = await s.file()
      await s.sort(type, null, [c, a, b])
      const cab = await s.file()
      await s.take(abc)
      expect(await s.names(type, null)).toEqual(['A', 'B', 'C'])
      await s.sort(type, null, [b, a, c])
      await s.take(abc, UNANSWERED, true)
      expect(await s.names(type, null)).toEqual(['B', 'A', 'C'])
      const refused = await attempt(s, cab)
      expect(refused.staged).toBeUndefined()
      expect(new Set(refused.check.outstanding.map((f) => f.propertyAlias))).toEqual(
        new Set(['@parent']),
      )
      expect(await s.names(type, null)).toEqual(['B', 'A', 'C'])
      await s.sort(type, null, [a, b, c])
      await s.take(cab, UNANSWERED)
      expect(await s.names(type, null)).toEqual(['C', 'A', 'B'])
    })

  test('the first takes the file’s side, and lists what it replaced in the check, the answer and the workspace', async () => {
    const { s, key, file } = await site()
    const check = await checked(s, file)
    expect(check.check.outstanding).toEqual([])
    expect(check.clean).toBe(true)
    const says = check.check.findings.filter((f) => f.code === 'replaced-here')
    expect(says.map((f) => f.message)).toEqual([expect.stringContaining('title')])
    expect(says[0]?.message).not.toContain('intro')
    const result = await attempt(s, file, {}, { publishes: false })
    expect(noted(result)).toContain(says[0]?.message as string)
    const workspace = result.staged?.workspace?.key as string
    const plan = await s.h.json<{ notes?: Array<{ says: string }> }>(
      `${API}/workspaces/${workspace}/publish`,
    )
    expect(plan.notes?.map((n) => n.says)).toContain(says[0]?.message as string)
    expect((await s.draft(key))?.title).toBe('Here')
    await publishWorkspace(s, workspace)
    expect((await s.draft(key))?.title).toBe('File')
  })

  test('nothing until its workspace is published, nor once that is discarded', async () => {
    const { s, key, file } = await site()
    const { staged } = await attempt(s, file, {}, { publishes: false })
    const again = await checked(s, file)
    expect(again.check.findings.map((f) => f.code)).toContain('replaced-here')
    const workspaces = new WorkspaceRepository(s.db)
    const id = (await workspaces.byKey(staged?.workspace?.key as string))?.id as number
    await workspaces.discard(id)
    await s.take(file, UNANSWERED)
    expect((await s.draft(key))?.title).toBe('File')
    await edit(s, 'plain', key, { title: 'Editor' })
    await s.take(file, UNANSWERED, true)
    expect((await s.draft(key))?.title).toBe('Editor')
  })

  test.each(['straight to Main', 'in a workspace'])(
    'it is forgotten once its publish is undone %s, and remembered again when that is',
    async (where) => {
      const { s, key, file } = await site()
      const published = (await s.take(file, UNANSWERED)).staged?.publishedToMain?.changeId as string
      const undo = async (change: string) => {
        const inWorkspace = where === 'in a workspace'
        const done = await post(s, `changes/${change}/revert`, { inWorkspace })
        if (!inWorkspace) return done.revertId as string
        return (await publishWorkspace(s, done.undoWorkspace.key)).changeId as string
      }
      const undone = await undo(published)
      expect((await s.draft(key))?.title).toBe('Here')
      const check = await checked(s, file)
      expect(check.check.findings.map((f) => f.code)).toContain('replaced-here')
      await undo(undone)
      expect((await s.draft(key))?.title).toBe('File')
      await edit(s, 'plain', key, { title: 'Editor' })
      await s.take(file, UNANSWERED, true)
      expect((await s.draft(key))?.title).toBe('Editor')
    },
  )

  test('one that finds nothing to change remembers that the file and Main are alike', async () => {
    const s = await importingSite(STAGED)
    const key = await s.make('plain', { name: 'Item', title: 'File' })
    const file = await s.file()
    await checked(s, file)
    await s.take(file, UNANSWERED, true)
    await edit(s, 'plain', key, { title: 'Editor' })
    await s.take(file, UNANSWERED, true)
    expect((await s.draft(key))?.title).toBe('Editor')
  })

  test('what people changed in its workspace before it was published is theirs', async () => {
    const { s, key, file } = await site()
    const { staged } = await attempt(s, file, {}, { publishes: false, editable: true })
    const workspace = staged?.workspace?.key as string
    const id = (await new WorkspaceRepository(s.db).byKey(workspace))?.id as number
    await s.save(key, { title: 'Reviewed' }, null, null, id)
    await publishWorkspace(s, workspace)
    expect((await s.draft(key))?.title).toBe('Reviewed')
    await s.take(file, UNANSWERED, true)
    expect((await s.draft(key))?.title).toBe('Reviewed')
  })

  test('what it refers to that is not here is named, where straight to Main it stops', async () => {
    const s = await importingSite(STAGED)
    const other = await s.make('plain', { name: 'Other' })
    const link = `umb://document/${other.replaceAll('-', '')}`
    const key = await s.make('plain', { name: 'Item', title: link })
    const file = await s.packageOf([key])
    await s.remove(other)
    await edit(s, 'plain', key, { title: 'Here' })
    const result = await attempt(s, file, {}, { publishes: false })
    expect(noted(result)).toContain(`a value on "Item" refers to ${other}, which is not here`)
    const plan = await s.h.json<{ notes?: Array<{ says: string }> }>(
      `${API}/workspaces/${result.staged?.workspace?.key}/publish`,
    )
    expect(plan.notes?.map((n) => n.says).join()).toContain(other)
  })

  test('kept edits are measured the same way', async () => {
    const { s, key, file } = await site()
    await s.take(file, UNANSWERED)
    await edit(s, 'plain', key, { title: 'Editor' })
    const result = await attempt(
      s,
      file,
      { keepEdits: true },
      { workspace: 'Deploy', publishes: false },
    )
    expect(result.staged).toBeNull()
    expect((await s.draft(key))?.title).toBe('Editor')
  })
})
