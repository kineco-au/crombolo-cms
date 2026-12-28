/**
 * Story 974: a purge of what Main has retired leaves a field an open workspace still has, with
 * its text, and says which workspace; it goes at the next purge once that workspace is closed.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { cli, localSite } from './support/local-site.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(300_000)

let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
})
afterAll(() => s.close())

type Type = Record<string, unknown> & { alias: string; name: string; properties: object[] }

/** A field Main has removed from its type, which a workspace's own copy still has, with text. */
async function removedInMain(at: OperationsSite, named: string) {
  const type = await makeType(at, PAGE, undefined, {
    properties: [property('words', 'Words'), { ...property('kept', 'Kept'), sortOrder: 1 }],
  })
  const body = (text: string) => ({
    values: [{ alias: 'words', culture: null, segment: null, value: text }],
    variants: [{ culture: null, segment: null, name: 'Has words' }],
  })
  const page = at.keyOf(
    await at.ok('POST', '/document', { documentType: { id: type }, parent: null, ...body('Main') }),
  )
  const untouched = at.keyOf(
    await at.ok('POST', '/document', { documentType: { id: type }, parent: null, ...body('Main') }),
  )
  const workspace = await at.opened(named)
  const there = await at.read<Type>(`/document-type/${type}`, workspace)
  const renamed = { ...there, name: `${there.name} there` }
  await at.ok('PUT', `/document-type/${type}`, renamed, workspace)
  await at.ok('PUT', `/document/${page}`, body('Written there'), workspace)
  const main = await at.read<Type>(`/document-type/${type}`)
  const without = main.properties.filter((p) => (p as { alias: string }).alias !== 'words')
  await at.ok('PUT', `/document-type/${type}`, { ...main, properties: without })
  return { type, alias: main.alias, page, untouched, workspace }
}
const words = async (at: OperationsSite, page: string, workspace?: string) =>
  (
    await at.read<{ values: Array<{ alias: string; value: unknown }> }>(
      `/document/${page}`,
      workspace,
    )
  ).values.find((v) => v.alias === 'words')?.value

const soon = () => new Date(Date.now() + 60_000)

describe(`a field Main removed (${dialectUnderTest})`, () => {
  test('is kept at a purge while an open workspace has it, and goes once that is closed', async () => {
    const types = new ContentTypeRepository(s.db)
    const { alias, page, untouched, workspace } = await removedInMain(s, 'Still has it')
    const purged = async () =>
      (await types.purgeRetired(soon())).filter((p) => p.type === alias).map((p) => p.alias)
    const texts = async () => [
      await words(s, page, workspace),
      await words(s, untouched, workspace),
    ]
    expect(await texts()).toEqual(['Written there', 'Main'])
    expect(await purged()).toEqual([])
    expect(await texts()).toEqual(['Written there', 'Main'])
    expect(await types.retiredInWorkspaces(soon())).toEqual([
      { type: alias, alias: 'words', workspaces: ['Still has it'] },
    ])

    await s.ok('DELETE', `${WORKSPACES}/${workspace}`)
    expect(await types.retiredInWorkspaces(soon())).toEqual([])
    expect(await purged()).toEqual(['words'])
  })

  test('goes at a purge where the workspace has removed it too', async () => {
    const types = new ContentTypeRepository(s.db)
    const { alias, type, workspace } = await removedInMain(s, s.fresh('Has not'))
    const there = await s.read<Type>(`/document-type/${type}`, workspace)
    const properties = there.properties.filter((p) => (p as { alias: string }).alias !== 'words')
    await s.ok('PUT', `/document-type/${type}`, { ...there, properties }, workspace)
    expect(await types.retiredInWorkspaces(soon())).toEqual([])
    expect((await types.purgeRetired(soon())).filter((p) => p.type === alias)).toEqual([
      { type: alias, alias: 'words' },
    ])
  })
})

test(`a field Main gives a value per segment keeps its text in a workspace (${dialectUnderTest})`, async () => {
  const { type, page, untouched, workspace } = await removedInMain(s, s.fresh('Segments'))
  const there = await s.read<Type>(`/document-type/${type}`, workspace)
  await s.ok('PUT', `/document-type/${type}`, there)
  expect(await words(s, page, workspace)).toBe('Written there')
  const types = new ContentTypeRepository(s.db)
  const main = await types.byKey(type)
  if (!main) throw new Error('no type')
  const properties = main.properties.map((p) => ({ ...p, variesBySegment: true }))
  await types.save({ ...main, variesBySegment: true, properties })
  expect(await words(s, page, workspace)).toBe('Written there')
  expect(await words(s, untouched, workspace)).toBe('Main')
})

test('`crombolo types purge` names the field and the workspace', async () => {
  const folder = localSite('purge-keeps')
  const site = await operationsSite({ folder })
  try {
    const { alias, page, workspace } = await removedInMain(site, 'Autumn')
    const args = ['types', 'purge', '--older-than', '0', '--backup-taken']
    const ran = cli(folder, [...args, '-o', 'json'])
    expect(ran.code, ran.err).toBe(0)
    expect(JSON.parse(ran.out)).toMatchObject({
      purged: [],
      kept: [{ field: `${alias}.words`, workspaces: ['Autumn'] }],
      changed: false,
    })
    expect(cli(folder, args).out).toContain(`${alias}.words: the workspace "Autumn" still has it`)
    expect(await words(site, page, workspace)).toBe('Written there')
  } finally {
    await site.close()
  }
})
