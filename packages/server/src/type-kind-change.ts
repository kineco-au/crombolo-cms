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
  type SchemaProblem,
  settingsLost,
  type TypeKind,
  typeKindOf,
  usesOf,
} from '@crombolo/schema'
import { recordEdit } from './adapters/change-recording.ts'
import { copyDefinitions } from './definition-copy.ts'
import { type MovedFile, moveFiles } from './file-moves.ts'
import { putFiles } from './main-files.ts'
import { filesInTheWay } from './scheduled-in-main.ts'
import { type DefinitionDirs, inCopy, NotTaken } from './synced-save.ts'
import type { FileAnswer, FileRefusal, TypeFilesOptions } from './type-files.ts'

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

const shown = (options: DefinitionDirs, file: string) =>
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
  const text = changeKindText(at.def, at.model, kind, definitionPlaces(at.loaded, dirs))
  const [file, before] = [at.file, readFileSync(at.file, 'utf8')]
  const goes = kind === 'compositions' ? at.template : undefined
  const sharedAt = join(options.componentsDir, 'shared', `${at.type.alias}.tsx`)
  const written: MovedFile[] = []
  const edit = async (copy: DefinitionDirs) => {
    const here = inCopy(dirs, copy, file)
    if (!existsSync(here) || readFileSync(here, 'utf8') !== before)
      throw new NotTaken(refused(409, 'Someone else changed this type just now. Try again.'))
    const template = goes && inCopy(dirs, copy, goes)
    if (!options.inWorkspace)
      await filesInTheWay(options.db, [
        { path: shown(options, file), before, after: text },
        ...(goes && template
          ? [{ path: shown(options, goes), before: readFileSync(template, 'utf8'), after: null }]
          : []),
      ])
    writeFileSync(here, text)
    written.push({ path: here, before, after: text })
    if (template && choice === 'keep') {
      const to = inCopy(dirs, copy, sharedAt)
      if (existsSync(to))
        throw new NotTaken(refused(409, `${shown(options, sharedAt)} is already there.`))
      mkdirSync(dirname(to), { recursive: true })
      written.push(...moveFiles([copy.componentsDir, copy.schemaDir], new Map([[template, to]])))
    } else if (template) {
      written.push({ path: template, before: readFileSync(template, 'utf8'), after: null })
      rmSync(template)
    }
    for (const each of written) each.path = shown(copy, each.path)
  }
  try {
    const applied = options.inWorkspace
      ? await changedInWorkspace(dirs, edit)
      : await options.apply({
          edit,
          async kept(tx) {
            for (const each of written)
              await recordEdit(tx, options.by, each.path, each.before, each.after)
          },
        })
    if (applied.applied) return { ok: true, kind }
    return refused(
      409,
      applied.problems[0]?.message ?? applied.reason ?? 'The site did not take this change.',
    )
  } catch (error) {
    if (error instanceof NotTaken) return error.refusal as FileRefusal
    throw error
  }
}

/** A workspace's own copy changed, where its definitions read no worse after it. */
async function changedInWorkspace(
  dirs: DefinitionDirs,
  edit: (copy: DefinitionDirs) => Promise<void>,
): Promise<{ applied: boolean; reason?: string; problems: SchemaProblem[] }> {
  const copy = copyDefinitions(dirs)
  const problemsIn = () =>
    loadSchemaDirectory(copy.dirs.schemaDir, { componentsDir: copy.dirs.componentsDir }).problems
  try {
    const already = new Set(problemsIn().map((p) => p.message))
    await edit(copy.dirs)
    const problems = problemsIn().filter((p) => !already.has(p.message))
    if (problems.length > 0) return { applied: false, problems }
    await putFiles(dirs, copy.changed())
    return { applied: true, problems: [] }
  } finally {
    copy.close()
  }
}
