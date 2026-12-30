/**
 * Story 1101: what ships changed in a workspace once its types are copied, which name it: its pages
 * take what it holds there, and publishing brings it to Main.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { managementApiPath } from '@crombolo/core'
import { ContentTypeRepository, DataTypeRepository } from '@crombolo/data'
import { dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { closeManyTypes, manyTypesSite } from './support/many-types.ts'

afterEach(closeManyTypes, 60_000)
afterAll(dropBesides, 60_000)

const V1 = managementApiPath(BACKOFFICE)

type Model = Record<string, unknown> & {
  id: string
  properties: Array<Record<string, unknown>>
  compositions: unknown[]
}
type Item = { values: Array<{ alias: string; value: unknown }> }

/** A site whose type `plain` is composed of `seoFields` and has a number of `textarea`. */
async function site() {
  const s = await manyTypesSite(4)
  const ok = async <T>(method: string, path: string, body?: unknown, workspace?: string) => {
    const answer = await s.send(method, `${V1}${path}`, body, workspace)
    const text = await answer.text()
    expect(answer.ok, `${method} ${path}: ${text}`).toBe(true)
    return { value: (text ? JSON.parse(text) : undefined) as T, headers: answer.headers }
  }
  const seo = (await new ContentTypeRepository(s.db).byAlias('seoFields'))?.key as string
  const text = (await new DataTypeRepository(s.db).byAlias('textarea'))?.key as string
  const { key: type } = await s.makes('plain')
  const model = (await ok<Model>('GET', `/document-type/${type}`)).value
  const [title, intro] = model.properties
  await ok('PUT', `/document-type/${type}`, {
    ...model,
    compositions: [{ documentType: { id: seo }, compositionType: 'Composition' }],
    properties: [title, { ...intro, dataType: { id: text } }],
  })
  const values = (given: Record<string, unknown>) =>
    Object.entries(given).map(([alias, value]) => ({ alias, culture: null, segment: null, value }))
  return {
    ...s,
    ok,
    seo,
    text,
    /** Main's types change, and the workspace is built again as it next saves something. */
    async follows(workspace: string) {
      await s.makes('mains')
      await s.makes('again', workspace)
    },
    async page(given: Record<string, unknown>, workspace?: string) {
      const made = await ok(
        'POST',
        '/document',
        {
          documentType: { id: type },
          template: null,
          parent: null,
          values: values(given),
          variants: [{ culture: null, segment: null, name: 'One' }],
        },
        workspace,
      )
      return made.headers.get('umb-generated-resource') as string
    },
    async gives(key: string, given: Record<string, unknown>, workspace?: string) {
      const page = (await ok<Item>('GET', `/document/${key}`, undefined, workspace)).value
      const kept = page.values.filter(({ alias }) => !(alias in given))
      await ok(
        'PUT',
        `/document/${key}`,
        { ...page, values: [...kept, ...values(given)] },
        workspace,
      )
    },
    async holds(key: string, workspace?: string) {
      const page = (await ok<Item>('GET', `/document/${key}`, undefined, workspace)).value
      return Object.fromEntries(page.values.map(({ alias, value }) => [alias, value]))
    },
  }
}

test(`a field added to seoFields there is its pages' once more is built, and Main's once published (${dialectUnderTest})`, async () => {
  const s = await site()
  const page = await s.page({ title: 'Welcome' })
  const space = await s.opens('Spring')
  await s.makes('builds', space)
  const seo = (await s.ok<Model>('GET', `/document-type/${s.seo}`, undefined, space)).value
  const teaser = {
    ...seo.properties[0],
    id: crypto.randomUUID(),
    alias: 'teaser',
    name: 'Teaser',
    sortOrder: 50,
  }
  await s.ok(
    'PUT',
    `/document-type/${s.seo}`,
    { ...seo, properties: [...seo.properties, teaser] },
    space,
  )
  await s.follows(space)
  await s.gives(page, { teaser: 'Soon' }, space)
  expect(await s.holds(page, space)).toMatchObject({ title: 'Welcome', teaser: 'Soon' })
  expect(await s.holds(page)).not.toHaveProperty('teaser')
  await s.publishes(space)
  expect(await s.holds(page)).toMatchObject({ title: 'Welcome', teaser: 'Soon' })
}, 60_000)

test(`textarea made a number there converts what its pages hold, and is so once published (${dialectUnderTest})`, async () => {
  const s = await site()
  const page = await s.page({ title: 'Welcome', intro: '5' })
  const space = await s.opens('Spring')
  await s.makes('builds', space)
  await s.gives(page, { intro: '6' }, space)
  const type = (
    await s.ok<Record<string, unknown>>('GET', `/data-type/${s.text}`, undefined, space)
  ).value
  await s.ok(
    'PUT',
    `/data-type/${s.text}`,
    {
      ...type,
      editorAlias: 'Umbraco.Integer',
      editorUiAlias: 'Umb.PropertyEditorUi.Integer',
      values: [],
    },
    space,
  )
  await s.follows(space)
  expect(await s.holds(page, space)).toMatchObject({ intro: 6 })
  expect(await s.holds(page)).toMatchObject({ intro: '5' })
  await s.gives(page, { intro: 7 }, space)
  expect(await s.holds(page, space)).toMatchObject({ intro: 7 })
  await s.publishes(space)
  expect(await s.holds(page)).toMatchObject({ intro: 7 })
}, 60_000)
