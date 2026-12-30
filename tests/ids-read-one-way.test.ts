/**
 * Story 988: an item's id is one id however it is written, on every route that takes one, so what
 * someone may not open stays closed to them in every form Postgres reads.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { DocumentPermissions as D, storedUuid } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { ask, type Items, itemsCalled, kindOf, taking, withAt } from './support/items-by-id.ts'

setDefaultTimeout(300_000)

const bare = (key: string) => key.replaceAll('-', '')
/** Each way of writing a key that Postgres takes for the same one. */
const FORMS: Record<string, (key: string) => string> = {
  'no dashes': bare,
  braces: (key) => `{${key}}`,
  'upper case': (key) => key.toUpperCase(),
  'upper case, in braces, no dashes': (key) => `{${bare(key).toUpperCase()}}`,
  'other dashes': (key) => (bare(key).match(/.{4}/g) as string[]).join('-'),
  'dashes moved, as long as a key': (key) =>
    bare(key).replace(/^(.{4})(.{4})(.{8})(.{8})(.{8})$/, '$1-$2-$3-$4-$5'),
}

describe(`an id, however it is written (${dialectUnderTest})`, () => {
  let site: HostedContent
  let limited: Harness
  let withheld: Harness
  let theirs: Items
  let ours: Items

  const read = async (who: Harness, path: string) => {
    const answer = await who.call(path)
    return { status: answer.status, said: await answer.text() }
  }
  beforeAll(async () => {
    site = await hostedContent()
    theirs = await itemsCalled(site, 'Theirs')
    ours = await itemsCalled(site, 'Ours')
    const sections = ['site', 'pages', 'media', 'library', 'code', 'translation']
    await site.person('limited', {
      sections,
      start: {
        document: ours.page,
        media: ours.media,
        element: ours.shelf,
        blueprint: ours.blueprints,
      },
    })
    limited = await signInAsGroup(site.h, 'limited', 'limited-2@example.com')
    await site.person('withheld', {
      sections,
      granular: [{ key: theirs.page, permission: D.Update, context: 'Document' }],
    })
    withheld = await signInAsGroup(site.h, 'withheld', 'withheld-2@example.com')
  })
  afterAll(() => site.close())

  test('Postgres takes no form for a key that is not read as it here', async () => {
    const key: string = randomUUID()
    const others = [
      ` ${key}`,
      `${key} `,
      `{${key}`,
      `${key}}`,
      `(${key})`,
      `urn:uuid:${key}`,
      `0x${bare(key)}`,
      `${key.slice(0, 2)}-${key.slice(2)}`,
      key.replace('-', '--'),
      `${bare(key)}-`,
      `-${bare(key)}`,
      `{-${bare(key)}}`,
      bare(key).slice(1),
      `${bare(key)}0`,
      `${key}\n`,
      key.replaceAll('-', '‐'),
    ]
    for (const form of [key, ...Object.values(FORMS).map((write) => write(key)), ...others]) {
      const known = storedUuid(form)
      expect(known ?? key).toBe(key)
      if (dialectUnderTest !== 'postgres') continue
      const taken = await site.db
        .query<{ id: string }>('SELECT CAST(? AS uuid) AS id', [form])
        .then((rows) => String(rows[0]?.id))
        .catch(() => undefined)
      expect({ form, known }).toEqual({ form, known: taken })
    }
    for (const write of Object.values(FORMS)) expect(storedUuid(write(key))).toBe(key)
  })

  test('the contract has routes that take one in the path, the query and the body', () => {
    expect(taking.filter((t) => t.inPath).length).toBeGreaterThan(150)
    expect(taking.filter((t) => t.queries.length > 0).length).toBeGreaterThan(80)
    expect(taking.filter((t) => t.body.length > 0).length).toBeGreaterThan(80)
  })

  test('every route of the Management API answers someone kept out as it does for the plain id', async () => {
    aboutMain('1119')
    const wrong = new Set<string>()
    /** What was said, by the plain id, without the new one a scaffold is given each time. */
    const plainly = (operationId: string, said: string, key: string, id: string) =>
      operationId === 'GetDocumentBlueprintByIdScaffold'
        ? said.replace(/"id":"[0-9a-f-]{36}"/g, '')
        : said.replaceAll(key, id)
    const refused = new Set<string>()
    const reads = taking.filter((t) => t.method === 'GET')
    const writes = taking.filter((t) => t.method !== 'GET')
    for (const { operationId, method, path, inPath, queries, body } of [...reads, ...writes]) {
      const kind = kindOf(path)
      /** One place at a time holds the item they may not see; the others hold their own. */
      const places: Array<{ at: string; with(key: string): [string, unknown] }> = []
      const address = (key: string) => path.replace(/\{\w+\}/g, encodeURIComponent(key))
      const bodyOf = (over?: readonly string[], key?: string) => {
        if (method === 'GET' || method === 'DELETE') return undefined
        let sent: unknown = {}
        for (const at of body) sent = withAt(sent, at, ours[kind])
        return over && key ? withAt(sent, over, key) : sent
      }
      if (inPath) places.push({ at: 'path', with: (key) => [address(key), bodyOf()] })
      for (const name of queries)
        places.push({
          at: `?${name}`,
          with: (key) => [
            `${address(ours[kind])}?${name}=${encodeURIComponent(key)}&skip=0&take=10`,
            bodyOf(),
          ],
        })
      for (const at of body)
        places.push({ at: at.join('.'), with: (key) => [address(ours[kind]), bodyOf(at, key)] })
      for (const who of [limited, ...(kind === 'page' ? [withheld] : [])])
        for (const place of places) {
          const plain = await ask(who, method, ...place.with(theirs[kind]))
          if (plain.status === 403) refused.add(operationId)
          // What they may do with it anyway isn't this story's.
          if (method !== 'GET' && plain.status < 300) continue
          for (const write of Object.values(FORMS)) {
            const key = write(theirs[kind])
            const answer = await ask(who, method, ...place.with(key))
            const same =
              answer.status === plain.status &&
              (method !== 'GET' ||
                plainly(operationId, answer.said, key, theirs[kind]) ===
                  plainly(operationId, plain.said, key, theirs[kind]))
            if (!same)
              wrong.add(`${operationId} ${place.at}: ${answer.status}, not ${plain.status}`)
          }
        }
    }
    expect([...wrong]).toEqual([])
    // Those a start folder or a page's permission closes, so the comparison above was of refusals.
    for (const id of [
      'GetDocumentById',
      'GetDocumentByIdPublished',
      'GetDocumentVersion',
      'GetDocumentByIdDomains',
      'GetCollectionDocumentById',
      'PutDocumentByIdMove',
      'PostDocument',
      'GetMediaById',
      'GetCollectionMedia',
      'PostMedia',
      'GetElementById',
      'GetElementFolderById',
      'GetDocumentBlueprintById',
      'PutDocumentBlueprintById',
      'DeleteDocumentBlueprintById',
      'PutDocumentBlueprintByIdMove',
      'DeleteDocumentBlueprintFolderById',
    ])
      expect(refused).toContain(id)
    for (const key of Object.keys(theirs) as Array<keyof Items>) {
      const at = {
        page: 'document',
        media: 'media',
        element: 'element',
        shelf: 'element/folder',
        blueprint: 'document-blueprint',
        blueprints: 'document-blueprint/folder',
      }[key]
      expect((await read(site.h, `${V1}/${at}/${theirs[key]}`)).status, key).toBe(200)
    }
  })

  test('so do the routes beside it', async () => {
    const api = `${BACKOFFICE}/crombolo/api`
    const routes: Array<[string, (key: string) => string, ((key: string) => unknown)?]> = [
      [theirs.page, (key) => `history/content/${key}/history`],
      [theirs.page, (key) => `history/content/${key}/compare?from=none`],
      [theirs.page, (key) => `history/content/${key}/changes`],
      [theirs.element, (key) => `history/content/${key}/history`],
      [theirs.media, (key) => `media-history/${key}/history`],
      [theirs.page, (key) => `page-sharing/${key}`],
      [theirs.page, (key) => `comments?page=${key}`],
      [theirs.page, (key) => `analytics/page?page=${key}`],
      [theirs.media, (key) => `media-access/${key}`],
      [theirs.page, () => 'preview-link', (key) => ({ document: key })],
      [theirs.page, () => 'content-query', (key) => ({ under: key })],
    ]
    for (const [item, path, body] of routes) {
      const send = (key: string) =>
        ask(
          limited,
          body ? 'POST' : 'GET',
          `${api}/${path(encodeURIComponent(key))}`,
          body ? body(key) : undefined,
        )
      const plain = await send(item)
      for (const [form, write] of Object.entries(FORMS)) {
        const answer = await send(write(item))
        const same = answer.said.replaceAll(write(item), item) === plain.said
        expect({ path: path('…'), form, ok: same || answer.status >= 400 }).toEqual({
          path: path('…'),
          form,
          ok: true,
        })
        expect(answer.said).not.toContain('Theirs')
      }
    }
  })

  test('an id in any form is read as the item by whoever may see it', async () => {
    for (const [form, write] of Object.entries(FORMS))
      for (const [kind, path] of [
        ['page', 'document'],
        ['media', 'media'],
        ['element', 'element'],
        ['blueprint', 'document-blueprint'],
      ] as const) {
        const plain = await read(limited, `${V1}/${path}/${ours[kind]}`)
        expect(plain.status).toBe(200)
        const key = encodeURIComponent(write(ours[kind]))
        expect(await read(limited, `${V1}/${path}/${key}`), `${path}, ${form}`).toEqual(plain)
      }
    const moved = await limited.post(`${V1}/document`, {
      documentType: { id: (await new ContentTypeRepository(site.db).byAlias('contentPage'))?.key },
      values: [],
      variants: [{ culture: null, segment: null, name: 'Below' }],
      parent: { id: `{${bare(ours.page).toUpperCase()}}` },
      template: null,
    })
    expect(moved.status).toBe(201)
  })

  test('one that is nowhere is refused to someone with part of the tree, and not found by others', async () => {
    const nowhere = randomUUID()
    for (const path of ['document', 'media', 'element', 'element/folder', 'document-blueprint']) {
      expect((await read(limited, `${V1}/${path}/${nowhere}`)).status, path).toBe(403)
      expect((await read(site.h, `${V1}/${path}/${nowhere}`)).status, path).toBe(404)
    }
    expect((await read(withheld, `${V1}/document/${nowhere}`)).status).toBe(403)
    expect((await read(withheld, `${V1}/media/${nowhere}`)).status).toBe(404)
    // A list of what a page uses, one of them deleted since: the rest are answered.
    const some = await read(limited, `${V1}/element/batch?id=${ours.element}&id=${nowhere}`)
    expect(some.status).toBe(200)
    expect(JSON.parse(some.said)).toMatchObject({ total: 1, items: [{ id: ours.element }] })
  })
})
