/**
 * The flow every type-editing command shares (story 248): find the type, make
 * the change in memory, check it against a copy of the site's definitions as
 * `types check` would, and only then write it and apply it. A refused apply
 * puts the definition back as it was, so nothing is left half done. With --to,
 * a hosted site checks it before anything is written, and applies it after
 * (story 374).
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { connect, notAccepted, resolveNodeRef } from '@crombolo/data'
import {
  BUILTIN_DATA_TYPES,
  COMPONENT_DEFINITION_DIRS,
  DefinitionWriteError,
  type DescribedKind,
  definitionEdits,
  definitionPath,
  describedAs,
  type EditResult,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaTypeKind,
  typeFileKey,
  validateSchemaSet,
  type DefinitionChange as WrittenChange,
} from '@crombolo/schema'
import {
  bootstrapDatabase,
  type CromboloConfig,
  checkSchemaDirectory,
  seedKey,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { acceptItemsFlag, itemsAccepted } from './accept.ts'
import { needsType } from './acting.ts'
import { answersRefused, type ThereFlags } from './definitions-there.ts'
import { describeSync, problemsOf } from './describe.ts'
import {
  HostedChange,
  type HostedOutcome,
  schemaWritesOf,
  type ToFlags,
  toFlags,
} from './hosted-schema.ts'
import { changeFlags, heldIn } from './in-workspace.ts'
import { inMainFlags, type KindFlags, placeForFiles, siteKey } from './kinds.ts'
import type { Io } from './site.ts'
import { thereFlags } from './site-flags.ts'
import { applySchema, loadTypes, needSchemaDir, refuseProblems, serversField } from './types.ts'
import type { TypesConfig } from './workspace-types.ts'

export const TYPE_KINDS = ['content', 'element', 'form', 'media', 'member'] as const

/** A content, element, form's, media or member type found by its alias, with where it is kept. */
export interface FoundType {
  config: TypesConfig
  kind: SchemaTypeKind
  described: DescribedKind
  type: SchemaContentType
  file: string
}

/**
 * The files a change to a definition writes (story 497): its own changed in place,
 * and those that import it when it moves.
 */
export function definitionFileEdits(
  config: TypesConfig,
  change: WrittenChange,
  moved?: ReadonlyMap<string, string>,
): FileEdit[] {
  const loaded = loadTypes(config)
  try {
    return definitionEdits(loaded, loaded.dirs, change, moved) ?? []
  } catch (error) {
    if (!(error instanceof DefinitionWriteError)) throw error
    throw new CliError('refused', `Nothing was changed: ${error.message}`)
  }
}

/** A definition's change as files, changed in place. */
function commitEdits(
  io: Io,
  definition: { config: TypesConfig; alias: string; file: string },
  edits: FileEdit[],
  change: string[],
  flags: EditFlags & { retire?: boolean },
): Promise<EditOutcome> {
  if (edits.length === 0) {
    io.say(`  ${definition.alias} is already so: nothing to change.`)
    return Promise.resolve({
      type: definition.alias,
      changed: false,
      applied: false,
      findings: [],
      schema: null,
      servers: [],
      hosted: null,
    })
  }
  return commitFileEdits(
    io,
    { config: definition.config, alias: definition.alias, edits },
    change,
    flags,
  )
}

/** The type an alias names, among content, element, forms', media and member types; never a guess. */
export function findType(config: TypesConfig, alias: string, kind?: string): FoundType {
  needSchemaDir(config)
  const loaded = loadTypes(config)
  refuseProblems(loaded.problems, config.schemaDir)
  const content = loaded.set.contentTypes
  const lists: Array<[DescribedKind, SchemaTypeKind, readonly SchemaContentType[]]> = [
    ...(['content', 'element', 'form'] as const).map(
      (of): [DescribedKind, SchemaTypeKind, readonly SchemaContentType[]] => [
        of,
        'document',
        content.filter((t) => describedAs(t) === of),
      ],
    ),
    ['media', 'media', loaded.set.mediaTypes ?? []],
    ['member', 'member', loaded.set.memberTypes ?? []],
  ]
  const wanted = alias.toLowerCase()
  const matches = lists
    .filter(([described]) => !kind || described === kind)
    .flatMap(([described, schemaKind, types]) =>
      types
        .filter((t) => t.alias.toLowerCase() === wanted)
        .map((type) => ({ described, schemaKind, type })),
    )
  if (matches.length > 1)
    throw new CliError('usage', `"${alias}" names more than one kind of type.`, {
      hint: `Name one with --kind ${matches.map((m) => m.described).join(' or --kind ')}.`,
    })
  const match = matches[0]
  if (!match)
    throw new CliError('not_found', `The site has no type called "${alias}".`, {
      hint: '`crombolo types list` lists them.',
    })
  const { described, schemaKind, type } = match
  needsType(schemaKind === 'member')
  const file = loaded.files.get(typeFileKey(schemaKind, type.alias))
  return {
    config,
    kind: schemaKind,
    described,
    type,
    file:
      file ??
      definitionPath(
        config,
        schemaKind === 'document'
          ? type.formType
            ? 'form'
            : type.isElement
              ? 'block'
              : 'page'
          : schemaKind,
        type.alias,
      ),
  }
}

/** The flags every definition edit takes, here only. */
export interface LocalEditFlags extends KindFlags {
  accept?: string | string[]
  'dry-run'?: boolean
  'no-apply'?: boolean
}

/** A type edit's flags: here, and with --to, a hosted site too. */
export interface EditFlags extends LocalEditFlags, ToFlags, ThereFlags {}

/** Only what makes an edit local, for a command whose own flags share a name with --to's. */
export const localOnly = (flags: LocalEditFlags): LocalEditFlags => ({
  'dry-run': flags['dry-run'],
  'no-apply': flags['no-apply'],
  workspace: flags.workspace,
  'without-approval': flags['without-approval'],
  reason: flags.reason,
  accept: flags.accept,
})

export interface EditOutcome {
  type: string
  changed: boolean
  applied: boolean
  /** What the check said the change does to the site's content. */
  findings: string[]
  schema: string | null
  /** The servers it leaves waiting for a restart. */
  servers: string[]
  /** What the --to site did with it; null without --to. */
  hosted: HostedOutcome | null
}

/** A definition's file as it is, and as a change would write it (null removes it). */
export interface DefinitionChange {
  config: TypesConfig
  alias: string
  file: string
  /** How it is written now. */
  current: string
  /** How it would be written; null removes it. */
  next: string | null
}

/**
 * Checks a change to any definition against a copy of the site's definitions
 * and, unless it is a dry run, writes it and applies it, putting the file back
 * when the apply is refused (stories 248, 249, 251).
 */
export async function commitDefinitionEdit(
  io: Io,
  definition: DefinitionChange,
  change: string[],
  flags: EditFlags & { retire?: boolean },
): Promise<EditOutcome> {
  const { config, alias, file, next } = definition
  if (next !== null && next === definition.current) {
    io.say(`  ${alias} is already so: nothing to change.`)
    return {
      type: alias,
      changed: false,
      applied: false,
      findings: [],
      schema: null,
      servers: [],
      hosted: null,
    }
  }
  return commitFileEdits(io, { config, alias, edits: [{ file, next }] }, change, flags)
}

/**
 * The same as `commitDefinitionEdit`, for a command that names no file (the
 * site's definitions, story 254): a refusal's problems say what and where in
 * the definition, never which file holds it.
 */
export async function commitDefinitionEditUnnamed(
  io: Io,
  definition: DefinitionChange,
  change: string[],
  flags: EditFlags & { retire?: boolean },
): Promise<EditOutcome> {
  try {
    return await commitDefinitionEdit(io, definition, change, flags)
  } catch (error) {
    if (!(error instanceof CliError) || !Array.isArray(error.details)) throw error
    throw new CliError(error.kind, error.message, {
      hint: error.hint,
      details: error.details.map((detail) => {
        if (!detail || typeof detail !== 'object') return detail
        const { file: _file, line: _line, ...rest } = detail as Record<string, unknown>
        return rest
      }),
    })
  }
}

const inContent = (config: TypesConfig, file: string): boolean =>
  siteKey(config, file).startsWith('content/')

/** A file a change writes; null removes it. */
export interface FileEdit {
  file: string
  next: string | null
}

/**
 * Several files changed as one (story 250): those among the definitions are
 * checked against a copy first, then all are written and applied, and all put
 * back as they were when the apply is refused.
 */
export async function commitFileEdits(
  io: Io,
  { config, alias, edits }: { config: TypesConfig; alias: string; edits: FileEdit[] },
  change: string[],
  flags: EditFlags & { retire?: boolean },
): Promise<EditOutcome> {
  if (config.there) return config.there.commit(io, { alias, edits }, change, flags)
  const before = await Promise.all(
    edits.map(async ({ file }) => (existsSync(file) ? await readFile(file, 'utf8') : null)),
  )
  const findings = await checkAgainstCopy(config, edits, {
    retire: flags.retire === true,
    apply: !flags['no-apply'],
    accept: itemsAccepted(flags.accept),
  })
  const hosted = await HostedChange.prepare(
    io,
    config,
    flags.to ? schemaWritesOf(config, edits, flags.to) : {},
    flags,
    { retire: flags.retire === true, accept: itemsAccepted(flags.accept) },
  )
  for (const line of change) io.say(`  ${line}`)
  for (const finding of findings) io.say(`  note     ${finding}`)
  if (flags['dry-run']) {
    io.say('\nNothing was changed (--dry-run).')
    return {
      type: alias,
      changed: false,
      applied: false,
      findings,
      schema: null,
      servers: [],
      hosted: hosted?.planned() ?? null,
    }
  }
  // Story 684: a workflow naming types and code or settings holds them in Main.
  // No workspace holds content files: they are what `site apply` reads next, so they change here.
  const content =
    flags.workspace === undefined ? [] : edits.filter((e) => inContent(config, e.file))
  const place = await placeForFiles(
    config,
    edits.filter((e) => !content.includes(e)),
    flags,
  )
  if ('workspace' in place) {
    for (const { file, next } of content) {
      if (next === null) await rm(file, { force: true })
      else await writeFile(file, next)
      io.say(`  changed in the folder now: ${siteKey(config, file)}`)
    }
    io.say(heldIn(place.workspace))
    return {
      type: alias,
      changed: true,
      applied: false,
      findings,
      schema: null,
      servers: [],
      hosted: null,
    }
  }
  const putBack = () =>
    Promise.all(
      edits.map(({ file }, i) => {
        const was = before[i]
        return was === null || was === undefined ? rm(file, { force: true }) : writeFile(file, was)
      }),
    )
  try {
    for (const { file, next } of edits)
      if (next === null) await rm(file, { force: true })
      else {
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, next)
      }
  } catch (error) {
    await putBack()
    throw error
  }
  let schema: string | null = null
  let servers: string[] = []
  if (flags['no-apply']) io.say('\nNot applied here yet: `crombolo types sync` applies it.')
  else
    try {
      const applied = await applySchema(io, config, { forceRetireTypes: flags.retire === true })
      schema = describeSync(applied)
      servers = applied.servers
    } catch (error) {
      // Put back what was there: a definition the site cannot apply is no change.
      await putBack()
      throw error
    }
  await place.after?.()
  const there = hosted ? await hosted.apply(io, config) : undefined
  // The site's later version came into schema.ts: this database takes it too.
  if (there?.raised && !flags['no-apply']) {
    const raised = await applySchema(io, config)
    schema = describeSync(raised)
    servers = [...new Set([...servers, ...raised.servers])]
  }
  return {
    type: alias,
    changed: true,
    applied: !flags['no-apply'],
    findings,
    schema,
    servers,
    hosted: there ? withoutRaised(there) : null,
  }
}

/** A change to a content, element, media or member type (story 248). */
export function commitTypeEdit(
  io: Io,
  found: FoundType,
  result: EditResult | { ok: true; type: null },
  change: string[],
  flags: EditFlags & { retire?: boolean },
): Promise<EditOutcome> {
  if (!result.ok) throw new CliError('refused', `Nothing was changed: ${result.reason}.`)
  const { config, kind, type, file } = found
  const next = result.type
  const edits = next ? definitionFileEdits(config, { kind, model: next }) : [{ file, next: null }]
  return commitEdits(io, { config, alias: type.alias, file }, edits, change, flags)
}

/** A data type the site defines, found by its alias, with where it is kept (story 249). */
export interface FoundDataType {
  config: TypesConfig
  dataType: SchemaDataType
  file: string
}

/** The site's own data type an alias names; a built-in one is refused, since every site shares it. */
export function findDataType(config: TypesConfig, alias: string): FoundDataType {
  needsType(false)
  needSchemaDir(config)
  const loaded = loadTypes(config)
  refuseProblems(loaded.problems, config.schemaDir)
  const wanted = alias.toLowerCase()
  const dataType = loaded.set.dataTypes.find((d) => d.alias.toLowerCase() === wanted)
  if (!dataType) {
    if (BUILTIN_DATA_TYPES.some((d) => d.alias.toLowerCase() === wanted))
      throw new CliError(
        'refused',
        `"${alias}" is built in: every site has it the same, so it is not changed here.`,
        {
          hint: `Make the site's own with \`crombolo types new data-type <alias> --editor <editor>\`, and use that.`,
        },
      )
    throw new CliError('not_found', `The site has no data type called "${alias}".`, {
      hint: '`crombolo types list --kind data` lists them.',
    })
  }
  const file = loaded.files.get(`data-type:${dataType.alias}`)
  return {
    config,
    dataType,
    file: file ?? definitionPath(config, 'data', dataType.alias),
  }
}

/** A change to one of the site's data types (story 249). */
export function commitDataTypeEdit(
  io: Io,
  found: FoundDataType,
  next: SchemaDataType | null,
  change: string[],
  flags: EditFlags,
): Promise<EditOutcome> {
  const edits = next
    ? definitionFileEdits(found.config, { kind: 'data', model: next })
    : [{ file: found.file, next: null }]
  return commitEdits(
    io,
    { config: found.config, alias: found.dataType.alias, file: found.file },
    edits,
    change,
    flags,
  )
}

/** What applying the change would do, from a copy of the definitions; refused when it cannot be applied. */
async function checkAgainstCopy(
  config: TypesConfig,
  edits: readonly FileEdit[],
  { retire, apply, accept }: { retire: boolean; apply: boolean; accept: readonly string[] },
): Promise<string[]> {
  // As the back office refuses it: published, they would be ahead of the files every server reads.
  if (config.main && !config.main.schemaWritable)
    throw new CliError(
      'refused',
      "Types are kept with this site's files, so they can't be changed in a workspace here.",
      { hint: "Change them in the site's code and deploy it." },
    )
  const copy = mkdtempSync(join(tmpdir(), 'crombolo-type-edit-'))
  try {
    const schemaCopy = join(copy, 'schema')
    const componentsCopy = join(copy, 'components')
    cpSync(config.schemaDir, schemaCopy, { recursive: true })
    // The definitions kept beside their templates are part of what is checked (story 496).
    if (existsSync(config.componentsDir))
      cpSync(config.componentsDir, componentsCopy, { recursive: true })
    const places: Array<[string, string]> = [
      [config.schemaDir, schemaCopy],
      ...Object.keys(COMPONENT_DEFINITION_DIRS).map((dir): [string, string] => [
        join(config.componentsDir, dir),
        join(componentsCopy, dir),
      ]),
    ]
    for (const { file, next } of edits) {
      // Content files and views are not definitions: the check is of the definitions alone.
      const place = places.find(([from]) => {
        const within = relative(from, file)
        return !within.startsWith('..') && !isAbsolute(within)
      })
      if (!place) continue
      const inCopy = join(place[1], relative(place[0], file))
      if (next === null) rmSync(inCopy, { force: true })
      else {
        mkdirSync(dirname(inCopy), { recursive: true })
        writeFileSync(inCopy, next)
      }
    }
    const overlay = { ...config, schemaDir: schemaCopy, componentsDir: componentsCopy }
    // What the workspace had already changed is not this change's to answer for (story 923).
    const already = new Set(problemsIn(config).map(problemKey))
    const left = problemsIn(overlay)
    const made = left.filter((p) => !already.has(problemKey(p)))
    const problems = config.main ? made : left
    // Several types with a problem each are mended one after the other, and applied with the last.
    if (!config.main && !apply && made.length === 0 && left.length > 0)
      return [
        `${left.length === 1 ? '1 problem is' : `${left.length} problems are`} left before the types can be applied: see \`crombolo types check\``,
      ]
    if (problems.length > 0)
      throw new CliError('refused', 'Nothing was changed: the site would not accept it.', {
        hint:
          made.length === 0
            ? 'It has these without this change too. To mend them one at a time, add --no-apply to all but the last.'
            : undefined,
        details: problemsOf(problems, overlay.schemaDir),
      })
    const { db } = await bootstrapDatabase(config.main ?? config)
    try {
      const reportOf = (of: CromboloConfig) =>
        // Publishing a workspace gives its types their version, so none is asked for here.
        checkSchemaDirectory(db, config.main ? { ...of, development: true } : of, {
          nodeId: config.nodeId,
          revision: config.schemaRevision,
        })
      const report = await reportOf(overlay)
      const before = config.main ? await reportOf(config) : undefined
      const said = new Set(before?.findings.map(findingKey))
      const outstanding = report.outstanding.filter(
        (f) => !(retire && f.code === 'type-removed-with-content') && !said.has(findingKey(f)),
      )
      const breaking = report.classification === 'breaking' && before?.classification !== 'breaking'
      if (outstanding.length > 0 || breaking)
        throw new CliError('refused', "Nothing was changed: it would change the site's content.", {
          hint: outstanding.some((f) => f.code === 'type-removed-with-content')
            ? '--retire retires the type and keeps its items.'
            : undefined,
          details: outstanding.map((f) => f.message),
        })
      const retired = retire
        ? report.answers.flatMap(({ field, id }) => (field === null ? [id] : []))
        : []
      const asks = notAccepted(report.answers, [...accept, ...retired])
      if (asks.length > 0) throw answersRefused(asks)
      return report.findings
        .filter((f) => (f.kind === 'auto' || f.kind === 'person') && !said.has(findingKey(f)))
        .map((f) => f.message)
    } finally {
      await db.close()
    }
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

const problemsIn = (config: CromboloConfig) => {
  const loaded = loadTypes(config)
  return [...loaded.problems, ...validateSchemaSet(loaded.set)]
}
/** The same problem of the same file, whichever copy of the definitions it was read from. */
const problemKey = (p: { file: string; path: string; message: string }) =>
  [basename(p.file), p.path, p.message].join('\n')
const findingKey = (f: { code: string; message: string }) => `${f.code}\n${f.message}`

const withoutRaised = ({ raised: _, ...outcome }: HostedOutcome & { raised: boolean }) => outcome

/** The flags every type-editing command takes. */
export const editFlags = {
  kind: Flags.string({
    summary: 'the kind, when two types share the alias',
    options: [...TYPE_KINDS],
  }),
  'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
  'no-apply': Flags.boolean({
    summary: 'change it, and leave applying it here to `crombolo types sync`',
  }),
  ...toFlags,
  ...thereFlags,
  ...changeFlags,
  ...inMainFlags,
  accept: acceptItemsFlag,
}

/** What every type-editing command answers with. */
export const editSpec = {
  effects: 'idempotent',
  cardinality: 'single',
  outputFields: [
    { name: 'type', type: 'string' },
    { name: 'changed', type: 'boolean' },
    { name: 'applied', type: 'boolean' },
    { name: 'findings', type: 'array', items: { type: 'string' } },
    { name: 'schema', type: 'string', nullable: true },
    serversField,
    {
      name: 'hosted',
      type: 'object',
      nullable: true,
      description: 'with --to or --profile: what that site did',
    },
  ],
  errors: ['not_found', 'usage', 'refused', 'conflict', 'confirmation_required', 'unavailable'],
} as const

/** "Content type", "Element type"… for a message. */
export const KIND_NOUNS: Record<DescribedKind, string> = {
  content: 'content type',
  element: 'element type',
  form: "form's type",
  media: 'media type',
  member: 'member type',
  data: 'data type',
}

/**
 * A picker's start node from a path (story 249): a page from the site's content
 * files by the key its path gives, the same in every environment; otherwise this
 * site's page, said so; or why there is none.
 */
export async function startNodeAt(io: Io, config: CromboloConfig, path: string): Promise<string> {
  const segments = path
    .split('/')
    .filter(Boolean)
    .map((segment) => segment.trim().toLowerCase().replace(/\s+/g, '-'))
  if (segments.length === 0)
    throw new CliError('usage', '--start-at wants a page’s path, such as /Home/News.')
  if (existsSync(join(config.siteDir, 'content', 'pages', `${segments.join('/')}.ts`)))
    return seedKey(`content/${segments.join('/')}`)
  if (config.dialect === 'sqlite' && !existsSync(config.sqliteFile))
    throw new CliError(
      'not_found',
      `There is no page at ${path} in the site's content files, and no database to look in.`,
    )
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    const found = await resolveNodeRef(db, [ObjectTypes.Document], path)
    if (!found.ok) throw new CliError('not_found', `There is no page at ${path}.`)
    io.say(
      `  note     ${path} is a page of this site, not one of its content files: the start node names it here only.`,
    )
    return found.node.key
  } finally {
    await db.close()
  }
}
