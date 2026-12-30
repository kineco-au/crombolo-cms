/**
 * Story 991: going back to a version, and copying a change to another workspace, ask for the
 * fields, languages and shared fields they change, as saving them does. What does not differ is
 * never in the way.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions as D } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository, UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const API = `${BACKOFFICE}/crombolo/api`
const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    price: { type: textstring, name: 'Price', variesByCulture: true },
    footer: { type: textstring, name: 'Footer' },
  },
})
`

interface Said {
  title?: string
  price?: string
  footer?: string
  titre?: string
}

describe(`the fields a person may change (${dialectUnderTest})`, () => {
  let h: Harness
  let root: string
  let typeKey: string
  let priceKey: string
  const others: Harness[] = []
  const people: Record<string, { h: Harness; group: string }> = {}

  beforeAll(async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    root = mkdtempSync(join(process.cwd(), 'output', 'protected-fields-'))
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/note.type.ts': TYPE,
      'components/content-types/note.tsx': 'export default () => <main />\n',
    })
    h = await signedInServer({
      eachPublished: true,
      config: {
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        workspaces: true,
      },
    })
    const language = await h.post(`${V1}/language`, {
      isoCode: 'fr-FR',
      name: 'French',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    expect(language.status).toBe(201)
    const types = new ContentTypeRepository(h.server.db)
    typeKey = (await types.byAlias('note'))?.key as string
    priceKey = (await types.resolveProperties(typeKey)).find((p) => p.alias === 'price')
      ?.key as string
    const groups = new UserGroupRepository(h.server.db)
    const admins = await groups.byAlias('admin')
    if (!admins) throw new Error('no administrators')
    const { id: _, key: __, ...all } = admins
    for (const [alias, more] of Object.entries({
      'no-price': {
        granular: [
          {
            key: typeKey,
            permission: `${priceKey}|Umb.Document.PropertyValue.Read`,
            context: 'DocumentTypeProperty',
          },
        ],
      },
      'french-only': { hasAccessToAllLanguages: false, languages: ['fr-FR'] },
      'no-shared': { sharedFields: false },
    })) {
      const group = crypto.randomUUID()
      await groups.save({ ...all, key: group, alias, name: alias, ...more } as never)
      const signed = await signInAsGroup(h, alias, `${alias}@example.com`)
      others.push(signed)
      people[alias] = { h: signed, group }
    }
  })
  afterAll(async () => {
    for (const one of [...others, h]) await one?.db.close().catch(() => {})
    if (root) rmSync(root, { recursive: true, force: true })
  })

  const who = (alias: string) => people[alias] as { h: Harness; group: string }
  const send = (as: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    as.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const bodyOf = (said: Said) => ({
    values: [
      ...(['title', 'price'] as const).flatMap((alias) =>
        said[alias] ? [{ alias, culture: 'en-US', segment: null, value: said[alias] }] : [],
      ),
      ...(said.titre
        ? [{ alias: 'title', culture: 'fr-FR', segment: null, value: said.titre }]
        : []),
      ...(said.footer
        ? [{ alias: 'footer', culture: null, segment: null, value: said.footer }]
        : []),
    ],
    variants: [
      { culture: 'en-US', segment: null, name: 'Note' },
      { culture: 'fr-FR', segment: null, name: 'Avis' },
    ],
  })
  const page = async (said: Said, workspace?: string) => {
    const made = await send(
      h,
      'POST',
      `${V1}/document`,
      { ...bodyOf(said), documentType: { id: typeKey }, parent: null },
      workspace,
    )
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const save = async (key: string, said: Said, workspace?: string) => {
    const read = await send(h, 'GET', `${V1}/document/${key}`, undefined, workspace)
    const saved = await h.call(`${V1}/document/${key}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'if-match': read.headers.get('etag') as string,
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(bodyOf(said)),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const now = async (key: string, workspace?: string): Promise<Said> => {
    const read = (await (
      await send(h, 'GET', `${V1}/document/${key}`, undefined, workspace)
    ).json()) as { values: Array<{ alias: string; culture: string | null; value: string }> }
    return Object.fromEntries(
      read.values
        .filter((v) => v.value)
        .map((v) => [v.culture === 'fr-FR' ? 'titre' : v.alias, v.value]),
    )
  }
  /** A page saved twice, and the first of its versions. */
  const twice = async (first: Said, then: Said) => {
    const key = await page(first)
    const [version] = await new DocumentRepository(h.server.db).versions(key)
    await save(key, then)
    return { key, version: version?.id as unknown as string }
  }
  const back = async (alias: string, version: string, scope: object = {}, action = 'rollback') => {
    const answer = await send(
      who(alias).h,
      'POST',
      `${API}/history/content/versions/${version}/${action}`,
      scope,
    )
    return { status: answer.status, said: await answer.text() }
  }

  describe('going back to a version', () => {
    test('is refused where it changes a field they may not, naming it, and the rest goes back alone', async () => {
      const { key, version } = await twice(
        { title: 'Old', price: '10' },
        { title: 'New', price: '20' },
      )
      for (const action of ['plan', 'rollback']) {
        const refused = await back('no-price', version, {}, action)
        expect(refused.said).toContain('Price\\" (price)')
        expect(refused.said).not.toContain('Title')
        expect(refused.status).toBe(403)
      }
      const contract = await send(
        who('no-price').h,
        'POST',
        `${V1}/document-version/${version}/rollback`,
        {},
      )
      expect(contract.status).toBe(403)
      expect(await now(key)).toEqual({ title: 'New', price: '20' })

      const rest = { properties: [{ alias: 'title', culture: 'en-US' }] }
      const done = await back('no-price', version, rest)
      expect(done.status, done.said).toBe(200)
      expect(await now(key)).toEqual({ title: 'Old', price: '20' })
      // Whoever may change it goes back whole.
      expect((await back('no-shared', version)).status).toBe(200)
      expect(await now(key)).toEqual({ title: 'Old', price: '10' })
    })

    test('a field that would be emptied is changed too', async () => {
      const { version } = await twice({ title: 'Old' }, { title: 'New', price: '20' })
      expect((await back('no-price', version)).status).toBe(403)
    })

    test('a field that is the same is not in the way', async () => {
      const { key, version } = await twice(
        { title: 'Old', price: '10' },
        { title: 'New', price: '10' },
      )
      const done = await back('no-price', version)
      expect(done.status, done.said).toBe(200)
      expect(await now(key)).toEqual({ title: 'Old', price: '10' })
    })
  })

  describe('a change copied to another workspace', () => {
    /** Two workspaces everyone here is in, the first with the page as `said`. */
    const changed = async (before: Said, said: Said) => {
      const key = await page(before)
      const [from, to] = await Promise.all(
        ['From', 'To'].map(async (name) => {
          const made = await h.post(`${API}/workspaces`, { name })
          expect(made.status).toBe(201)
          const { key: workspace } = (await made.json()) as { key: string }
          for (const { group } of Object.values(people)) {
            const added = await h.post(`${API}/workspaces/${workspace}/groups`, { groupKey: group })
            expect(added.status, await added.clone().text()).toBeLessThan(300)
          }
          return workspace
        }),
      )
      await save(key, said, from)
      return { key, from: from as string, to: to as string }
    }
    const copy = async (
      alias: string,
      at: { key: string; from: string; to: string },
      more: object = {},
    ) => {
      const answer = await send(who(alias).h, 'POST', `${API}/workspaces/${at.from}/changes/copy`, {
        to: at.to,
        page: at.key,
        ...more,
      })
      return { status: answer.status, said: await answer.text() }
    }

    for (const move of [false, true])
      test(`${move ? 'moved' : 'copied'}: a field with its own permission is asked for`, async () => {
        const at = await changed({ title: 'Old', price: '10' }, { title: 'New', price: '20' })
        for (const more of [{ move, check: true }, { move }]) {
          const refused = await copy('no-price', at, more)
          expect(refused.said).toContain('Price\\" (price)')
          expect(refused.status).toBe(403)
        }
        expect(await now(at.key, at.to)).toEqual({ title: 'Old', price: '10' })
        const done = await copy('no-shared', at, { move })
        expect(done.status, done.said).toBe(200)
        expect(await now(at.key, at.to)).toEqual({ title: 'New', price: '20' })
      })

    test('a language they do not work in is asked for', async () => {
      const at = await changed({ title: 'Old' }, { title: 'New' })
      const refused = await copy('french-only', at)
      expect(refused.said).toContain('language')
      expect(refused.status).toBe(403)
      const french = await changed(
        { title: 'Old', titre: 'Vieux' },
        { title: 'Old', titre: 'Neuf' },
      )
      const done = await copy('french-only', french)
      expect(done.status, done.said).toBe(200)
      expect(await now(french.key, french.to)).toEqual({ title: 'Old', titre: 'Neuf' })
    })

    test('a field every language shares is asked for', async () => {
      const at = await changed({ title: 'Old', footer: 'A' }, { title: 'New', footer: 'B' })
      const refused = await copy('no-shared', at)
      expect(refused.said).toContain('every language shares it')
      expect(refused.status).toBe(403)
    })

    test('what does not differ there is not in the way', async () => {
      const at = await changed(
        { title: 'Old', price: '10', footer: 'A' },
        { title: 'New', price: '10', footer: 'A' },
      )
      for (const alias of ['no-price', 'no-shared']) {
        const done = await copy(alias, at, { confirm: true })
        expect(done.status, done.said).toBe(200)
      }
      // Main changed it since: a copy does not carry that, so it is no change of theirs.
      const since = await changed({ title: 'Old', price: '10' }, { title: 'New', price: '10' })
      await save(since.key, { title: 'Old', price: '30' })
      const done = await copy('no-price', since)
      expect(done.status, done.said).toBe(200)
      expect((await now(since.key, since.to)).price).toBe('30')
    })

    test('replacing a change the other has asks for what that takes away', async () => {
      const at = await changed({ title: 'Old', price: '10' }, { title: 'New', price: '10' })
      await save(at.key, { title: 'Old', price: '50' }, at.to)
      const refused = await copy('no-price', at, { confirm: true })
      expect(refused.said).toContain('Price\\" (price)')
      expect(refused.status).toBe(403)
      expect((await now(at.key, at.to)).price).toBe('50')
    })

    test('a page made there is asked for as making it is', async () => {
      const at = await changed({ title: 'Old' }, { title: 'New' })
      const made = await page({ title: 'Made', price: '5' }, at.from)
      expect((await copy('no-price', { ...at, key: made })).status).toBe(403)
      expect((await copy('french-only', { ...at, key: made })).status).toBe(403)
      const done = await copy('no-shared', { ...at, key: made })
      expect(done.status, done.said).toBe(200)
    })

    /** Copies as someone who may do all but this, then as someone who may. */
    const without = async (verb: string, at: { key: string; from: string; to: string }) => {
      const groups = new UserGroupRepository(h.server.db)
      const group = await groups.byAlias('no-shared')
      if (!group) throw new Error('no group')
      await groups.save({ ...group, permissions: group.permissions.filter((p) => p !== verb) })
      const refused = await copy('no-shared', at)
      await groups.save(group)
      expect([verb, refused.status, refused.said]).toEqual([verb, 403, expect.any(String)])
      const done = await copy('no-shared', at)
      expect(done.status, done.said).toBe(200)
    }

    test('a page taken to the recycle bin there asks for that', async () => {
      const at = await changed({ title: 'Old' }, { title: 'New' })
      const binned = await send(
        h,
        'PUT',
        `${V1}/document/${at.key}/move-to-recycle-bin`,
        {},
        at.from,
      )
      expect(binned.status, await binned.clone().text()).toBe(200)
      await without(D.Delete, at)
    })

    test('a page taken down there asks for that', async () => {
      const at = await changed({ title: 'Old' }, { title: 'New' })
      const live = await send(h, 'PUT', `${V1}/document/${at.key}/publish`, {
        publishSchedules: [{ culture: 'en-US' }],
      })
      expect(live.status, await live.clone().text()).toBe(200)
      const from = await h.post(`${API}/workspaces`, { name: 'Down' })
      const { key: down } = (await from.json()) as { key: string }
      const added = await h.post(`${API}/workspaces/${down}/groups`, {
        groupKey: who('no-shared').group,
      })
      expect(added.status).toBeLessThan(300)
      const taken = await send(
        h,
        'PUT',
        `${V1}/document/${at.key}/unpublish`,
        { cultures: ['en-US'] },
        down,
      )
      expect(taken.status, await taken.clone().text()).toBe(200)
      await without(D.Unpublish, { ...at, from: down })
    })
  })
})
