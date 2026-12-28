/**
 * Story 988: an item's id is one id however it is written, on every route that takes one, so what
 * someone may not open stays closed to them in every form Postgres reads.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { loadSpec } from '@crombolo/contracts'
import {
  DocumentPermissions as D,
  SYSTEM_MEDIA_TYPE_KEYS as MEDIA_TYPES,
  storedUuid,
} from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'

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

type Schema = Record<string, unknown> & {
  $ref?: string
  format?: string
  properties?: Record<string, Schema>
  items?: Schema
}
interface Parameter {
  name: string
  in: 'path' | 'query'
  schema?: Schema
}
const spec = loadSpec()
const isId = (schema?: Schema) => schema?.format === 'uuid' || schema?.items?.format === 'uuid'

/** Where a body of the contract holds ids; `*` is each of a list. */
function idsIn(schema: Schema | undefined, seen: readonly string[] = []): string[][] {
  if (!schema) return []
  if (schema.$ref) {
    const name = schema.$ref.split('/').at(-1) as string
    if (seen.includes(name)) return []
    return idsIn(spec.components.schemas[name] as Schema, [...seen, name])
  }
  if (schema.format === 'uuid') return [[]]
  const either = ['oneOf', 'anyOf', 'allOf'].flatMap((key) => (schema[key] as Schema[]) ?? [])
  return [
    ...either.flatMap((one) => idsIn(one, seen)),
    ...idsIn(schema.items, seen).map((path) => ['*', ...path]),
    ...Object.entries(schema.properties ?? {}).flatMap(([name, one]) =>
      idsIn(one, seen).map((path) => [name, ...path]),
    ),
  ]
}

function withAt(body: unknown, [step, ...rest]: readonly string[], value: string): unknown {
  if (step === undefined) return value
  if (step === '*') return [withAt((body as unknown[] | undefined)?.[0], rest, value)]
  const held = (body ?? {}) as Record<string, unknown>
  return { ...held, [step]: withAt(held[step], rest, value) }
}

interface Taking {
  operationId: string
  method: string
  path: string
  inPath: boolean
  queries: string[]
  body: string[][]
}
const taking: Taking[] = Object.entries(spec.paths).flatMap(([path, item]) =>
  Object.entries(item).flatMap(([method, given]) => {
    const operation = given as {
      operationId?: string
      parameters?: Parameter[]
      requestBody?: { content?: Record<string, { schema?: Schema }> }
    }
    if (!operation.operationId) return []
    const parameters = operation.parameters ?? []
    const found = {
      operationId: operation.operationId,
      method: method.toUpperCase(),
      path: path.replace('/umbraco/management/api/v1', V1),
      inPath: parameters.some((p) => p.in === 'path' && isId(p.schema)),
      queries: parameters.filter((p) => p.in === 'query' && isId(p.schema)).map((p) => p.name),
      body: idsIn(operation.requestBody?.content?.['application/json']?.schema),
    }
    return found.inPath || found.queries.length > 0 || found.body.length > 0 ? [found] : []
  }),
)

interface Items {
  page: string
  media: string
  element: string
  shelf: string
  blueprint: string
  blueprints: string
}
const kindOf = (path: string): keyof Items => {
  if (path.includes('/element/folder')) return 'shelf'
  if (path.includes('/document-blueprint/folder')) return 'blueprints'
  if (path.includes('/element')) return 'element'
  if (path.includes('/document-blueprint')) return 'blueprint'
  return path.includes('/media') ? 'media' : 'page'
}

describe(`an id, however it is written (${dialectUnderTest})`, () => {
  let site: HostedContent
  let limited: Harness
  let withheld: Harness
  let theirs: Items
  let ours: Items

  const made = async (answer: Response) => {
    if (answer.status >= 300) throw new Error(`${answer.status}: ${await answer.text()}`)
    return answer.headers.get('umb-generated-resource') as string
  }

  async function items(name: string): Promise<Items> {
    const { h } = site
    const types = new ContentTypeRepository(site.db)
    const id = async (alias: string) => ({ id: (await types.byAlias(alias))?.key as string })
    const named = { values: [], variants: [{ culture: null, segment: null, name }] }
    const title = [{ alias: 'title', culture: null, segment: null, value: `${name} said so` }]
    const page = await made(
      await h.post(`${V1}/document`, {
        ...named,
        values: title,
        documentType: await id('contentPage'),
        parent: null,
        template: null,
      }),
    )
    expect(
      (
        await h.put(`${V1}/document/${page}/publish`, {
          publishSchedules: [{ culture: null, schedule: null }],
        })
      ).status,
    ).toBe(200)
    const media = await made(
      await h.post(`${V1}/media`, {
        ...named,
        mediaType: { id: MEDIA_TYPES.Folder },
        parent: null,
      }),
    )
    const shelf = await made(await h.post(`${V1}/element/folder`, { name, parent: null }))
    const element = await made(
      await h.post(`${V1}/element`, {
        ...named,
        documentType: await id('highlight'),
        parent: { id: shelf },
      }),
    )
    const blueprints = await made(
      await h.post(`${V1}/document-blueprint/folder`, { name, parent: null }),
    )
    const blueprint = await made(
      await h.post(`${V1}/document-blueprint`, {
        ...named,
        values: title,
        documentType: await id('contentPage'),
        parent: { id: blueprints },
      }),
    )
    return { page, media, element, shelf, blueprint, blueprints }
  }

  const read = async (who: Harness, path: string) => {
    const answer = await who.call(path)
    return { status: answer.status, said: await answer.text() }
  }
  const ask = async (who: Harness, method: string, path: string, body?: unknown) => {
    const answer = await who
      .call(path, {
        method,
        headers: { 'x-test-no-if-match': '1', 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      .catch((error) => new Response(String(error), { status: 500 }))
    return { status: answer.status, said: await answer.text() }
  }

  beforeAll(async () => {
    site = await hostedContent()
    theirs = await items('Theirs')
    ours = await items('Ours')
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
      'GetElementBatch',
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
