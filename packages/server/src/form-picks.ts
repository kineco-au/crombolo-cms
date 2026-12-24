/**
 * The forms a form picker may name (story 749), in Main or as a workspace has them: what the
 * back office lists, and what an alias written for one is stored as. docs/forms.md, "A form an
 * editor picks".
 */
import { formNameTaken, type SiteForm } from '@crombolo/core'
import { type Db, WorkspaceFileRepository } from '@crombolo/data'
import { FORMS_DIR, loadSchemaDirectory, siteFormsIn } from '@crombolo/schema'
import {
  COMPONENTS_PREFIX,
  type DefinitionLayout,
  isDefinitionKey,
  withDefinitionTree,
  withMainOnly,
} from './definition-tree.ts'
import { entryFormKey } from './entry-forms.ts'

/** The site's forms as Main's files, or a workspace's copy of them, have them now. */
export async function formsToPick(
  db: Db,
  layout: DefinitionLayout,
  workspace?: { id: number },
): Promise<readonly SiteForm[]> {
  if (!workspace) {
    const { componentsDir, schemaDir } = layout
    return siteFormsIn(componentsDir, loadSchemaDirectory(schemaDir, { componentsDir }).set).forms
  }
  const isForm = (key: string) =>
    key.startsWith(`${COMPONENTS_PREFIX}${FORMS_DIR}/`) && key.endsWith('.tsx')
  const own = [...(await new WorkspaceFileRepository(db).files(workspace.id))].filter(
    ([key]) => isDefinitionKey(key) || isForm(key),
  )
  return withDefinitionTree(
    withMainOnly(new Map(own), layout.schemaDir, layout.componentsDir),
    layout,
    (tree) => siteFormsIn(tree.dirs.componentsDir, tree.loaded.set).forms,
  )
}

/**
 * What a picker stores for a form named by its alias, or by the alias it had before 0.110.0, which
 * is its key (story 780): its key, or its alias where it has none.
 */
export function pickOf(forms: readonly SiteForm[], named: string): string | undefined {
  const name = named.trim().toLowerCase()
  const form =
    forms.find(({ alias }) => alias.toLowerCase() === name) ??
    (formNameTaken(name) ? forms.find(({ key }) => key?.toLowerCase() === name) : undefined)
  return form && entryFormKey(form)
}

/** A form as the picker lists it, with what it asks. */
export const listedPick = (form: SiteForm, word: (text: string) => string) => ({
  key: entryFormKey(form),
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
