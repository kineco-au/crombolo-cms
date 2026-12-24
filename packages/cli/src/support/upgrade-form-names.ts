/**
 * Story 780: a form with a name Crombolo uses itself is renamed by `crombolo upgrade check --fix`,
 * its old name kept as its `key`, which its entries and the pages that show it are found by.
 */
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { CONVERT_FORMS } from '@crombolo/core'
import { FORMS_DIR, tagOf, withFormKey } from '@crombolo/schema'
import { type CromboloConfig, formsMisnamed } from '@crombolo/server'
import { writeAllOrNone } from './all-or-none.ts'
import { edited, readModule, type SiteModule } from './upgrade-routes/module.ts'
import { SiteCode } from './upgrade-routes/site-code.ts'

/** What is added to a form's name for its new one. */
export const RENAMED_FORM = 'Form'

export interface FormNamesPlan {
  renames: Array<{ form: string; file: string; becomes: string }>
  /** Those `--fix` cannot rename, why, and what to write. */
  left: Array<{ form: string; file: string; reason: string; write: string }>
  /** What someone settles before any is renamed. */
  stops: string[]
  /** The files that import one, rewritten. */
  imports: string[]
  writes: Map<string, string>
}

type InWorkspace = { workspace: string; files: string[] }

export const formNamesStopSays = ({ workspace, files }: InWorkspace): string =>
  `the workspace "${workspace}" changes ${files.join(', ')}, whose name Crombolo uses itself: publish it on the release before, or undo the change`

const nameOf = (file: string) => posix.basename(file, '.tsx')
const lower = (text: string) => text.toLowerCase()

const isWord = (module: SiteModule, n: number, name: string) =>
  module.tokens[n]?.kind === 'word' && module.tokens[n]?.text === name

/** A form's file with what it exports renamed; undefined where the name is used besides. */
function exportedAs(source: string, was: string, name: string): string | undefined {
  const module = readModule(source)
  const at = module?.tokens.filter((_, n) => isWord(module, n, was)) ?? []
  const [only] = at
  return only && at.length === 1 ? edited(source, [{ ...only, text: name }]) : undefined
}

/** A file that takes a form's export by name, taking it by the new one and calling it what it did. */
function takenAs(
  source: string,
  isForm: (specifier: string) => boolean,
  was: string,
  name: string,
): string | undefined {
  const module = readModule(source)
  if (!module) return undefined
  const { tokens, statements } = module
  const edits: Array<{ start: number; end: number; text: string }> = []
  let seen = 0
  for (const { from, to, specifier, bindings } of statements) {
    const says = specifier === undefined ? undefined : tokens[specifier]
    if (!says || !isForm(says.text.slice(1, -1))) continue
    seen++
    if (bindings.some((one) => one.name === '*')) return undefined
    for (let n = from; n < to; n++) {
      if (!isWord(module, n, was) || !/^(?:[{,]|type)$/.test(tokens[n - 1]?.text ?? '')) continue
      const { start, end } = tokens[n] as SiteModule['tokens'][number]
      edits.push({
        start,
        end,
        text: tokens[n + 1]?.text === 'as' ? name : `${name} as ${was}`,
      })
    }
  }
  // One it reaches another way, by `import()` say, names the export where it is not looked for.
  const named = tokens.filter(
    ({ kind, text }) => kind === 'string' && isForm(text.slice(1, -1)),
  ).length
  return seen === named ? edited(source, edits) : undefined
}

/** What renaming them would write, and what it would leave; writes nothing. */
export function planFormNames(
  config: CromboloConfig,
  workspaces: readonly InWorkspace[] = [],
): FormNamesPlan {
  const plan: FormNamesPlan = {
    renames: [],
    left: [],
    stops: workspaces.map(formNamesStopSays),
    imports: [],
    writes: new Map(),
  }
  const found = formsMisnamed(config)
  if (found.length === 0) return plan
  const code = new SiteCode(config)
  const forms = `${code.components}${FORMS_DIR}/`
  const taken = new Set(
    [...code.files].flatMap(([file]) =>
      file.startsWith(forms) && file.endsWith('.tsx') ? [lower(nameOf(file))] : [],
    ),
  )
  const to = new Map<string, string>()
  const now = (target: string) => to.get(target) ?? target
  for (const file of found) {
    const form = nameOf(file)
    const leave = (reason: string, write: string) => plan.left.push({ form, file, reason, write })
    const twin = found.find((one) => one !== file && lower(nameOf(one)) === lower(form))
    if (twin) {
      leave(`${twin} has the same name`, 'one of them under a name of its own')
      continue
    }
    const keyed = withFormKey(code.text(file), form, form)
    if (keyed === undefined) {
      leave(
        'what it says cannot be read',
        `\`key: '${form}'\` in it, then rename its file and what imports it`,
      )
      continue
    }
    const unread = code.users(file).find((user) => !code.module(user.file))
    if (unread) {
      leave(
        `${unread.file} imports it and cannot be read`,
        `\`key: '${form}'\` in it, then rename its file and what imports it`,
      )
      continue
    }
    let name = `${form}${RENAMED_FORM}`
    for (let n = 2; taken.has(lower(name)); n++) name = `${form}${RENAMED_FORM}${n}`
    taken.add(lower(name))
    const becomes = posix.join(posix.dirname(file), `${name}.tsx`)
    to.set(file, becomes)
    plan.renames.push({ form, file, becomes })
    plan.writes.set(becomes, keyed)
  }
  const texts = new Map<string, string>()
  const textOf = (file: string) => texts.get(file) ?? plan.writes.get(now(file)) ?? code.text(file)
  // What each exports follows its file's name, where everything that takes it does so by name.
  for (const [file, becomes] of to) {
    const was = tagOf(nameOf(file))
    const name = tagOf(nameOf(becomes))
    const own = exportedAs(textOf(file), was, name)
    if (own === undefined) continue
    const users = code.users(file).map((user) => ({
      file: user.file,
      text: takenAs(textOf(user.file), (one) => code.resolve(user.file, one) === file, was, name),
    }))
    if (users.some(({ text }) => text === undefined)) continue
    texts.set(file, own)
    for (const user of users) texts.set(user.file, user.text as string)
  }
  for (const [file, becomes] of to) plan.writes.set(becomes, textOf(file))
  for (const file of new Set(
    [...to.keys()].flatMap((form) => code.users(form)).map((u) => u.file),
  )) {
    const at = now(file)
    const text = code.following(file, textOf(file), at, now)
    plan.writes.set(at, text)
    if (at === file) plan.imports.push(file)
  }
  plan.imports.sort()
  return plan
}

/** Writes the plan: every file or none, and nothing where something stops it. */
export function applyFormNames(config: CromboloConfig, plan: FormNamesPlan): boolean {
  if (plan.stops.length > 0 || plan.renames.length === 0) return false
  const old = plan.renames
    .map(({ file }) => file)
    .filter((file) => existsSync(join(config.siteDir, file)))
  writeAllOrNone(config.siteDir, plan.writes, old)
  return true
}

export function formNamesLines(plan: FormNamesPlan, renamed?: boolean): string[] {
  const { renames, left, stops, imports } = plan
  if (renames.length + left.length + stops.length === 0) return []
  const out = [
    renamed || renames.length + left.length === 0
      ? 'A form cannot have a name Crombolo uses itself:'
      : 'A form cannot have a name Crombolo uses itself, and this site will not start until each has another:',
  ]
  for (const { file, becomes } of renames)
    out.push(`  form     ${file}${renamed ? ' renamed' : ''}: ${becomes}, its entries kept`)
  for (const file of imports) out.push(`  imports  ${file}${renamed ? ' rewritten' : ''}`)
  for (const { file, reason, write } of left)
    out.push(`  left     ${file}: ${reason}`, `             write ${write}`)
  for (const stop of stops) out.push(`  stops    ${stop}`)
  if (renamed === undefined && renames.length > 0 && stops.length === 0)
    out.push(`Run \`${CONVERT_FORMS}\` to rename them.`)
  if (renamed === false && stops.length > 0)
    out.push(
      'Nothing was changed, the database included: settle each of these, then run `crombolo upgrade check --fix` again.',
    )
  return out
}

/** The report, as `upgrade check` returns it; null for a site with none. */
export function formNamesReport(plan: FormNamesPlan, renamed = false) {
  const { renames, left, stops, imports } = plan
  if (renames.length + left.length + stops.length === 0) return null
  return {
    renames,
    left,
    stops,
    imports,
    renamed: renamed ? renames.map((one) => one.becomes) : [],
  }
}
