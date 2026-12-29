/**
 * Story 510: a page type, block type or composition made another kind. What uses it as
 * what it is refuses the change, named; what it would lose is said before. Changed, its
 * file is rewritten in place and applied as a Source save is, and a template becoming a
 * composition's is kept as shared code or deleted. In a workspace it is its own copy that changes
 * (story 906), built once it is written.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import {
  CHANGEABLE_KINDS,
  changeKindText,
  definitionPlaces,
  isDefinitionFile,
  loadSchemaDirectory,
  settingsLost,
  type TypeKind,
  typeKindOf,
  usesOf,
} from '@crombolo/schema'
import { recordEdit } from './adapters/change-recording.ts'
import { type MovedFile, moveFiles } from './file-moves.ts'
import { filesInTheWay } from './scheduled-in-main.ts'
import type { FileAnswer, TypeFilesOptions } from './type-files.ts'

/** What a type may become: for each other kind, what stops it and what it would lose. */
export interface KindChoices {
  kind: TypeKind
  choices: Array<{ kind: TypeKind; usedBy: string[]; loses: string[] }>
  /** Whether it has a template, which a composition does not keep. */
  template: boolean
}

/** On becoming a composition: the template kept under `components/shared/`, or deleted. */
export type TemplateChoice = 'keep' | 'delete'

const refused = (status: 400 | 403 | 404 | 409, message: string) =>
  ({ ok: false, status, message }) as const

const posix = (path: string) => path.split(sep).join('/')

/** The type, its file and definition, its kind, and its template on disk. */
async function found(options: TypeFilesOptions, key: string) {
  const type = await new ContentTypeRepository(options.db, { workspace: options.workspace }).byKey(
    key,
  )
  if (!type) return undefined
  const loaded = loadSchemaDirectory(options.schemaDir, { componentsDir: options.componentsDir })
  const file = loaded.files.get(type.alias)
  const def = file && isDefinitionFile(file) ? loaded.definitions.get(file) : undefined
  const kind = def ? typeKindOf(def.kind) : undefined
  const model = loaded.set.contentTypes.find((t) => t.alias === type.alias)
  if (!file || !def || !kind || !model) return { type, loaded }
  const template = join(options.componentsDir, options.templates.pathOf(type))
  return {
    type,
    loaded,
    file,
    def,
    kind,
    model,
    template: kind !== 'compositions' && existsSync(template) ? template : undefined,
  }
}

/** What uses a type as what it is, in words: content made of it, and definitions naming it. */
async function usedBy(
  options: TypeFilesOptions,
  key: string,
  alias: string,
  kind: TypeKind,
  loaded: ReturnType<typeof loadSchemaDirectory>,
): Promise<string[]> {
  const name = (of: string) =>
    loaded.set.contentTypes.find((t) => t.alias === of)?.name ??
    loaded.set.dataTypes.find((d) => d.alias === of)?.name ??
    of
  const out: string[] = []
  const types = new ContentTypeRepository(options.db, { workspace: options.workspace })
  // Those in the recycle bin too: they would come out as another kind (story 1026).
  const made = (await types.itemsStaying(key)).length + (await types.itemsWaiting(key)).length
  if (made > 0 && kind !== 'compositions')
    out.push(
      kind === 'pages'
        ? `${made} ${made === 1 ? 'page is' : 'pages are'} made of it`
        : `${made} Library ${made === 1 ? 'item is' : 'items are'} made of it`,
    )
  const how =
    kind === 'pages'
      ? { 'allowed child': 'allows it as a child' }
      : kind === 'blocks'
        ? { block: 'has it as a block', 'block settings': 'has it as a block’s settings' }
        : { composition: 'is composed of it' }
  const words = how as Record<string, string | undefined>
  for (const use of usesOf(loaded.set, alias)) {
    const said = words[use.how]
    if (said) out.push(`${name(use.by)} ${said}`)
  }
  return [...new Set(out)]
}

const shown = (options: TypeFilesOptions, file: string) =>
  file.startsWith(options.componentsDir)
    ? `components/${posix(relative(options.componentsDir, file))}`
    : `schema/${posix(relative(options.schemaDir, file))}`

function mayChange(options: TypeFilesOptions) {
  if (!options.may.source) return refused(403, 'This type cannot be changed here.')
  return undefined
}

/** What the type may become, and what each would take. */
export async function kindChoices(
  options: TypeFilesOptions,
  key: string,
): Promise<FileAnswer<KindChoices>> {
  const stop = mayChange(options)
  if (stop) return stop
  const at = await found(options, key)
  if (!at) return refused(404, 'There is no such type.')
  if (!at.kind || !at.model) return refused(409, 'This type is not kept in a file.')
  const uses = await usedBy(options, key, at.type.alias, at.kind, at.loaded)
  return {
    ok: true,
    kind: at.kind,
    template: at.template !== undefined,
    choices: (at.kind === 'formTypes' ? [] : CHANGEABLE_KINDS)
      .filter((kind) => kind !== at.kind)
      .map((kind) => ({
        kind,
        usedBy: uses,
        loses: settingsLost(at.model, kind),
      })),
  }
}

/** The type made `to`: refused, naming its uses, while anything uses it as what it is. */
export async function changeKind(
  options: TypeFilesOptions,
  key: string,
  to: unknown,
  template: unknown,
): Promise<FileAnswer<{ kind: TypeKind }>> {
  const stop = mayChange(options)
  if (stop) return stop
  if (!(CHANGEABLE_KINDS as readonly unknown[]).includes(to))
    return refused(400, 'That is not a kind of type.')
  const kind = to as TypeKind
  const at = await found(options, key)
  if (!at) return refused(404, 'There is no such type.')
  if (!at.kind || !at.model || !at.def || !at.file)
    return refused(409, 'This type is not kept in a file.')
  if (at.kind === 'formTypes') return refused(409, "A form's type can't be another kind of type.")
  if (at.kind === kind) return { ok: true, kind }
  const uses = await usedBy(options, key, at.type.alias, at.kind, at.loaded)
  if (uses.length > 0) return refused(409, `It is still used as it is: ${uses.join('; ')}.`)
  const choice = template === 'delete' ? 'delete' : template === 'keep' ? 'keep' : undefined
  if (kind === 'compositions' && at.template && !choice)
    return refused(400, 'Say whether its template is kept as shared code or deleted.')

  const dirs = { schemaDir: options.schemaDir, componentsDir: options.componentsDir }
  const before = readFileSync(at.file, 'utf8')
  const text = changeKindText(at.def, at.model, kind, definitionPlaces(at.loaded, dirs))
  const moved: MovedFile[] = []
  let removed: { file: string; text: string } | undefined
  const sharedAt = join(options.componentsDir, 'shared', `${at.type.alias}.tsx`)
  const goes = kind === 'compositions' ? at.template : undefined
  if (!options.inWorkspace)
    await filesInTheWay(options.db, [
      { path: shown(options, at.file), before, after: text },
      ...(goes
        ? [{ path: shown(options, goes), before: readFileSync(goes, 'utf8'), after: null }]
        : []),
    ])
  writeFileSync(at.file, text)
  if (kind === 'compositions' && at.template) {
    if (choice === 'keep') {
      if (existsSync(sharedAt)) {
        writeFileSync(at.file, before)
        return refused(409, `${shown(options, sharedAt)} is already there.`)
      }
      mkdirSync(dirname(sharedAt), { recursive: true })
      moved.push(
        ...moveFiles(
          [options.componentsDir, options.schemaDir],
          new Map([[at.template, sharedAt]]),
        ),
      )
    } else {
      removed = { file: at.template, text: readFileSync(at.template, 'utf8') }
      rmSync(at.template)
    }
  }
  const putBack = () => {
    writeFileSync(at.file as string, before)
    for (const file of [...moved].reverse()) {
      if (file.before === null) rmSync(file.path, { force: true })
      else {
        mkdirSync(dirname(file.path), { recursive: true })
        writeFileSync(file.path, file.before)
      }
    }
    if (removed) writeFileSync(removed.file, removed.text)
  }
  const already = new Set(at.loaded.problems.map((p) => p.message))
  const applied = options.inWorkspace
    ? {
        problems: loadSchemaDirectory(options.schemaDir, {
          componentsDir: options.componentsDir,
        }).problems.filter((p) => !already.has(p.message)),
        reason: undefined,
        get applied() {
          return this.problems.length === 0
        },
      }
    : await options.apply()
  if (!applied.applied) {
    putBack()
    return refused(
      409,
      applied.problems[0]?.message ?? applied.reason ?? 'The site did not take this change.',
    )
  }
  if (options.inWorkspace) return { ok: true, kind }
  await recordEdit(options.db, options.by, shown(options, at.file), before, text)
  for (const file of moved)
    await recordEdit(options.db, options.by, shown(options, file.path), file.before, file.after)
  if (removed)
    await recordEdit(options.db, options.by, shown(options, removed.file), removed.text, null)
  return { ok: true, kind }
}
