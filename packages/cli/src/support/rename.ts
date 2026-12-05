/**
 * A rename that keeps its content (story 250), as `types rename` and
 * `types property rename` run it: the definition renamed under its key, and
 * every place naming the old alias either listed and refused, or, with
 * --everywhere, rewritten in the same step. Nothing is half renamed.
 */
import { existsSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  type DefinitionChange,
  definedInTypeScript,
  definitionFileKey,
  definitionPath,
  fileNameFor,
  generateTypes,
  isDefinitionFile,
  type LoadedSchema,
  type RenameResult,
  type SchemaContentType,
  type SchemaSet,
  type SchemaTypeKind,
  TYPE_KIND_FILES,
  typeFileKey,
  writeContentType,
  writeDataType,
  writeForm,
  writeWorkflow,
} from '@crombolo/schema'
import {
  type CromboloConfig,
  TemplateRenameClash,
  templateRenameEdits,
  writeWebhookFile,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { type Rename, type SiteReference, siteReferences } from './rename-references.ts'
import type { Io } from './site.ts'
import {
  commitFileEdits,
  definitionFileEdits,
  type EditFlags,
  type EditOutcome,
  type FileEdit,
} from './type-edit.ts'
import { loadTypes, needSchemaDir, refuseProblems } from './types.ts'
import { fileWebhooks } from './webhooks.ts'

export const renameFlags = {
  everywhere: Flags.boolean({
    summary: 'rename it wherever the site names it too: definitions, content files and views',
  }),
}

/** A definition the rename changed, with the file it is kept in and how it is written. */
function changedDefinitions(
  config: CromboloConfig,
  loaded: LoadedSchema,
  after: SchemaSet,
): FileEdit[] {
  const { files, set: before } = loaded
  const edits: FileEdit[] = []
  const pairs = <T>(a: readonly T[] | undefined, b: readonly T[] | undefined) =>
    (b ?? []).flatMap((item, i) => (item !== a?.[i] ? [[a?.[i], item] as const] : []))
  const kinds: Array<[SchemaTypeKind, 'contentTypes' | 'mediaTypes' | 'memberTypes']> = [
    ['document', 'contentTypes'],
    ['media', 'mediaTypes'],
    ['member', 'memberTypes'],
  ]
  /** Those kept in TypeScript: changed in place, and moved with every import of them (story 497). */
  const written: Array<{ change: DefinitionChange; from: string; file: string }> = []
  for (const [kind, list] of kinds)
    for (const [was, now] of pairs(before[list], after[list])) {
      const type = now as SchemaContentType
      const from = (was as SchemaContentType).alias
      // Story 498: a renamed type's template is renamed with it.
      if (kind === 'document')
        try {
          edits.push(...templateRenameEdits(config.componentsDir, type, from, type.alias))
        } catch (error) {
          if (!(error instanceof TemplateRenameClash)) throw error
          throw new CliError('refused', `Nothing was changed: ${error.message}.`)
        }
      const kept = files.get(typeFileKey(kind, from))
      if (isDefinitionFile(kept)) {
        written.push({
          change: { kind, model: type, previousAlias: from },
          from,
          file: kept as string,
        })
        continue
      }
      const file =
        kept ?? join(config.schemaDir, TYPE_KIND_FILES[kind].dir, fileNameFor(type.alias))
      edits.push(...moved(file, from, type.alias, writeContentType(type, kind)))
    }
  for (const [was, now] of pairs(before.dataTypes, after.dataTypes)) {
    const kept = files.get(`data-type:${was?.alias}`)
    if (isDefinitionFile(kept)) {
      written.push({
        change: { kind: 'data', model: now, previousAlias: was?.alias },
        from: was?.alias ?? now.alias,
        file: kept as string,
      })
      continue
    }
    const file = kept ?? join(config.schemaDir, 'data-types', fileNameFor(now.alias))
    edits.push(...moved(file, was?.alias ?? now.alias, now.alias, writeDataType(now)))
  }
  // The renamed one first: what imports it follows it, and is not then written a second way.
  const renamed = written.filter((w) => w.from !== w.change.model.alias)
  const going = new Map(
    renamed.flatMap((w): Array<[string, string]> => {
      const def = loaded.definitions.get(w.file)
      return def
        ? [
            [
              definitionFileKey(w.change.kind, w.change.model.alias),
              definitionPath(loaded.dirs, def.kind, w.change.model.alias, def.folder),
            ],
          ]
        : []
    }),
  )
  const touched = new Set<string>()
  for (const w of [...renamed, ...written.filter((x) => !renamed.includes(x))]) {
    if (touched.has(w.file)) continue
    for (const e of definitionFileEdits(config, w.change, going) ?? []) {
      if (touched.has(e.file)) continue
      touched.add(e.file)
      edits.push(e)
    }
  }
  // One in TypeScript imports the type, and follows it with the type's own file (story 503).
  for (const [was, now] of pairs(before.forms, after.forms)) {
    const file = files.get(`form:${was?.alias}`)
    if (file?.endsWith('.toml')) edits.push({ file, next: writeForm(now) })
  }
  for (const [was, now] of pairs(before.workflows, after.workflows)) {
    const file = files.get(`workflow:${was?.alias}`)
    if (file?.endsWith('.toml')) edits.push({ file, next: writeWorkflow(now) })
  }
  return edits
}

/** A renamed definition's file follows its alias when it was named for it; otherwise it stays. */
function moved(file: string, from: string, to: string, next: string): FileEdit[] {
  if (from === to || basename(file) !== fileNameFor(from)) return [{ file, next }]
  const target = join(dirname(file), fileNameFor(to))
  if (target === file) return [{ file, next }]
  if (existsSync(target))
    throw new CliError(
      'refused',
      `Nothing was changed: the site already keeps something as "${to}".`,
    )
  return [
    { file, next: null },
    { file: target, next },
  ]
}

/** The webhooks that name a renamed type, rewritten for it. */
function webhookEdits(config: CromboloConfig, rename: Rename): SiteReference[] {
  if (rename.what !== 'type' || rename.kind !== 'document') return []
  // One in TypeScript imports the type, and follows it with the type's own file.
  return fileWebhooks(config).flatMap(({ alias, webhook, file }) =>
    file.endsWith('.toml') && webhook.contentTypeKeys.includes(rename.from)
      ? [
          {
            in: `webhook "${alias}"`,
            how: 'content types',
            rewrite: {
              file,
              next: writeWebhookFile(
                webhook,
                webhook.contentTypeKeys.map((t) => (t === rename.from ? rename.to : t)),
              ),
            },
          },
        ]
      : [],
  )
}

export interface RenameOutcome extends EditOutcome {
  renamed: { from: string; to: string }
  /** Each place that named the old alias, rewritten with it. */
  alsoIn: string[]
}

/**
 * Checks, writes and applies a rename. Refused, listing them, while anything
 * else names the old alias, unless --everywhere; then refused only when one of
 * them cannot be rewritten safely.
 */
export async function commitRename(
  io: Io,
  config: CromboloConfig,
  rename: Rename,
  renamed: (set: SchemaSet) => RenameResult,
  change: string,
  flags: EditFlags & { everywhere?: boolean },
): Promise<RenameOutcome> {
  needSchemaDir(config)
  const loaded = loadTypes(config)
  refuseProblems(loaded.problems, config.schemaDir)
  const result = renamed(loaded.set)
  if (!result.ok) throw new CliError('refused', `Nothing was changed: ${result.reason}.`)
  const site = siteReferences(config, loaded.set, rename)
  const elsewhere: SiteReference[] = [
    ...result.references.map((r) => ({ in: r.in, how: r.how, rewrite: { file: '', next: '' } })),
    ...webhookEdits(config, rename),
    ...site.references,
  ]
  const said = (r: SiteReference) => `${r.in} (${r.how})`
  if (elsewhere.length > 0 && !flags.everywhere)
    throw new CliError('refused', `Nothing was changed: "${rename.from}" is named elsewhere.`, {
      hint: `--everywhere renames it there too. \`crombolo types show ${rename.what === 'property' ? rename.type : rename.from}\` lists where it is used.`,
      details: elsewhere.map(said),
    })
  const unsafe = elsewhere.flatMap((r) =>
    'unsafe' in r.rewrite ? [`${said(r)}: ${r.rewrite.unsafe}`] : [],
  )
  if (unsafe.length > 0)
    throw new CliError(
      'refused',
      'Nothing was changed: not every place naming it can be renamed safely.',
      {
        hint: 'Change these by hand, then rename again.',
        details: unsafe,
      },
    )
  const edits = [
    ...changedDefinitions(config, loaded, result.set),
    ...elsewhere.flatMap((r) => ('file' in r.rewrite && r.rewrite.file ? [r.rewrite] : [])),
  ]
  const lines = [
    change,
    ...elsewhere.map((r) => `  also in ${said(r)}`),
    ...site.notes.map((n) => `note     ${n}`),
  ]
  const outcome = await commitFileEdits(io, { config, alias: rename.from, edits }, lines, flags)
  if (outcome.applied) await regenerateModelTypes(io, config)
  return { ...outcome, renamed: { from: rename.from, to: rename.to }, alsoIn: elsewhere.map(said) }
}

/** The views' generated model types, kept in step when the site has them. */
async function regenerateModelTypes(io: Io, config: CromboloConfig) {
  const target = join(config.schemaDir, 'content-types.d.ts')
  if (!existsSync(target)) return
  const loaded = loadTypes(config)
  const text = generateTypes(loaded.set, { leaveOut: definedInTypeScript(loaded.files) })
  if (text === '') return rm(target)
  await writeFile(target, text)
  io.say('  The views’ model types are written again.')
}

export const renameSpec = {
  effects: 'idempotent',
  cardinality: 'single',
  outputFields: [
    { name: 'type', type: 'string' },
    { name: 'changed', type: 'boolean' },
    { name: 'applied', type: 'boolean' },
    { name: 'findings', type: 'array', items: { type: 'string' } },
    { name: 'schema', type: 'string', nullable: true },
    { name: 'renamed', type: 'object' },
    { name: 'alsoIn', type: 'array', items: { type: 'string' } },
  ],
  errors: ['not_found', 'usage', 'refused'],
} as const
