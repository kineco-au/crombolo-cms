/** The routes of the contract that take an item's id, and one item of each kind to ask them with. */
import { expect } from 'bun:test'
import { loadSpec } from '@crombolo/contracts'
import { SYSTEM_MEDIA_TYPE_KEYS as MEDIA_TYPES } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { isAboutMain } from './about-main.ts'
import { type Harness, V1 } from './harness.ts'
import type { HostedContent } from './hosted-content.ts'
import { inMain } from './in-main.ts'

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

export function withAt(body: unknown, [step, ...rest]: readonly string[], value: string): unknown {
  if (step === undefined) return value
  if (step === '*') return [withAt((body as unknown[] | undefined)?.[0], rest, value)]
  const held = (body ?? {}) as Record<string, unknown>
  return { ...held, [step]: withAt(held[step], rest, value) }
}

export interface Taking {
  operationId: string
  method: string
  path: string
  inPath: boolean
  queries: string[]
  body: string[][]
}
export const taking: Taking[] = Object.entries(spec.paths).flatMap(([path, item]) =>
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

export interface Items {
  page: string
  media: string
  element: string
  shelf: string
  blueprint: string
  blueprints: string
}
export const kindOf = (path: string): keyof Items => {
  if (path.includes('/element/folder')) return 'shelf'
  if (path.includes('/document-blueprint/folder')) return 'blueprints'
  if (path.includes('/element')) return 'element'
  if (path.includes('/document-blueprint')) return 'blueprint'
  return path.includes('/media') ? 'media' : 'page'
}

const made = async (answer: Response) => {
  if (answer.status >= 300) throw new Error(`${answer.status}: ${await answer.text()}`)
  return answer.headers.get('umb-generated-resource') as string
}

/** A page that is published, a folder of media and the rest, all called `name`. */
export async function itemsCalled(site: HostedContent, name: string): Promise<Items> {
  const { h } = site
  const types = new ContentTypeRepository(site.db)
  const id = async (alias: string) => ({ id: (await types.byAlias(alias))?.key as string })
  const named = { values: [], variants: [{ culture: null, segment: null, name }] }
  const title = [{ alias: 'title', culture: null, segment: null, value: `${name} said so` }]
  const shelf = await made(await h.post(`${V1}/element/folder`, { name, parent: null }))
  const blueprints = await made(
    await h.post(`${V1}/document-blueprint/folder`, { name, parent: null }),
  )
  const make = async (main: Pick<Harness, 'post'>) => ({
    page: await made(
      await main.post(`${V1}/document`, {
        ...named,
        values: title,
        documentType: await id('contentPage'),
        parent: null,
        template: null,
      }),
    ),
    media: await made(
      await main.post(`${V1}/media`, {
        ...named,
        mediaType: { id: MEDIA_TYPES.Folder },
        parent: null,
      }),
    ),
    element: await made(
      await main.post(`${V1}/element`, {
        ...named,
        documentType: await id('highlight'),
        parent: { id: shelf },
      }),
    ),
    shelf,
    blueprint: await made(
      await main.post(`${V1}/document-blueprint`, {
        ...named,
        values: title,
        documentType: await id('contentPage'),
        parent: { id: blueprints },
      }),
    ),
    blueprints,
  })
  if (!isAboutMain()) return inMain(h, make)
  const items = await make(h)
  const live = { publishSchedules: [{ culture: null, schedule: null }] }
  expect((await h.put(`${V1}/document/${items.page}/publish`, live)).status).toBe(200)
  return items
}

/** What a route says to someone, a failure to answer included. */
export const ask = async (
  who: Harness,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) => {
  const answer = await who
    .call(path, {
      method,
      headers: { 'x-test-no-if-match': '1', 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    .catch((error) => new Response(String(error), { status: 500 }))
  return { status: answer.status, said: await answer.text() }
}
