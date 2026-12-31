import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  compositionType,
  DATA_TYPE_PRESETS,
  type DefinitionChange,
  effectiveProperties,
  type LoadedSchema,
  newDefinitionEdit,
  newFormType,
  newType,
  type PresetOptions,
  presetDataType,
  type SchemaTypeKind,
  TYPE_KIND_FILES,
  viewScaffold,
} from '@crombolo/schema'
import { Args, Flags } from '@oclif/core'
import { needsType } from '../../support/acting.ts'
import { dataTypeFlags, presetOptions } from '../../support/data-type-flags.ts'
import { describeDefinition, describeSync, here } from '../../support/describe.ts'
import {
  HostedChange,
  type HostedOutcome,
  schemaWritesOf,
  type ToFlags,
  toFlags,
} from '../../support/hosted-schema.ts'
import { changeFlags, heldIn } from '../../support/in-workspace.ts'
import { inMainFlags, type KindFlags, placeForFiles } from '../../support/kinds.ts'
import type { Io } from '../../support/site.ts'
import { thereFlags } from '../../support/site-flags.ts'
import {
  applySchema,
  loadTypes,
  needSchemaDir,
  parseSet,
  refuseOwnProblems,
  serversField,
} from '../../support/types.ts'
import { inMain, TypesCommand, type TypesConfig } from '../../support/workspace-types.ts'

const TYPE_KINDS: Record<string, SchemaTypeKind> = {
  'content-type': 'document',
  'media-type': 'media',
  'member-type': 'member',
}

/** A form's type (story 740): written as a type of its own, with no template. */
const FORM = 'form'
const KINDS = [...Object.keys(TYPE_KINDS), FORM, 'data-type']

const TYPE_ONLY = [
  'description',
  'icon',
  'at-root',
  'element',
  'tab',
  'title',
  'no-view',
  'compose',
  'allow-child',
  'vary-by-culture',
  'vary-by-segment',
  'library',
  'list-view',
  'list-view-type',
] as const

/** What a form's type takes of what is for types. */
const FORM_TAKES: readonly string[] = ['description', 'icon', 'compose']

/** `<alias> --kind <kind>` as `<kind> <alias>`, which is how the arguments are read. */
function withKindFirst(argv: readonly string[]): string[] {
  const at = argv.findIndex((arg) => arg === '--kind' || arg.startsWith('--kind='))
  if (at < 0) return [...argv]
  const joined = argv[at] !== '--kind'
  const kind = joined ? (argv[at] as string).slice('--kind='.length) : argv[at + 1]
  if (kind === undefined) return [...argv]
  return [kind, ...argv.slice(0, at), ...argv.slice(at + (joined ? 1 : 2))]
}

const many = (summary: string, helpValue: string) =>
  Flags.string({ summary, helpValue, multiple: true })

/** A type or data type file, the view a content type points at, then applied. */
export default class TypesNew extends TypesCommand {
  static override summary =
    'write a type or data type file, and the view it points at, then apply it'
  static override examples = [
    '<%= config.bin %> types new content-type article --at-root --workspace "Articles" --new',
    '<%= config.bin %> types new content-type blog --at-root --allow-child article --list-view',
    '<%= config.bin %> types new tableBooking --kind form --name "Table booking"',
    '<%= config.bin %> types new data-type pageBlocks --editor block-list --block feature --block quote',
    '<%= config.bin %> types new data-type rating --editor slider --min 0 --max 5 --step 0.5',
    '<%= config.bin %> types new data-type brandColour --editor Umbraco.ColorPicker --color "#1b264f=Navy"',
  ]
  static override aliases = ['schema:new']
  static override deprecateAliases = true
  static override args = {
    kind: Args.string({
      required: true,
      options: KINDS,
      description: 'what kind of type; left out with --kind',
    }),
    alias: Args.string({ required: true, description: "the type's alias" }),
  }
  static override flags = {
    kind: Flags.string({
      summary: 'what kind of type, in place of naming it before the alias',
      options: KINDS,
    }),
    name: Flags.string({ summary: "the type's name", helpValue: '<name>' }),
    description: Flags.string({ summary: "the type's description", helpValue: '<text>' }),
    icon: Flags.string({ summary: "the type's icon", helpValue: '<icon>' }),
    'at-root': Flags.boolean({ summary: 'allow it at the root of the tree' }),
    element: Flags.boolean({ summary: 'an element type, for blocks' }),
    tab: Flags.string({ summary: 'the tab its title goes in', helpValue: '<tab>' }),
    title: Flags.boolean({
      summary:
        'start it with a mandatory title: a content type has one unless a composition does, an element type has none',
      allowNo: true,
    }),
    'no-view': Flags.boolean({ summary: 'no view: a type nothing renders' }),
    ...changeFlags,
    ...inMainFlags,
    compose: many('a type it is composed of', '<alias>'),
    'allow-child': many('a type allowed beneath it', '<alias>'),
    'vary-by-culture': Flags.boolean({ summary: 'its content differs by language' }),
    'vary-by-segment': Flags.boolean({ summary: 'its content differs by segment' }),
    library: Flags.boolean({ summary: 'it may be created in the Library' }),
    'list-view': Flags.boolean({ summary: 'show the pages beneath it as a list' }),
    'list-view-type': Flags.string({
      summary: 'the list view data type, instead of the default',
      helpValue: '<alias>',
    }),
    editor: Flags.string({
      summary:
        'data types: the editor it uses, by its short name or its full name (`types editors --all`)',
      helpValue: '<editor>',
    }),
    ...dataTypeFlags(false),
    block: many('data types: an element type offered as a block', '<alias>'),
    set: many(
      'data types: store any other setting as given; JSON when it parses',
      '<setting>=<value>',
    ),
    ...toFlags,
    ...thereFlags,
  }
  static override workspaceUse = 'asks' as const
  static override access = 'site' as const
  static override section = ['code', 'members'] as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'created', type: 'array', items: { type: 'string' } },
      { name: 'schema', type: 'string' },
      serversField,
      {
        name: 'hosted',
        type: 'object',
        nullable: true,
        description: 'with --to or --profile: what that site did',
      },
    ],
    errors: ['not_found', 'conflict', 'refused', 'usage', 'confirmation_required', 'unavailable'],
  } as const

  async run() {
    this.argv = withKindFirst(this.argv)
    const { args, flags } = await this.parse(TypesNew)
    needsType(TYPE_KINDS[args.kind] === 'member')
    const config = await this.typesFor(flags, TYPE_KINDS[args.kind] === 'member')
    needSchemaDir(config)
    const loaded = loadTypes(config)
    if (args.kind === 'data-type') return this.newDataType(args.alias, flags, config, loaded)
    if (flags.editor) this.fail('refused', '--editor is for data types.')
    if (flags.set) this.fail('refused', '--set is for data types.')
    if (args.kind === FORM) {
      const wrong = TYPE_ONLY.filter(
        (flag) => !FORM_TAKES.includes(flag) && flags[flag] !== undefined && flags[flag] !== false,
      )
      if (wrong.length > 0)
        this.fail(
          'refused',
          `${wrong.map((f) => `--${f}`).join(', ')} ${wrong.length === 1 ? 'is' : 'are'} not for a form's type.`,
        )
    }
    const asksVisitors = args.kind === FORM
    const kind = TYPE_KINDS[args.kind] ?? 'document'
    const existing = [
      ...loaded.set.contentTypes,
      ...(loaded.set.mediaTypes ?? []),
      ...(loaded.set.memberTypes ?? []),
    ]
    if (existing.some((type) => type.alias === args.alias))
      this.fail('conflict', `There is already a type with the alias "${args.alias}".`)

    const element = flags.element
    // A composition's title is the page's title: a second one would clash (story 255)
    const composedTitle = (flags.compose ?? []).some((alias) => {
      const composed = compositionType(loaded.set, alias)
      return (
        composed !== undefined &&
        effectiveProperties(loaded.set, composed).some((p) => p.alias.toLowerCase() === 'title')
      )
    })
    const title =
      kind === 'document' && !asksVisitors && (flags.title ?? (!element && !composedTitle))
    const type = asksVisitors
      ? newFormType({
          alias: args.alias,
          name: flags.name,
          description: flags.description,
          icon: flags.icon,
          compose: flags.compose,
        })
      : newType({
          alias: args.alias,
          kind,
          name: flags.name,
          description: flags.description,
          icon: flags.icon,
          allowAtRoot: flags['at-root'],
          element,
          // A content type with nothing in it cannot be published, so it starts with
          // the one property every page has; the other kinds get what they are given.
          tab: title ? (flags.tab ?? 'Content') : undefined,
          compose: flags.compose,
          allowChildren: flags['allow-child'],
          variesByCulture: flags['vary-by-culture'],
          variesBySegment: flags['vary-by-segment'],
          library: flags.library,
          listView: flags['list-view-type'] ?? (flags['list-view'] ? 'listViewContent' : undefined),
        })
    if (
      kind !== 'document' &&
      (type.allowChildren.length > 0 || flags['list-view'] || flags['list-view-type'])
    )
      this.fail('refused', '--allow-child and --list-view are for content types.')
    const kinds = { document: 'contentTypes', media: 'mediaTypes', member: 'memberTypes' } as const
    refuseOwnProblems(
      { ...loaded.set, [kinds[kind]]: [...(loaded.set[kinds[kind]] ?? []), type] },
      `schema/${TYPE_KIND_FILES[kind].dir}/${args.alias}`,
      config.schemaDir,
    )

    const created: string[] = []
    const { file, next: text } = this.newDefinition(loaded, { kind, model: type })
    // Story 684: a workflow naming types and code holds a new type in Main.
    const view =
      kind === 'document' && !asksVisitors && !element && !flags['no-view']
        ? file.replace(/\.type\.ts$/, '.tsx')
        : undefined
    if (config.there) {
      const sent = await config.there.commit(
        this,
        { alias: args.alias, edits: [{ file, next: text }] },
        [
          `added    ${describeDefinition({ kind: 'member type', alias: args.alias, name: type.name })}`,
        ],
        {},
      )
      return {
        created: [`schema/${TYPE_KIND_FILES[kind].dir}/${basename(file)}`],
        schema: sent.schema ?? '',
        servers: [],
        hosted: sent.hosted,
      }
    }
    const place = await placeForFiles(
      config,
      [
        { file, next: text },
        ...(view && !existsSync(view)
          ? [{ file: view, next: viewScaffold(type, { beside: true }) }]
          : []),
      ],
      flags,
    )
    const kindWord =
      kind === 'document'
        ? asksVisitors
          ? "form's type"
          : element
            ? 'element type'
            : 'content type'
        : (`${kind} type` as const)
    const sayAdded = () => {
      this.say(
        `  added    ${describeDefinition({ kind: kindWord, alias: args.alias, name: type.name })}`,
      )

      // A type nothing allows cannot be created anywhere, which is a confusing
      // first five minutes: the editor simply never offers it.
      if (kind === 'document' && !asksVisitors && !element && !type.allowAtRoot) {
        const parents = loaded.set.contentTypes.filter((t) => t.allowChildren.includes(args.alias))
        if (parents.length === 0)
          this.say(
            `  note     nothing allows a "${args.alias}" yet — add it to a parent's allow-children, or pass --at-root`,
          )
      }
    }
    if ('workspace' in place) {
      sayAdded()
      return heldNew(this, place.workspace, [file, ...(view ? [view] : [])], config)
    }
    const hosted = await toHosted(this, config, file, text, flags)
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, text)
    created.push(here(file))
    sayAdded()

    if (view) {
      // Beside its definition, which it is typed from (story 499).
      if (existsSync(view)) this.say(`  exists   ${here(view)}`)
      else {
        await mkdir(join(view, '..'), { recursive: true })
        await writeFile(view, viewScaffold(type, { beside: true }))
        created.push(here(view))
        this.say(`  created  ${here(view)}`)
        if (flags.to) this.say(`  note     the view reaches ${flags.to} with a deploy`)
      }
    }
    const both = await applyBoth(this, config, hosted)
    await place.after?.()
    return { created, ...both }
  }

  private async newDataType(
    alias: string,
    flags: Awaited<ReturnType<TypesNew['parse']>>['flags'],
    config: TypesConfig,
    loaded: LoadedSchema,
  ) {
    const { set } = loaded
    const typeFlags = TYPE_ONLY.filter((flag) => flags[flag] !== undefined && flags[flag] !== false)
    if (typeFlags.length > 0)
      this.fail(
        'refused',
        `${typeFlags.map((f) => `--${f}`).join(', ')} are for types, not data types.`,
      )
    if (!flags.editor)
      this.fail(
        'refused',
        `A data type needs --editor: one of ${Object.keys(DATA_TYPE_PRESETS).join(', ')}, or an editor's full name.`,
      )
    if (set.dataTypes.some((d) => d.alias === alias))
      this.fail('conflict', `There is already a data type with the alias "${alias}".`)
    const options: PresetOptions = { ...presetOptions(flags), block: flags.block }
    const built = presetDataType(
      alias,
      flags.editor,
      options,
      flags.name,
      parseSet(flags.set ?? []),
    )
    if (!built.ok) this.fail('refused', `${built.reason}.`)
    refuseOwnProblems(
      { ...set, dataTypes: [...set.dataTypes, built.dataType] },
      `components/data-types/${alias}`,
      config.schemaDir,
    )
    const { file, next: text } = this.newDefinition(loaded, {
      kind: 'data',
      model: built.dataType,
    })
    const place = await placeForFiles(config, [{ file, next: text }], flags as KindFlags)
    const added = `  added    ${describeDefinition({ kind: 'data type', alias, name: built.dataType.name })}`
    if ('workspace' in place) {
      this.say(added)
      return heldNew(this, place.workspace, [file], config)
    }
    const hosted = await toHosted(this, config, file, text, flags as ToFlags)
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, text)
    this.say(added)
    const both = await applyBoth(this, config, hosted)
    await place.after?.()
    return { created: [here(file)], ...both }
  }

  /** A new definition's file and text; refused where it names something with no file to import. */
  private newDefinition(loaded: LoadedSchema, change: DefinitionChange) {
    const edit = newDefinitionEdit(loaded, loaded.dirs, change)
    if (!edit?.next)
      this.fail('refused', 'It names a definition the site keeps nowhere it can be imported from.')
    return { file: edit.file, next: edit.next }
  }
}

/** Story 684: a new type written into a workspace, as `types new --workspace` answers it. */
function heldNew(
  io: Io,
  workspace: { name: string },
  files: readonly string[],
  config: TypesConfig,
) {
  const [definition, ...views] = files.map((file) => here(inMain(config, file)))
  const created = [definition as string, ...views]
  for (const view of views) io.say(`  created  ${view}`)
  io.say(heldIn(workspace))
  return { created, schema: `in the workspace "${workspace.name}"`, servers: [], hosted: null }
}

/** With --to, the new definition checked on that site before its file is written. */
function toHosted(
  io: Io,
  config: TypesConfig,
  file: string,
  text: string,
  flags: ToFlags,
): Promise<HostedChange | undefined> {
  return HostedChange.prepare(
    io,
    config,
    flags.to ? schemaWritesOf(config, [{ file, next: text }], flags.to) : {},
    flags,
  )
}

/** Applies it here, then on the --to site, taking that site's version when it is later. */
async function applyBoth(
  io: Io,
  config: TypesConfig,
  hosted: HostedChange | undefined,
): Promise<{ schema: string; servers: string[]; hosted: HostedOutcome | null }> {
  const applied = await applySchema(io, config)
  if (!hosted) return { schema: describeSync(applied), servers: applied.servers, hosted: null }
  const { raised, ...there } = await hosted.apply(io, config)
  const again = raised ? await applySchema(io, config) : applied
  return {
    schema: describeSync(again),
    servers: [...new Set([...applied.servers, ...again.servers])],
    hosted: there,
  }
}
