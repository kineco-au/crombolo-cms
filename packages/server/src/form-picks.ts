/**
 * The forms a form picker may name (story 749), in Main or as a workspace has them: what the
 * back office lists, and what an alias written for one is stored as. docs/forms.md, "A form an
 * editor picks".
 */
import type { FormTypes, SchemaForm, SiteForm } from '@crombolo/core'
import { type Db, WorkspaceFileRepository } from '@crombolo/data'
import { FORMS_DIR, loadSchemaDirectory, siteFormsIn } from '@crombolo/schema'
import {
  COMPONENTS_PREFIX,
  type DefinitionLayout,
  isDefinitionKey,
  withDefinitionTree,
  withMainOnly,
} from './definition-tree.ts'

export interface FormsToPick {
  /** Those `defineForm` makes. */
  made: readonly SiteForm[]
  /** Those in a form's file. */
  written: readonly SchemaForm[]
}

/** The site's forms as Main's files, or a workspace's copy of them, have them now. */
export async function formsToPick(
  db: Db,
  layout: DefinitionLayout,
  workspace?: { id: number },
  formTypes?: FormTypes,
): Promise<FormsToPick> {
  const read = (
    set: ReturnType<typeof loadSchemaDirectory>['set'],
    componentsDir: string,
  ): FormsToPick => ({
    made: siteFormsIn(componentsDir, set).forms,
    written: set.forms ?? [],
  })
  if (!workspace) {
    const { componentsDir, schemaDir } = layout
    return read(loadSchemaDirectory(schemaDir, { componentsDir, formTypes }).set, componentsDir)
  }
  const isForm = (key: string) =>
    key.startsWith(`${COMPONENTS_PREFIX}${FORMS_DIR}/`) && key.endsWith('.tsx')
  const own = [...(await new WorkspaceFileRepository(db).files(workspace.id))].filter(
    ([key]) => isDefinitionKey(key) || isForm(key),
  )
  return withDefinitionTree(
    withMainOnly(new Map(own), layout.schemaDir, layout.componentsDir),
    layout,
    { formTypes },
    (tree) => read(tree.loaded.set, tree.dirs.componentsDir),
  )
}

/** What a picker stores for a form named by its alias: its key, or its alias where it has none. */
export function pickOf({ made, written }: FormsToPick, named: string): string | undefined {
  const form = [...made, ...written].find(
    ({ alias }) => alias.toLowerCase() === named.trim().toLowerCase(),
  )
  return form && (form.key ?? form.alias)
}

/** A form as the picker lists it, with what it asks. */
export const listedPick = (form: SiteForm, word: (text: string) => string) => ({
  key: form.key ?? form.alias,
  alias: form.alias,
  name: form.name,
  fields: form.fields.map((field) => ({
    alias: field.alias,
    caption: word(field.caption) || field.alias,
    helpText: field.help ? word(field.help) : undefined,
    mandatory: field.mandatory,
    values: field.choices?.map((choice) => word(choice.label)) ?? [],
  })),
})
