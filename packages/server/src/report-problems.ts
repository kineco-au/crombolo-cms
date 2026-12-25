/**
 * What is wrong with a page's code (story 806), for its developer report: what its render said was
 * missing, and the type errors of the check that runs in development, each by the component it is
 * about. docs/rendering.md, "A page's problems".
 */
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import type {
  DeveloperReport,
  ReportComponent,
  ReportProblem,
  ReportProblems,
} from '@crombolo/common'
import { ContentTypeRepository, type Db, LanguageRepository } from '@crombolo/data'
import { notChecked, type TypeChecks, type TypeFindings, type TypeProblem } from './live-reload.ts'

/** Where a site's files are, by which an error's file is matched to a component's. */
export interface SiteFolders {
  siteDir: string
  componentsDir: string
}

const always = (findings: TypeFindings): TypeChecks => ({
  latest: () => findings,
  settled: async () => findings,
})

export const TYPES_OFF = always({ ...notChecked('this site is not in development'), state: 'off' })
export const TYPES_OF_A_WORKSPACE = always(notChecked('this workspace changed the code'))

const everyComponent = (components: readonly ReportComponent[]): ReportComponent[] =>
  components.flatMap((one) => [one, ...everyComponent(one.children)])

const transpiler = new Bun.Transpiler({ loader: 'tsx' })

/** The components' files one of them imports; none for a file that does not parse. */
function importsOf(file: string): string[] {
  try {
    return transpiler.scanImports(readFileSync(file, 'utf8')).flatMap(({ path }) => {
      if (!path.startsWith('.')) return []
      const at = join(dirname(file), path)
      const found = [
        at,
        ...['.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts'].map((end) => `${at}${end}`),
      ].find((one) => /\.[jt]sx?$/.test(one) && existsSync(one))
      return found ? [found] : []
    })
  } catch {
    return []
  }
}

/** Each file the page used, by its path on disk, with the drawing nearest to it: its own, or what imports it. */
function filesUsed(components: readonly ReportComponent[], componentsDir: string) {
  const used = new Map<string, number>()
  for (const { file, drawings } of everyComponent(components)) {
    const [first] = drawings
    if (!file || !first) continue
    const at = resolve(componentsDir, ...file.split('/').slice(1))
    if (!used.has(at)) used.set(at, first.id)
  }
  // A map gives what is added to it while it is read, so this goes outwards from the components.
  for (const [file, by] of used)
    for (const target of importsOf(file)) if (!used.has(target)) used.set(target, by)
  return used
}

/** The type errors in the files the page used. */
export function typeProblems(
  errors: readonly TypeProblem[],
  components: readonly ReportComponent[],
  { siteDir, componentsDir }: SiteFolders,
): ReportProblem[] {
  if (errors.length === 0) return []
  const used = filesUsed(components, componentsDir)
  return errors.flatMap(({ file, line, message }) => {
    const at = resolve(siteDir, file)
    const by = used.get(at)
    if (by === undefined) return []
    const shown = `${basename(componentsDir)}/${relative(componentsDir, at).split(sep).join('/')}`
    return [{ kind: 'type' as const, file: shown, line, message, by }]
  })
}

/** A block, or the page, whose type has no component. */
function missingComponents(
  components: readonly ReportComponent[],
  page: { type: string; typeName?: string } | undefined,
): ReportProblem[] {
  return [
    ...(page ? [{ kind: 'missing' as const, of: 'page' as const, ...page, by: null }] : []),
    ...everyComponent(components).flatMap(({ missing, drawings: [first] }) =>
      missing && first
        ? [
            {
              kind: 'missing' as const,
              of: 'block' as const,
              type: first.of?.type ?? null,
              ...(first.of?.typeName ? { typeName: first.of.typeName } : {}),
              by: first.id,
            },
          ]
        : [],
    ),
  ]
}

/** Each once for a component, however many times it drew. */
function once(missed: readonly ReportProblem[], components: readonly ReportComponent[]) {
  const whose = new Map(
    everyComponent(components).flatMap(({ drawings }, index) =>
      drawings.map(({ id }) => [id, index] as const),
    ),
  )
  const said = new Set<string>()
  return missed.filter((one) => {
    const what =
      one.kind === 'gap'
        ? [one.reason, one.was]
        : one.kind === 'dictionary'
          ? [one.key.toLowerCase()]
          : [one]
    const key = JSON.stringify([one.kind, one.by === null ? null : whose.get(one.by), ...what])
    return !said.has(key) && said.add(key)
  })
}

/** The findings of the type check, as this page's report has them. */
export function withTypes(
  problems: ReportProblems,
  findings: TypeFindings,
  components: readonly ReportComponent[],
  folders: SiteFolders,
): ReportProblems {
  const { state, note } = findings
  return {
    types: { state, ...(note ? { note } : {}) },
    list: [
      ...typeProblems(findings.problems, components, folders),
      ...problems.list.filter(({ kind }) => kind !== 'type'),
    ],
  }
}

/** What a page's render said was missing, in the site's own words, with no type checked yet. */
export async function reportProblems(
  db: Db,
  report: Pick<DeveloperReport, 'components' | 'page' | 'status'>,
  missed: readonly ReportProblem[],
  workspace: { id: number; key: string } | undefined,
): Promise<ReportProblems> {
  const { components, page, status } = report
  const names =
    missed.some(({ kind }) => kind === 'dictionary') &&
    new Map(
      (await new LanguageRepository(db).all()).map((one) => [
        one.isoCode.toLowerCase(),
        one.cultureName,
      ]),
    )
  const typeName =
    status === 'noTemplate'
      ? (
          await new ContentTypeRepository(db, workspace ? { workspace } : {}).namesByAlias([
            page.type,
          ])
        ).get(page.type)
      : undefined
  return {
    types: { state: 'checking' },
    list: [
      ...missingComponents(
        components,
        status === 'noTemplate'
          ? { type: page.type, ...(typeName ? { typeName } : {}) }
          : undefined,
      ),
      ...once(missed, components).map((one) => {
        const name =
          one.kind === 'dictionary' && one.culture && names
            ? names.get(one.culture.toLowerCase())
            : undefined
        return name ? { ...one, name } : one
      }),
    ],
  }
}
