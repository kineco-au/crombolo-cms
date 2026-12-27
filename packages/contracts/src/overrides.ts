/**
 * Where crombolo's Management API differs from Umbraco's contract on purpose.
 * `OpenApi.json` stays exactly Umbraco's, so a re-copy from a new release is a
 * clean diff; each difference is listed here with its reason, and applied when
 * the contract is loaded and when it is served.
 */
export interface ContractOverride {
  /** The schema under `components.schemas` it changes. */
  schema: string
  story: string
  reason: string
  apply(schema: Record<string, unknown>): void
}

export const CONTRACT_OVERRIDES: readonly ContractOverride[] = [
  {
    schema: 'CreateMemberRequestModel',
    story: '035',
    reason:
      'A member who will only ever sign in through an identity provider is created with no password, as external sign-in creates one.',
    apply(schema) {
      schema.required = ((schema.required as string[] | undefined) ?? []).filter(
        (field) => field !== 'password',
      )
    },
  },
  {
    schema: 'SortMediaChildrenByFieldRequestModel',
    story: '915',
    reason:
      'Media has a name in each language, as a page has, so its children are sorted by the names of the language asked for.',
    apply(schema) {
      schema.properties = {
        culture: { type: ['null', 'string'] },
        ...(schema.properties as Record<string, unknown>),
      }
    },
  },
  {
    schema: 'DocumentTypeCompositionRequestModel',
    story: '923',
    reason:
      "A type being edited may vary by language, or be a form's, before it is saved, and a save refuses some compositions for each.",
    apply(schema) {
      schema.properties = {
        ...(schema.properties as Record<string, unknown>),
        variesByCulture: { type: ['null', 'boolean'] },
        isForm: { type: ['null', 'boolean'] },
      }
    },
  },
  {
    schema: 'MediaTypeCompositionRequestModel',
    story: '923',
    reason:
      'A media type being edited may vary by language before it is saved, and a save refuses some compositions for one that does not.',
    apply(schema) {
      schema.properties = {
        ...(schema.properties as Record<string, unknown>),
        variesByCulture: { type: ['null', 'boolean'] },
      }
    },
  },
]

/** Operations crombolo adds to Umbraco's contract, each at a path the contract does not have. */
export const CONTRACT_ADDITIONS: readonly {
  path: string
  story: string
  reason: string
  item: Record<string, unknown>
}[] = [
  {
    path: '/umbraco/management/api/v1/search/indexes/{indexAlias}/document/{documentKey}',
    story: '277',
    reason:
      "Show fields on a search result. Umbraco serves it apart from its contract, at /umbraco/examine, for its own provider alone; here it is every provider's and moves with the back office's path.",
    item: {
      get: {
        tags: ['Search'],
        operationId: 'GetSearchIndexesByIndexAliasDocumentByDocumentKey',
        parameters: ['indexAlias', 'documentKey'].map((name) => ({
          name,
          in: 'path',
          required: true,
          schema: { type: 'string', ...(name === 'documentKey' ? { format: 'uuid' } : {}) },
        })),
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['key', 'documents'],
                  properties: {
                    key: { type: 'string', format: 'uuid' },
                    documents: {
                      type: 'array',
                      items: {
                        type: 'object',
                        required: ['fields'],
                        properties: {
                          fields: {
                            type: 'array',
                            items: {
                              type: 'object',
                              required: ['name', 'values'],
                              properties: {
                                name: { type: 'string' },
                                type: { type: ['null', 'string'] },
                                values: { type: 'array', items: { type: 'string' } },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Forbidden' },
          '404': { description: 'Not Found' },
        },
      },
    },
  },
]

/** The contract with every override and addition applied, leaving the one given untouched. */
export function applyOverrides<
  T extends { paths?: unknown; components: { schemas: Record<string, unknown> } },
>(spec: T): T {
  const copy = structuredClone(spec)
  const paths = (copy.paths ?? {}) as Record<string, unknown>
  for (const addition of CONTRACT_ADDITIONS) {
    if (paths[addition.path]) throw new Error(`The contract already has ${addition.path}`)
    paths[addition.path] = structuredClone(addition.item)
  }
  for (const override of CONTRACT_OVERRIDES) {
    const schema = copy.components.schemas[override.schema] as Record<string, unknown> | undefined
    if (!schema) throw new Error(`The contract has no schema ${override.schema} to override`)
    override.apply(schema)
  }
  return copy
}

const RICH_TEXT_ELEMENTS = {
  oneOf: [
    { $ref: '#/components/schemas/RichTextGenericElement' },
    { $ref: '#/components/schemas/RichTextTextElement' },
  ],
  discriminator: { propertyName: '$type' },
}

/**
 * Schemas crombolo's Delivery API adds to Umbraco's generic contract, where a
 * property's value is an untyped object. `DeliveryApi.json` stays exactly
 * Umbraco's; these are added when it is loaded.
 */
export const DELIVERY_CONTRACT_ADDITIONS: readonly {
  schema: string
  story: string
  reason: string
  definition: Record<string, unknown>
}[] = [
  {
    schema: 'RichTextRootElement',
    story: '216',
    reason:
      "Every rich-text value is this tree, Umbraco's RichTextOutputAsJson form, always on; the HTML form is not served.",
    definition: {
      type: 'object',
      required: ['tag', 'attributes', 'elements', 'blocks'],
      properties: {
        tag: { const: '#root' },
        attributes: { type: 'object' },
        elements: { type: 'array', items: RICH_TEXT_ELEMENTS },
        blocks: { type: 'array', items: { type: 'object' } },
      },
    },
  },
  {
    schema: 'RichTextGenericElement',
    story: '216',
    reason: 'An element of a rich-text tree.',
    definition: {
      type: 'object',
      required: ['$type', 'tag', 'attributes', 'elements'],
      properties: {
        $type: { const: 'RichTextGenericElement' },
        tag: { type: 'string' },
        attributes: { type: 'object' },
        elements: { type: 'array', items: RICH_TEXT_ELEMENTS },
      },
    },
  },
  {
    schema: 'RichTextTextElement',
    story: '216',
    reason: 'A text node of a rich-text tree.',
    definition: {
      type: 'object',
      required: ['$type', 'tag', 'text'],
      properties: {
        $type: { const: 'RichTextTextElement' },
        tag: { const: '#text' },
        text: { type: 'string' },
      },
    },
  },
]
