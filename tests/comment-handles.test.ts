/**
 * Story 869: people are mentioned in a comment by their handle, picked or typed by hand; the
 * mention stays theirs when a handle changes hands, and what was written before stays as it was.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api`
const COMMENTS = `${API}/comments`

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

interface Thread {
  id: string
  comments: Array<{
    id: string
    text: string
    mentions: Array<{ key: string; name: string; handle: string | null }>
  }>
}

const cleanUps: Array<() => unknown> = []
afterEach(async () => {
  while (cleanUps.length > 0) await cleanUps.pop()?.()
})

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'comment-handles-'))
  cleanUps.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main>Hello</main>\n',
  })
  const admin = await signedInServer({
    eachPublished: true,
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  cleanUps.push(() => admin.db.close())
  const db = admin.server.db
  const users = new UserRepository(db)
  const sam = await signInAsGroup(admin, 'writer', 'sam@example.com')
  const kit = await signInAsGroup(admin, 'writer', 'kit@example.com')
  await signInAsGroup(admin, 'writer', 'tomreyes@example.com')
  // In no group, so opens no page.
  await users.create({
    key: crypto.randomUUID(),
    name: 'Grace',
    userName: 'grace@example.com',
    email: 'grace@example.com',
    kind: 'Default',
    groupKeys: [],
    languageIsoCode: null,
  })
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const created = await admin.post(`${V1}/document`, {
    documentType: { id: typeKey },
    template: null,
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const page = created.headers.get('umb-generated-resource') as string

  const call = (by: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { cookie: by.cookie(), origin: ORIGIN, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const ok = async <T>(asked: Response | Promise<Response>): Promise<T> => {
    const answer = await asked
    expect(answer.status, await answer.clone().text()).toBeLessThan(300)
    return (answer.status === 204 ? undefined : await answer.json()) as T
  }
  const say = (text: string, mentions?: string[]) =>
    call(sam, 'POST', COMMENTS, { page, text, ...(mentions ? { mentions } : {}) })
  const said = async (text: string, mentions?: string[]) =>
    (await ok<Thread>(say(text, mentions))).comments[0] as Thread['comments'][number]
  const edit = async (id: string, text: string, mentions?: string[]) =>
    (
      await ok<Thread>(
        call(sam, 'PUT', `${COMMENTS}/${id}`, { text, ...(mentions ? { mentions } : {}) }),
      )
    ).comments[0] as Thread['comments'][number]
  const read = async (id: string) =>
    (await ok<{ threads: Thread[] }>(call(sam, 'GET', `${COMMENTS}?page=${page}`))).threads
      .flatMap((t) => t.comments)
      .find((c) => c.id === id)
  const key = async (login: string) =>
    (await users.byUserName(`${login}@example.com`))?.key as string
  const rename = async (login: string, handle: string) =>
    expect(await users.setHandle(await key(login), handle)).toBe('changed')
  return { admin, sam, kit, db, users, page, call, ok, say, said, edit, read, key, rename }
}

const refusal = async (answer: Response) => {
  expect(answer.status).toBe(400)
  return ((await answer.json()) as { message: string }).message
}

describe(`mentioning by handle (${dialectUnderTest})`, () => {
  test('one typed by hand mentions the person, in any case; nobody’s is text', async () => {
    const s = await site()
    const comment = await s.said(
      '@Kit and @tomreyes, not @nobody or me@tomreyes.example, says @sam',
    )
    expect(comment.text).toBe('@kit and @tomreyes, not @nobody or me@tomreyes.example, says @sam')
    expect(comment.mentions.map((m) => m.handle).sort()).toEqual(['kit', 'tomreyes'])
    expect(Object.keys(comment.mentions[0] ?? {}).sort()).toEqual(['handle', 'key', 'name'])
    // Picked from the list, or named beside the text, each once.
    for (const ref of [await s.key('kit'), '@kit', 'kit', 'kit@example.com'])
      expect((await s.said('@kit look', [ref])).mentions.map((m) => m.handle)).toEqual(['kit'])
    expect((await s.said('Look', ['@kit'])).mentions.map((m) => m.handle)).toEqual(['kit'])
  })

  test('someone who can’t open the page is refused by the handle typed alone', async () => {
    const s = await site()
    expect(await refusal(await s.say('@grace and @kit look'))).toBe(
      "@grace can't open this page. Take it out to post.",
    )
    await s.users.setApproved([await s.key('tomreyes')], false)
    expect(await refusal(await s.say('@grace @tomreyes'))).toBe(
      "@grace and @tomreyes can't open this page. Take them out to post.",
    )
    // Named beside it, somebody who can't open it and nobody at all are said alike.
    for (const ref of ['@grace', '@nobody', 'grace@example.com'])
      expect(await refusal(await s.say('Look', [ref]))).toBe(
        `"${ref}" can't open this page here, so can't be mentioned.`,
      )
    expect(await s.db.q.selectFrom('page_comment').select('id').execute()).toEqual([])
  })

  test('a service account has no handle, and is not mentioned', async () => {
    const s = await site()
    const groups = (await s.users.byKey(await s.key('kit')))?.groupKeys ?? []
    await s.users.create({
      key: crypto.randomUUID(),
      name: 'Deploys',
      userName: 'deploys',
      email: 'deploys@example.com',
      kind: 'Api',
      groupKeys: groups,
      languageIsoCode: null,
    })
    expect((await s.said('@deploys')).mentions).toEqual([])
    expect((await s.say('Look', ['deploys'])).status).toBe(400)
  })

  test('people are offered by handle and by any part of their name', async () => {
    const s = await site()
    await s.db.exec('UPDATE user_account SET user_name = ? WHERE login = ?', [
      'Tom van der Reyes',
      'tomreyes@example.com',
    ])
    const people = async (q: string) =>
      (
        await s.ok<{ items: Array<{ name: string; handle: string }> }>(
          s.call(s.sam, 'GET', `${COMMENTS}/people?page=${s.page}&q=${encodeURIComponent(q)}`),
        )
      ).items.map((p) => [p.name, p.handle])
    for (const q of ['mrey', 'van', 'Reyes'])
      expect(await people(q)).toEqual([['Tom van der Reyes', 'tomreyes']])
    expect(await people('grace')).toEqual([])
    // Whose handle begins with it first.
    await s.rename('kit', 'reyeskit')
    expect((await people('reyes')).map(([, handle]) => handle)).toEqual(['reyeskit', 'tomreyes'])
  })

  test('a handle changed stays with its person, whoever takes the old one', async () => {
    const s = await site()
    const comment = await s.said('@kit can you look?')
    const kit = await s.key('kit')
    await s.rename('kit', 'kitty')
    await s.rename('tomreyes', 'kit')
    expect(await s.read(comment.id)).toMatchObject({
      text: '@kitty can you look?',
      mentions: [{ key: kit, handle: 'kitty' }],
    })
    const inbox = await s.ok<{ items: Array<{ text: string }> }>(
      s.call(s.kit, 'GET', `${API}/inbox?kind=comment`),
    )
    expect(inbox.items.map((i) => i.text)).toEqual(['@kitty can you look?'])
    // Changed from a screen that was open before, it is the same person still.
    expect((await s.edit(comment.id, '@kit can you look today?', [kit])).mentions).toMatchObject([
      { key: kit },
    ])
    expect((await s.read(comment.id))?.text).toBe('@kitty can you look today?')
    // Said now, the old one is whoever has it.
    expect((await s.said('@kit')).mentions).toMatchObject([{ key: await s.key('tomreyes') }])
  })

  test('someone deleted leaves their handle as words, which nobody takes over', async () => {
    const s = await site()
    const comment = await s.said('@kit can you look?')
    await s.rename('kit', 'kitty')
    await s.users.delete(await s.key('kit'))
    await s.rename('tomreyes', 'kitty')
    expect(await s.read(comment.id)).toMatchObject({ text: '@kitty can you look?', mentions: [] })
    expect((await s.edit(comment.id, '@kitty can you look today?')).mentions).toEqual([])
    // Picked, they are mentioned.
    const tom = await s.key('tomreyes')
    expect((await s.edit(comment.id, '@kitty can you look?', [tom])).mentions).toMatchObject([
      { key: tom },
    ])
  })

  test('changing a comment tells the new, and keeps who was named beside it', async () => {
    const s = await site()
    const comment = await s.said('@kit look', ['tomreyes@example.com'])
    const names = async (text: string) =>
      (await s.edit(comment.id, text)).mentions.map((m) => m.handle).sort()
    expect(await names('Look, @kit')).toEqual(['kit', 'tomreyes'])
    expect(await names('Look')).toEqual(['tomreyes'])
    expect(await names('Look @kit')).toEqual(['kit', 'tomreyes'])
    const refused = await s.call(s.sam, 'PUT', `${COMMENTS}/${comment.id}`, { text: '@grace' })
    expect(await refusal(refused)).toContain("@grace can't open this page")
    expect((await s.read(comment.id))?.text).toBe('Look @kit')
  })

  test('a comment from before is shown and changed as it was', async () => {
    const s = await site()
    await s.db.exec('UPDATE user_account SET user_name = ? WHERE login = ?', [
      'Kit Marlowe',
      'kit@example.com',
    ])
    const kit = await s.key('kit')
    const comment = await s.said('@Kit Marlowe and @tomreyes look', [kit])
    // As the release before kept it: the name picked, and nobody for what was typed by hand.
    await s.db.exec('DELETE FROM page_comment_told WHERE user_key <> ?', [kit])
    await s.db.exec('UPDATE page_comment_told SET handle = NULL')
    expect(await s.read(comment.id)).toMatchObject({
      text: '@Kit Marlowe and @tomreyes look',
      mentions: [{ key: kit, name: 'Kit Marlowe' }],
    })
    const changed = await s.edit(comment.id, '@Kit Marlowe and @tomreyes look today', [kit])
    expect(changed).toMatchObject({
      text: '@Kit Marlowe and @tomreyes look today',
      mentions: [{ key: kit }],
    })
    expect(changed.mentions).toHaveLength(1)
  })
})
