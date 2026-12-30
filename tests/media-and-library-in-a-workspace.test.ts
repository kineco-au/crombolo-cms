/**
 * Story 1019: with a workspace open, a media or Library item is checked before a save against the
 * workspace's own type, and what is above it is as the workspace has it.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { ask } from './support/items-by-id.ts'
import { property } from './support/workspace-definition-tries.ts'

setDefaultTimeout(300_000)

type Above = Array<{ id: string; ancestors: Array<{ id: string }> }>

describe(`media and Library items as a workspace has them (${dialectUnderTest})`, () => {
  let site: HostedContent
  let space: string
  const types = { media: '', element: '' }

  /** Asked in the workspace, or with `false` in Main. */
  const send = async (method: string, path: string, body?: unknown, there = true) => {
    const headers = there ? { 'crombolo-workspace': space } : {}
    return ask(site.h, method, `${V1}${path}`, body, headers as Record<string, string>)
  }
  const model = (kind: keyof typeof types, parent: string | null, values: unknown[] = []) => ({
    [kind === 'media' ? 'mediaType' : 'documentType']: { id: types[kind] },
    parent: parent ? { id: parent } : null,
    values,
    variants: [{ culture: null, segment: null, name: 'Only there' }],
  })
  const make = async (
    kind: keyof typeof types,
    parent: string | null,
    there = true,
    over: object = {},
  ) => {
    const id = randomUUID()
    const made = await send('POST', `/${kind}`, { id, ...model(kind, parent), ...over }, there)
    expect(made.status, made.said).toBe(201)
    return id
  }

  beforeAll(async () => {
    site = await hostedContent()
    const opened = await ask(site.h, 'POST', `${BACKOFFICE}/crombolo/api/workspaces`, {
      name: 'Spring',
    })
    expect(opened.status, opened.said).toBe(201)
    space = (JSON.parse(opened.said) as { key: string }).key
    types.element = (await new ContentTypeRepository(site.db).byAlias('highlight'))?.key as string
    types.media = randomUUID()
    const photo = {
      ...{
        id: types.media,
        alias: 'photo',
        name: 'Photo',
        description: null,
        icon: 'icon-picture',
      },
      ...{ allowedAsRoot: true, variesByCulture: false, variesBySegment: false, isElement: false },
      ...{ properties: [property('words', 'Words')], containers: [], compositions: [] },
      ...{ allowedMediaTypes: [{ mediaType: { id: types.media }, sortOrder: 0 }], parent: null },
    }
    const made = await send('POST', '/media-type', photo, false)
    expect(made.status, made.said).toBe(201)
    for (const [path, alias] of [
      [`/media-type/${types.media}`, 'words'],
      [`/document-type/${types.element}`, 'heading'],
    ] as const) {
      const type = JSON.parse((await send('GET', path)).said) as {
        properties: Array<{ alias: string; validation: object }>
      }
      const saved = await send('PUT', path, {
        ...type,
        properties: type.properties.map((p) =>
          p.alias === alias ? { ...p, validation: { ...p.validation, mandatory: true } } : p,
        ),
      })
      expect(saved.status, saved.said).toBe(200)
    }
  })
  afterAll(() => site?.close())

  const FIELDS = { media: 'words', element: 'heading' }
  const said = (alias: string) => [{ alias, culture: null, segment: null, value: 'There' }]
  const VALUE = { media: said(FIELDS.media), element: said(FIELDS.element) }
  for (const kind of ['media', 'element'] as const) {
    test(`${kind}: checked against the workspace's own type before it is saved`, async () => {
      const id = await make(kind, null, true, { values: VALUE[kind] })
      for (const [method, path] of [
        ['PUT', `/${kind}/${id}/validate`],
        ['POST', `/${kind}/validate`],
      ] as const) {
        const said = await send(method, path, model(kind, null))
        expect(said.status, `${method}: ${said.said}`).toBe(400)
        expect(said.said).toContain(FIELDS[kind])
        const given = await send(method, path, model(kind, null, VALUE[kind]))
        expect(given.status, `${method}: ${given.said}`).toBe(200)
      }
      // Main's own type asks for nothing.
      const main = await send('POST', `/${kind}/validate`, model(kind, null), false)
      expect(main.status, main.said).toBe(200)
    })

    test(`${kind}: what is above it is as the workspace has it`, async () => {
      const folder =
        kind === 'media' ? await make('media', null, true, { values: VALUE.media }) : randomUUID()
      if (kind === 'element') {
        const made = await send(
          'POST',
          '/element/folder',
          { id: folder, name: 'Shelf', parent: null },
          false,
        )
        expect(made.status, made.said).toBe(201)
      }
      const [one, two] = [
        await make(kind, folder, true, { values: VALUE[kind] }),
        await make(kind, null, true, { values: VALUE[kind] }),
      ]
      const at = `/item/${kind}/ancestors?id=${one}&id=${two}`
      const { said } = await send('GET', at)
      expect((JSON.parse(said) as Above).map((i) => [i.id, i.ancestors.map((a) => a.id)])).toEqual([
        [one, [folder]],
        [two, []],
      ])
      const main = JSON.parse((await send('GET', at, undefined, false)).said) as Above
      expect(main.flatMap((i) => i.ancestors)).toEqual([])
    })
  }
})
