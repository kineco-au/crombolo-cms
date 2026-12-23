/**
 * A form's component checked against its form (story 096): each one under
 * `components/forms/` is rendered, as a visitor first sees the form, and refused where
 * it leaves out a required field or a page the form steps through.
 */
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { SchemaForm } from '@crombolo/core'
import {
  type FormLayoutComponent,
  formComponentPlaces,
  formComponentProblems,
  templatesIn,
} from '@crombolo/render'
import { formComponentFiles } from '@crombolo/schema'

/** One problem with a form's component, by file and line. */
export interface FormComponentFinding {
  file: string
  line: number
  code: 'form-component'
  message: string
}

/** The name of the component that draws every form without one of its own. */
export const DEFAULT_FORM_COMPONENT = 'default'

/** The components that draw a form's file: not those that are forms themselves (story 741). */
function oldFormComponents(componentsDir: string): Map<string, string> {
  const defined = formComponentFiles(componentsDir)
  return new Map(
    [...templatesIn(componentsDir, 'form')].filter(([, alias]) => !defined.has(`${alias}.tsx`)),
  )
}

async function loadComponent(path: string): Promise<FormLayoutComponent> {
  // A query keeps a re-check from answering with the module imported before an edit.
  const module = (await import(`${pathToFileURL(path).href}?check=${Date.now()}`)) as {
    default?: unknown
  }
  if (typeof module.default !== 'function') throw new Error('it has no default export to draw with')
  return module.default as FormLayoutComponent
}

const lineOf = (path: string): number => {
  const lines = readFileSync(path, 'utf8').split('\n')
  const at = lines.findIndex((line) => /export\s+default\b/.test(line))
  return at < 0 ? 1 : at + 1
}

/**
 * Every problem of the components under `components/forms/`: one that fails to load or
 * draw, leaves out a required field or a stepped page, or is named for no form. Each
 * form without its own component is checked against `default.tsx`, where there is one.
 */
export async function formComponentFindings(options: {
  componentsDir: string
  siteDir: string
  forms: readonly SchemaForm[]
}): Promise<FormComponentFinding[]> {
  const findings: FormComponentFinding[] = []
  const found = oldFormComponents(options.componentsDir)
  const byAlias = new Map(options.forms.map((form) => [form.alias, form]))
  const loaded = new Map<string, FormLayoutComponent | undefined>()
  const fileOf = (name: string) => join(options.componentsDir, `${found.get(name)}.tsx`)
  const where = (name: string) => relative(options.siteDir, fileOf(name))

  for (const name of found.keys()) {
    if (name !== DEFAULT_FORM_COMPONENT && !byAlias.has(name)) {
      findings.push({
        file: where(name),
        line: 1,
        code: 'form-component',
        message: `There is no form '${name}' for it to draw: a form's component is named for its form's alias.`,
      })
      continue
    }
    try {
      loaded.set(name, await loadComponent(fileOf(name)))
    } catch (error) {
      loaded.set(name, undefined)
      findings.push({
        file: where(name),
        line: 1,
        code: 'form-component',
        message: `It does not load: ${(error as Error).message}`,
      })
    }
  }

  for (const form of options.forms) {
    const name = loaded.has(form.alias) ? form.alias : DEFAULT_FORM_COMPONENT
    const component = loaded.get(name)
    if (!component) continue
    for (const message of formComponentProblems(form, component, { own: name === form.alias }))
      findings.push({
        file: where(name),
        line: lineOf(fileOf(name)),
        code: 'form-component',
        message,
      })
  }
  return findings
}

/**
 * The fields each form's component places, by form alias, for the designer to refuse a
 * required field the component leaves out. A form drawn as `<Form>` draws by itself has
 * no entry: every field is placed.
 */
export async function formComponentPlacements(options: {
  componentsDir: string
  forms: readonly SchemaForm[]
}): Promise<Map<string, readonly string[]>> {
  const placed = new Map<string, readonly string[]>()
  const found = oldFormComponents(options.componentsDir)
  const components = new Map<string, FormLayoutComponent>()
  for (const [name, alias] of found)
    try {
      components.set(name, await loadComponent(join(options.componentsDir, `${alias}.tsx`)))
    } catch {}
  for (const form of options.forms) {
    const component = components.get(form.alias) ?? components.get(DEFAULT_FORM_COMPONENT)
    if (!component) continue
    const fields = formComponentPlaces(form, component)
    if (fields) placed.set(form.alias, fields)
  }
  return placed
}
