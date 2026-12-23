import { BUILTIN_DATA_TYPES, storageTypeFor } from './builtin.ts'
import { effectiveProperties } from './compositions.ts'
import { typeKeyFor } from './keys.ts'
import type { SchemaBlock, SchemaSet } from './model.ts'

export function pascal(alias: string): string {
  const cleaned = alias.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) =>
    next ? next.toUpperCase() : '',
  )
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

/**
 * A content type a data type names: by alias, by the key its file gives, or by
 * the key it derives (story 161).
 */
export function contentTypeAliasOf(set: SchemaSet, value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const wanted = value.trim().toLowerCase()
  return set.contentTypes.find(
    (t) =>
      t.alias.toLowerCase() === wanted ||
      (t.key ?? typeKeyFor('document', t.alias)).toLowerCase() === wanted,
  )?.alias
}

/** The element types a block data type allows, by alias, for its content and its settings. */
export function blockElements(
  set: SchemaSet,
  config: Record<string, unknown>,
  tables?: readonly SchemaBlock[],
) {
  if (tables)
    return {
      content: [...new Set(tables.map((b) => b.element))],
      settings: [...new Set(tables.flatMap((b) => (b.settings ? [b.settings] : [])))],
    }
  const blocks = Array.isArray(config.blocks)
    ? (config.blocks as Array<Record<string, unknown>>)
    : []
  const content = blocks.flatMap((b) => contentTypeAliasOf(set, b.contentElementTypeKey) ?? [])
  const settings = blocks.flatMap((b) => contentTypeAliasOf(set, b.settingsElementTypeKey) ?? [])
  return { content: [...new Set(content)], settings: [...new Set(settings)] }
}

const elementUnion = (aliases: string[]) =>
  aliases.length === 0
    ? 'PublishedElement'
    : aliases.map((a) => `TypedElement<${pascal(a)}>`).join(' | ')

/** A data type's editor and configuration, the site's own or a built-in one. */
export function dataTypeOf(
  set: SchemaSet,
  dataTypeAlias: string,
): {
  editor: string | undefined
  config: Record<string, unknown>
  blocks?: readonly SchemaBlock[]
} {
  const custom = set.dataTypes.find((d) => d.alias === dataTypeAlias)
  const builtIn = BUILTIN_DATA_TYPES.find((b) => b.alias === dataTypeAlias)
  return {
    editor: custom?.editor ?? builtIn?.editor,
    config: (custom?.config ?? builtIn?.config ?? {}) as Record<string, unknown>,
    blocks: custom?.blocks,
  }
}

/** What a template receives for a property of this data type (see `@crombolo/render` values). */
function tsTypeFor(set: SchemaSet, dataTypeAlias: string): string {
  const { editor, config, blocks } = dataTypeOf(set, dataTypeAlias)
  if (!editor) return 'unknown'
  switch (editor) {
    case 'Umbraco.TrueFalse':
      return 'boolean'
    case 'Umbraco.ContentPicker':
      return 'PublishedContent | null'
    case 'Umbraco.DocumentPicker.Multiple':
      return 'PublishedContent[]'
    // These can name media, which is looked up as it is read (story 197): awaited.
    case 'Umbraco.MultiNodeTreePicker':
      return 'Promise<PublishedContent[]>'
    case 'Umbraco.MultiUrlPicker':
    case 'Umbraco.UrlPicker.Single':
      return 'Promise<Link[]>'
    case 'Umbraco.MediaPicker3':
      return 'Promise<MediaWithCrops[]>'
    case 'Umbraco.MediaPicker.Single':
      return 'Promise<MediaWithCrops | null>'
    case 'Umbraco.RichText':
      return 'string | Promise<string>'
    case 'Umbraco.ElementPicker': {
      // `allowedContentTypes` is a comma-separated list of element type keys, as
      // Umbraco's AllowedContentTypeKeysParser reads it. Narrowing to those types
      // is what makes `hero.value('body')` typed rather than `unknown`.
      const raw = config.allowedContentTypes
      const allowed = Array.isArray(raw)
        ? raw.map(String)
        : typeof raw === 'string'
          ? raw.split(',')
          : []
      const aliases = allowed
        .map((value) => value.trim())
        .filter(Boolean)
        .flatMap((value) => contentTypeAliasOf(set, value) ?? [])
      // `Array<>` not `[]`: a union of two element types would otherwise bind as
      // `A | (B[])`.
      return `Array<${elementUnion([...new Set(aliases)])}>`
    }
    case 'Umbraco.Tags':
    case 'Umbraco.CheckBoxList':
    case 'Umbraco.DropDown.Flexible':
    case 'Umbraco.DropDown.Single':
    case 'Umbraco.MultipleTextstring':
    // Members' keys: members are not looked up on a page.
    case 'Umbraco.MemberPicker.Multiple':
      return 'string[]'
    case 'Umbraco.UploadField':
    case 'Umbraco.MarkdownEditor':
    case 'Umbraco.Plain.String':
    case 'Umbraco.EmailAddress':
    case 'Umbraco.ColorPicker.EyeDropper':
    case 'Umbraco.RadioButtonList':
    // A member's `umb://member/…` reference: members are not looked up on a page.
    case 'Umbraco.MemberPicker':
      return 'string'
    case 'Crombolo.FormPicker':
      return 'SchemaForm | PickedForm | null'
    // Story 567: what the references name, read as the page is drawn; `references()` has them.
    case 'Crombolo.Commerce.Products':
      return 'Promise<Product[]>'
    case 'Crombolo.Commerce.Collection':
      return 'Promise<CollectionWithProducts | null>'
    case 'Umbraco.Decimal':
      return 'number'
    // Both ends, the same when the slider picks no range.
    case 'Umbraco.Slider':
    case 'Umbraco.Slider.Range':
      return '{ from: number; to: number }'
    case 'Umbraco.ColorPicker':
      return '{ value: string; label: string } | null'
    case 'Umbraco.ImageCropper':
      return 'ImageCropperValue'
    case 'Umbraco.BlockList': {
      const { content, settings } = blockElements(set, config, blocks)
      return `BlockListValue<BlockItem & { content: ${elementUnion(content)}; settings: ${settings.length ? `${elementUnion(settings)} | null` : 'PublishedElement | null'} }>`
    }
    case 'Umbraco.BlockGrid': {
      const { content } = blockElements(set, config, blocks)
      return `BlockListValue<BlockGridItem & { content: ${elementUnion(content)} }>`
    }
    // One block, or null (story 345).
    case 'Umbraco.SingleBlock': {
      const { content, settings } = blockElements(set, config, blocks)
      return `(BlockItem & { content: ${elementUnion(content)}; settings: ${settings.length ? `${elementUnion(settings)} | null` : 'PublishedElement | null'} }) | null`
    }
  }
  switch (storageTypeFor(editor)) {
    case 'Integer':
    case 'Decimal':
      return 'number'
    case 'Date':
    case 'Nvarchar':
      return 'string'
    default:
      return editor === 'Umbraco.TextArea' || editor === 'Umbraco.RichText' ? 'string' : 'unknown'
  }
}

export interface GenerateTypesOptions {
  /**
   * Types written in TypeScript (story 499): a template imports such a type's own
   * file, so it gets an interface here only where a type that stays names it.
   */
  leaveOut?: ReadonlySet<string>
}

/** The content types a loaded schema holds as TypeScript definitions, by alias. */
export function definedInTypeScript(files: ReadonlyMap<string, string>): Set<string> {
  return new Set(
    [...files]
      .filter(([key, file]) => !key.includes(':') && file.endsWith('.type.ts'))
      .map(([key]) => key),
  )
}

/** The interfaces for a site's types; empty when every type is left out. */
export function generateTypes(set: SchemaSet, options: GenerateTypesOptions = {}): string {
  const interfaces = new Map<string, string[]>()
  for (const t of [...set.contentTypes].sort((a, b) => a.alias.localeCompare(b.alias))) {
    const lines = [`/** ${t.name}${t.description ? ` — ${t.description}` : ''} */`]
    lines.push(`export interface ${pascal(t.alias)} {`)
    const properties = effectiveProperties(set, t)
    const byAlias = new Map(properties.map((p) => [p.alias, p]))
    for (const p of [...byAlias.values()].sort((a, b) => a.alias.localeCompare(b.alias))) {
      if (p.description) lines.push(`  /** ${p.description} */`)
      lines.push(`  ${JSON.stringify(p.alias)}${p.mandatory ? '' : '?'}: ${tsTypeFor(set, p.type)}`)
    }
    lines.push('}', '')
    interfaces.set(t.alias, lines)
  }
  const kept = new Set([...interfaces.keys()].filter((alias) => !options.leaveOut?.has(alias)))
  if (kept.size === 0) return ''
  // One left out is written after all when a kept type's blocks or pickers name it.
  for (let grew = true; grew; ) {
    grew = false
    const body = [...kept].flatMap((alias) => interfaces.get(alias) as string[]).join('\n')
    for (const alias of interfaces.keys())
      if (!kept.has(alias) && new RegExp(`<${pascal(alias)}>`).test(body)) {
        kept.add(alias)
        grew = true
      }
  }
  const aliases = [...interfaces.keys()].filter((alias) => kept.has(alias))
  const out: string[] = [
    '// Generated by `crombolo generate` from the type files. Do not edit.',
    '',
    'export interface ContentTypeProperties {',
    ...aliases.map((alias) => `  ${JSON.stringify(alias)}: ${pascal(alias)}`),
    '}',
    '',
    'export type ContentTypeAlias = keyof ContentTypeProperties',
    '',
    ...aliases.flatMap((alias) => interfaces.get(alias) as string[]),
  ]
  // Import only the value types the generated interfaces use.
  const body = out.join('\n')
  const used = [
    'BlockGridItem',
    'BlockItem',
    'BlockListValue',
    'CollectionWithProducts',
    'ImageCropperValue',
    'Link',
    'MediaWithCrops',
    'PublishedContent',
    'PublishedElement',
    'PublishedMedia',
    'Product',
    'PickedForm',
    'SchemaForm',
    'TypedElement',
  ].filter((name) => new RegExp(`\\b${name}\\b`).test(body.split('\n').slice(2).join('\n')))
  if (used.length > 0)
    out.splice(2, 0, `import type { ${used.join(', ')} } from '@crombolo/crombolo'`, '')
  return `${out.join('\n').trimEnd()}\n`
}
