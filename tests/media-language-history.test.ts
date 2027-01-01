/**
 * Story 581: a language of a media item changed in a workspace, merged, discarded and undone,
 * and its history.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import {
  DE,
  EN,
  type MediaLanguageSite,
  mediaLanguageSite,
  WORKSPACES,
} from './support/media-languages.ts'
import { undone } from './support/undone.ts'

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async () => {
  const s = await mediaLanguageSite({ type: { varies: true } })
  open.push(s)
  const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
    await s.file(EN, 'en.png'),
    await s.file(DE, 'de.png'),
  ])
  const publish = (workspace: string) => s.send('POST', `${WORKSPACES}/${workspace}/publish`, {})
  return { ...s, key, publish }
}

describe(`a language of media in workspaces and history (${dialectUnderTest})`, () => {
  test('German changed there shows there alone, and merges past a change to English', async () => {
    const s = await site()
    const [en, de] = [await s.src(s.key, EN), await s.src(s.key, DE)]
    const workspace = await s.workspace()
    await s.save(s.key, { [DE]: 'Frühling' }, [await s.file(DE, 'spring.png')], { workspace })
    const theirs = await s.src(s.key, DE, { workspace })
    expect([await s.src(s.key, EN), await s.src(s.key, DE)]).toEqual([en, de])
    expect((await s.held(s.key)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
    expect(await s.src(s.key, EN, { workspace })).toBe(en)
    await s.save(s.key, { [EN]: 'Times' }, [await s.file(EN, 'times.png')])
    const newer = await s.src(s.key, EN)
    await s.done(await s.publish(workspace))
    expect((await s.held(s.key)).names).toEqual({ [EN]: 'Times', [DE]: 'Frühling' })
    expect([await s.src(s.key, EN), await s.src(s.key, DE)]).toEqual([newer, theirs])
    expect([await s.served(newer), await s.served(theirs)]).toEqual([200, 200])
  })

  test('German changed on both sides is a conflict, naming the language', async () => {
    const s = await site()
    const workspace = await s.workspace()
    await s.save(s.key, { [DE]: 'Zeiten' }, [await s.file(DE, 'spring.png')], { workspace })
    await s.save(s.key, { [DE]: 'Zeiten' }, [await s.file(DE, 'main.png')])
    const refused = await s.publish(workspace)
    expect(refused.status).toBe(409)
    const { conflicts } = (await refused.json()) as { conflicts: Array<{ field: string }> }
    expect(conflicts.map((c) => c.field)).toContain(`umbracoFile|${DE}|`)
    expect(conflicts.some((c) => c.field.includes(EN))).toBe(false)
  })

  test('an upload for one language discarded there goes, and no other', async () => {
    const s = await site()
    const workspace = await s.workspace()
    await s.save(s.key, { [DE]: 'Zeiten' }, [await s.file(DE, 'spring.png')], { workspace })
    const theirs = await s.src(s.key, DE, { workspace })
    await s.done(await s.send('DELETE', `${WORKSPACES}/${workspace}`), 204)
    for (let n = 0; n < 50 && s.stored(theirs); n++) await Bun.sleep(20)
    const files = [await s.src(s.key, EN), await s.src(s.key, DE)]
    expect([theirs, ...files].map(s.stored)).toEqual([false, true, true])
  })

  test('a merge undone puts back each language’s file', async () => {
    const s = await site()
    const before = [await s.src(s.key, EN), await s.src(s.key, DE)]
    const workspace = await s.workspace()
    await s.save(
      s.key,
      { [EN]: 'Spring', [DE]: 'Frühling' },
      [await s.file(EN, 'spring.png'), await s.file(DE, 'spring-de.png')],
      { workspace },
    )
    await s.done(await s.publish(workspace))
    const { items } = await s.h.json<{ items: Array<{ id: string }> }>(CHANGES)
    await undone(s.h, String(items[0]?.id))
    expect([await s.src(s.key, EN), await s.src(s.key, DE)]).toEqual(before)
    expect((await s.held(s.key)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
    expect(await Promise.all(before.map((src) => s.served(src)))).toEqual([200, 200])
  })

  test('history says which language changed, and one rolled back leaves the others', async () => {
    const s = await site()
    await s.save(s.key, { [DE]: 'Neu' }, s.text('altText', { [DE]: 'Neu' }))
    await s.save(s.key, { [EN]: 'Times' }, s.text('altText', { [EN]: 'Times' }))
    const repo = s.repo()
    const history = await repo.history(s.key)
    const changed = history?.versions.map((version) => JSON.stringify(version))
    expect(changed?.at(-1)).toContain(EN)
    expect(changed?.at(-1)).not.toContain(DE)
    expect(changed?.at(-2)).toContain(DE)
    const first = (await repo.versions(s.key)).at(-1)
    await repo.rollback(String(first?.id), { scope: { cultures: [DE] } })
    const { names, values } = await s.held(s.key)
    expect(names).toEqual({ [EN]: 'Times', [DE]: 'Zeiten' })
    expect(values[`altText@${EN}`]).toBe('Times')
    expect(values[`altText@${DE}`]).toBeUndefined()
  })
})
