/**
 * A form's component on its Template tab (story 096): read, made from the scaffold and
 * saved as a type's template is (story 501), through the components the request sees, a
 * workspace's own copy included.
 */
import { dirname, join, relative, sep } from 'node:path'
import type { FileSystemPort } from '@crombolo/api-management'
import { allFormFields, type SchemaForm } from '@crombolo/core'
import { templatesIn } from '@crombolo/render'
import { formComponentScaffold, loadSchemaDirectory } from '@crombolo/schema'
import { compileFailure } from './adapters/workspace-file-port.ts'
import type { FileAnswer } from './type-files.ts'

export interface FormComponentFilesOptions {
  schemaDir: string
  componentsDir: string
  components: FileSystemPort
  /** Code, and code not locked: who may change a form's component. */
  may: boolean
  onChange?: (alias: string) => Promise<void>
  by?: string
}

const refused = (status: 400 | 403 | 404 | 409, message: string, line?: number) =>
  ({ ok: false, status, message, ...(line ? { line } : {}) }) as const

/** Where a form's component is: the file of its alias under `forms/`, else where a new one goes. */
function aliasOf(options: FormComponentFilesOptions, form: SchemaForm): string {
  return templatesIn(options.componentsDir, 'form').get(form.alias) ?? `forms/${form.alias}`
}

/** A form's component, the path it is shown by, whether it may be changed, and the form's fields. */
export async function readFormComponent(
  options: FormComponentFilesOptions,
  form: SchemaForm,
): Promise<
  FileAnswer<{
    content: string | null
    path: string
    editable: boolean
    fields: { alias: string; caption: string; type: string }[]
  }>
> {
  const alias = aliasOf(options, form)
  const file = await options.components.read(`/${alias}.tsx`)
  return {
    ok: true,
    content: file?.content ?? null,
    path: `components/${alias}.tsx`,
    editable: options.may,
    fields: allFormFields(form).map((field) => ({
      alias: field.alias,
      caption: field.caption,
      type: field.type,
    })),
  }
}

/** A new component for the form, as `crombolo components new forms/<alias>` writes it. */
export async function newFormComponent(
  options: FormComponentFilesOptions,
  form: SchemaForm,
): Promise<FileAnswer<{ content: string }>> {
  if (!options.may) return refused(403, 'Templates cannot be changed here.')
  const alias = aliasOf(options, form)
  if (await options.components.read(`/${alias}.tsx`))
    return refused(409, 'This form has a template already.')
  const formFile = loadSchemaDirectory(options.schemaDir, {
    componentsDir: options.componentsDir,
  }).files.get(`form:${form.alias}`)
  const from = formFile
    ? relative(dirname(join(options.componentsDir, `${alias}.tsx`)), formFile)
        .split(sep)
        .join('/')
    : undefined
  const content = formComponentScaffold(
    form.alias,
    from && !from.startsWith('.') ? `./${from}` : from,
  )
  const written = await write(options, alias, content)
  return written.ok ? { ok: true, content } : written
}

/** Saves a form's component; one that does not compile is refused with its line. */
export async function saveFormComponent(
  options: FormComponentFilesOptions,
  form: SchemaForm,
  content: unknown,
  check = false,
): Promise<FileAnswer<object>> {
  if (typeof content !== 'string') return refused(400, 'Send the template as text.')
  const failure = compileFailure(content)
  if (failure) return refused(400, failure.message, failure.line)
  if (check) return { ok: true }
  if (!options.may) return refused(403, 'Templates cannot be changed here.')
  return write(options, aliasOf(options, form), content)
}

async function write(
  options: FormComponentFilesOptions,
  alias: string,
  content: string,
): Promise<FileAnswer<object>> {
  const path = `/${alias}.tsx`
  const there = await options.components.read(path)
  let result = there ? await options.components.update(path, content, options.by) : undefined
  if (!result) {
    result = await createWithFolders(options.components, path, content, options.by)
  }
  if (!result.ok) return refused(400, result.detail ?? 'The template could not be written.')
  await options.onChange?.(alias)
  return { ok: true }
}

/** A new file in the components, at a path whose folders are made where there are none. */
export async function createWithFolders(
  components: FileSystemPort,
  path: string,
  content: string,
  by?: string,
) {
  const segments = path.split('/').filter(Boolean)
  const name = segments.pop() as string
  for (let depth = 1; depth <= segments.length; depth++) {
    const folder = `/${segments.slice(0, depth).join('/')}`
    if (await components.entry(folder)) continue
    const parent = depth === 1 ? null : `/${segments.slice(0, depth - 1).join('/')}`
    const made = await components.createFolder(parent, segments[depth - 1] as string)
    if (!made.ok && made.status !== 'AlreadyExists') break
  }
  return components.create(`/${segments.join('/')}`, name, content, by)
}
