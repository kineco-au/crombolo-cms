/**
 * Story 892: every operation a workspace offers is tried by one of the files beside this, on what
 * was made in it, on Main's and on Main's changed there, or says here why not; and each it refuses
 * is refused with its reason.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { WORKSPACE_OPERATIONS, WORKSPACE_REFUSALS } from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { MANAGEMENT_API_PATH } from '@crombolo/core'
import { CONTENT_TRIES } from './support/workspace-content-tries.ts'
import { DEFINITION_TRIES } from './support/workspace-definition-tries.ts'
import { FILE_TRIES } from './support/workspace-file-tries.ts'
import {
  type OperationsSite,
  ORIGINS,
  type Origin,
  operationsSite,
} from './support/workspace-operations.ts'

/** Tried on some origins alone, and why. */
const PARTLY: Record<string, string> = {
  PutDocumentVersionByIdPreventCleanup: 'workspace-kept-in.test.ts tries it',
  PutElementVersionByIdPreventCleanup: 'workspace-kept-in.test.ts tries it',
  PostDocumentCreateAndPublish: 'it makes a page, so none is Main’s',
  PostDocumentValidate: 'it changes nothing: pages-in-a-workspace.test.ts tries it',
  PutDocumentByIdValidate: 'it changes nothing: pages-in-a-workspace.test.ts tries it',
  ...Object.fromEntries(
    [
      'PostMediaValidate',
      'PutMediaByIdValidate',
      'PostElementValidate',
      'PutElementByIdValidate',
    ].map((id) => [id, 'it changes nothing: media-and-library-in-a-workspace.test.ts tries it']),
  ),
  PostElementCreateAndPublish: 'it makes an item, so none is Main’s',
  PostMemberType: 'member types are Main’s: read there, and refused a change',
  GetMemberTypeById: 'member types are Main’s',
  PutMemberTypeById: 'member types are Main’s',
  DeleteMemberTypeById: 'member types are Main’s',
  GetMemberTypeByIdCompositionReferences: 'member types are Main’s',
  GetMemberTypeAllowedAtRoot: 'member types are Main’s',
  PostMemberTypeAvailableCompositions: 'member types are Main’s',
  GetMemberTypeBatch: 'member types are Main’s',
  GetMemberTypeByIdSchema: 'member types are Main’s',
  GetMemberTypeByIdExport: 'member types are Main’s',
}

for (const kind of ['Document', 'Media', 'Element'])
  for (const list of ['Root', 'Children'])
    PARTLY[`GetRecycleBin${kind}${list}`] = 'only what is binned: in-some-list.test.ts tries it'

const tries = [CONTENT_TRIES, DEFINITION_TRIES, FILE_TRIES].flatMap((kinds) =>
  Object.values(kinds).flat(),
)

describe('the operations a workspace offers', () => {
  test('are each tried on an item of each origin', () => {
    const tried = new Map<string, Set<Origin>>()
    for (const { operations, origins = ORIGINS } of tries)
      for (const id of operations) tried.set(id, new Set([...(tried.get(id) ?? []), ...origins]))
    const missing = [...WORKSPACE_OPERATIONS].flatMap((id) => {
      const without = ORIGINS.filter((origin) => !tried.get(id)?.has(origin))
      return without.length > 0 && !(id in PARTLY) ? [`${id}: ${without.join(', ')}`] : []
    })
    expect(missing).toEqual([])
  })

  test('are all still offered, where a try or a reason names them', () => {
    const named = [...tries.flatMap((row) => row.operations), ...Object.keys(PARTLY)]
    expect(named.filter((id) => !WORKSPACE_OPERATIONS.has(id))).toEqual([])
  })
})

describe('the operations a workspace refuses', () => {
  let s: OperationsSite
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  test('are each refused with the reason, whatever is asked', async () => {
    const here = await s.opened()
    const operations = new Map(listOperations(loadSpec()).map((o) => [o.operationId, o]))
    for (const [id, reason] of WORKSPACE_REFUSALS) {
      const operation = operations.get(id)
      expect(operation, id).toBeDefined()
      const path = (operation?.path ?? '')
        .replace(MANAGEMENT_API_PATH, '')
        .replace(/\{[^}]+\}/g, crypto.randomUUID())
      const method = (operation?.method ?? '').toUpperCase()
      const answer = await s.send(method, path, method === 'GET' ? undefined : {}, here)
      expect(`${id} ${answer.status}`).toBe(`${id} 409`)
      expect(await answer.text()).toContain(reason)
    }
  })
})
