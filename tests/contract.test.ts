import { describe, expect, test } from 'bun:test'
import {
  CONTRACT_OVERRIDES,
  findDuplicateOperationIds,
  listOperations,
  loadSpec,
  loadUmbracoSpec,
  parsePath,
  servedContract,
} from '@crombolo/contracts'

/**
 * These counts pin the vendored contract to Umbraco release-19.0.0. If they
 * move, the contract was re-vendored from a different version — which is fine,
 * but it must be a deliberate, visible change.
 */
const EXPECTED = { paths: 433, operations: 517, schemas: 503 }

describe('vendored OpenAPI contract', () => {
  const spec = loadSpec()

  test('is OpenAPI 3.1.2 for the Umbraco Management API', () => {
    expect(spec.openapi).toBe('3.1.2')
    expect(spec.info.title).toBe('Umbraco Management API')
  })

  test('has the expected surface area', () => {
    const operations = listOperations(spec)
    expect(Object.keys(spec.paths)).toHaveLength(EXPECTED.paths)
    expect(operations).toHaveLength(EXPECTED.operations)
    expect(Object.keys(spec.components.schemas)).toHaveLength(EXPECTED.schemas)
  })

  test('has no duplicate operation ids', () => {
    // The generated client keys its methods on operationId, so a collision
    // silently drops an endpoint from the client.
    expect(findDuplicateOperationIds(listOperations(spec))).toEqual([])
  })

  test('every operation has an id, a version and an area', () => {
    for (const op of listOperations(spec)) {
      expect(op.operationId).toBeTruthy()
      expect(op.version).toBeTruthy()
      expect(op.area).toBeTruthy()
    }
  })

  test('parses the one v1.1 route without disturbing v1', () => {
    expect(parsePath('/umbraco/management/api/v1/document/{id}')).toEqual({
      version: '1',
      area: 'document',
    })
    expect(parsePath('/umbraco/management/api/v1.1/document/{id}/validate')).toEqual({
      version: '1.1',
      area: 'document',
    })
  })

  test('still contains the v1.1 validate operation under its pinned id', () => {
    // Renaming this operation shifts generated client method names.
    const op = listOperations(spec).find((o) => o.operationId === 'PutDocumentByIdValidate')
    expect(op).toBeDefined()
    expect(op?.version).toBe('1.1')
  })

  test('declares the boot-critical anonymous endpoints', () => {
    const ids = new Set(listOperations(spec).map((o) => o.operationId))
    expect(ids).toContain('GetServerStatus')
    expect(ids).toContain('GetServerConfiguration')
  })
})

describe('deliberate differences from the contract', () => {
  const required = (spec: ReturnType<typeof loadSpec>, schema: string) =>
    (spec.components.schemas[schema] as { required?: string[] }).required ?? []

  test("the vendored file stays exactly Umbraco's; each difference is listed with its reason", () => {
    expect(required(loadUmbracoSpec(), 'CreateMemberRequestModel')).toContain('password')
    for (const override of CONTRACT_OVERRIDES) {
      expect(override.reason.length).toBeGreaterThan(0)
      expect(loadUmbracoSpec().components.schemas[override.schema]).toBeDefined()
    }
  })

  test('a member is created without a password (story 035), in what is loaded and what is served', () => {
    expect(required(loadSpec(), 'CreateMemberRequestModel')).not.toContain('password')
    expect(required(loadSpec(), 'CreateMemberRequestModel')).toContain('email')
    const served = JSON.parse(servedContract()) as ReturnType<typeof loadSpec>
    expect(required(served, 'CreateMemberRequestModel')).not.toContain('password')
  })

  test('media is sorted in a language, as pages are (story 915)', () => {
    const fields = (spec: ReturnType<typeof loadSpec>, schema: string) =>
      Object.keys(
        (spec.components.schemas[schema] as { properties: Record<string, unknown> }).properties,
      ).sort()
    const [media, pages] = ['SortMediaChildren', 'SortDocumentChildren'].map((name) =>
      fields(loadSpec(), `${name}ByFieldRequestModel`),
    )
    expect(media).toEqual(pages as string[])
  })

  test('the compositions offered may be asked for more exactly, or as Umbraco asks (story 923)', () => {
    for (const [name, more] of [
      ['DocumentTypeCompositionRequestModel', ['isForm', 'variesByCulture']],
      ['MediaTypeCompositionRequestModel', ['variesByCulture']],
    ] as const) {
      const { properties, required } = loadSpec().components.schemas[name] as {
        properties: Record<string, unknown>
        required: string[]
      }
      expect(Object.keys(properties)).toEqual(expect.arrayContaining([...more]))
      for (const field of more) expect(required).not.toContain(field)
    }
  })
})
