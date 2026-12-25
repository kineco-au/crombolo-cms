/**
 * What drew a page, as `content inspect` prints it (story 799). Each part of the report has a
 * flag and the lines it is printed as; a new one is an entry in `PARTS`, with its flag.
 */
import {
  type DeveloperReport,
  type ReportComponent,
  type ReportDrawing,
  reportText,
} from '@crombolo/core'

type Printed = (report: DeveloperReport, width: number) => string[]

/** By the flag that asks for it; the first is what is printed when none is asked for. */
export const PARTS = {
  components: (report, width) => componentLines(report.components, width),
  route: (report) => routeLines(report),
} as const satisfies Record<string, Printed>

export type InspectPart = keyof typeof PARTS

export const partsAsked = (flags: Partial<Record<InspectPart, boolean>>): InspectPart[] => {
  const asked = (Object.keys(PARTS) as InspectPart[]).filter((part) => flags[part])
  return asked.length > 0 ? asked : ['components']
}

const took = (ms: number) => `${ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms)} ms`

const cut = (line: string, width: number) =>
  line.length > width ? `${line.slice(0, Math.max(1, width - 1))}…` : line

/** Its props on one line; what it holds as children is beneath it. */
const given = (drawing: ReportDrawing): string =>
  Object.entries(drawing.props)
    .filter(([name]) => name !== 'children')
    .map(([name, value]) => `${name}: ${reportText(value)}`)
    .join(', ')

const oneLine = (text: string) => text.replace(/\s+/g, ' ')

/** A component, its props beneath it, and then what it holds. */
function componentLines(
  components: readonly ReportComponent[],
  width: number,
  depth = 1,
): string[] {
  const at = '  '.repeat(depth)
  return components.flatMap((one) => {
    const { drawings } = one
    const times = drawings.flatMap(({ ms }) => (ms === null ? [] : [ms]))
    const total = times.reduce((sum, ms) => sum + ms, 0)
    const first = drawings[0] as ReportDrawing
    const threw = drawings.find((drawing) => drawing.threw !== undefined)?.threw
    const props = given(first)
    const head = [
      `${one.name}${one.kind === 'component' ? '' : ` (${one.kind})`}${drawings.length > 1 ? ` × ${drawings.length}` : ''}`,
      one.file ?? (one.extension ? `the extension ${one.extension}` : undefined),
      times.length > 0 ? took(total) : undefined,
      one.missing ? 'no component' : undefined,
      !threw && !one.missing && drawings.every((drawing) => drawing.empty)
        ? 'drew nothing'
        : undefined,
      one.changed ? 'changed in this workspace' : undefined,
    ]
    return [
      `${at}${head.filter(Boolean).join('  ')}`,
      ...(props ? [cut(`${at}  ${oneLine(props)}`, width)] : []),
      ...(threw === undefined ? [] : [cut(`${at}  Threw: ${oneLine(threw)}`, width)]),
      ...componentLines(one.children, width, depth + 1),
    ]
  })
}

/** Seconds as a person says them: "5 minutes". */
export function lasting(seconds: number): string {
  const units: Array<[number, string]> = [
    [86_400, 'day'],
    [3_600, 'hour'],
    [60, 'minute'],
    [1, 'second'],
  ]
  const [size, name] = units.find(([size]) => seconds % size === 0) as [number, string]
  const count = seconds / size
  return `${count} ${name}${count === 1 ? '' : 's'}`
}

const componentOf = (
  components: readonly ReportComponent[],
  id: number | undefined,
): ReportComponent | undefined => {
  for (const one of components) {
    const found = one.drawings.some((drawing) => drawing.id === id)
      ? one
      : componentOf(one.children, id)
    if (found) return found
  }
  return undefined
}

function sharedWords(
  { status, keptFor, memberFiles }: NonNullable<DeveloperReport['route']>['visitor'],
  ran: boolean,
) {
  if (status !== 'shared' || keptFor === 0) return 'No'
  return [
    'Yes',
    keptFor === null ? undefined : `for ${lasting(keptFor)}`,
    memberFiles.length > 0 ? 'for signed-out visitors' : undefined,
    ran ? undefined : 'before middleware',
  ]
    .filter(Boolean)
    .join(', ')
}

/** How the address was answered, and what a visitor there is sent (story 805). */
function routeLines({ route, page, outcome, components }: DeveloperReport): string[] {
  if (!route) return ['  This site needs a newer crombolo to say how an address was answered.']
  const { address, domain, language, typeName, template, middleware, visitor } = route
  const by = componentOf(components, outcome?.by)
  const rows = (heading: string, all: Array<[string, string] | undefined>) => {
    const said = all.filter((row) => row !== undefined)
    const wide = Math.max(...said.map(([label]) => label.length))
    return [`  ${heading}`, ...said.map(([label, value]) => `    ${label.padEnd(wide)}  ${value}`)]
  }
  const listed = middleware.map(
    ({ name, ran }, n) => `${n + 1}. ${name}${ran ? '' : '  (not run here)'}`,
  )
  const answered = rows('How it was answered', [
    ['Address', address ?? 'None'],
    address === null ? undefined : ['Domain', domain ?? 'None'],
    language ? ['Language', `${language.name} (${language.code})`] : undefined,
    ['Page', page.name],
    ['Type', typeName ?? page.type],
    ['Template', template ? (template.file ?? `the extension ${template.extension}`) : 'None'],
    ...(route.middlewareError
      ? [['Middleware', oneLine(route.middlewareError)] as [string, string]]
      : listed.length === 0
        ? [['Middleware', 'None'] as [string, string]]
        : listed.map((one, n): [string, string] => [n === 0 ? 'Middleware' : '', one])),
    [
      'Redirect',
      outcome?.location
        ? `To ${outcome.location}${by ? ` by ${by.name}${by.file ? `  ${by.file}` : ''}` : ''}`
        : 'None',
    ],
  ])
  const sent = {
    unpublished: () => [
      '  What a visitor is sent',
      '    Not published, so there is nothing to share yet.',
    ],
    notRendered: () => [
      '  What a visitor is sent',
      `    It could not be shown to check${visitor.message ? `: ${oneLine(visitor.message)}` : '.'}`,
    ],
    redirected: () =>
      rows('What a visitor is sent', [['Redirect', `To ${visitor.location ?? ''}`]]),
    drawn: () =>
      rows('What a visitor is sent', [
        [
          'Shared copy',
          sharedWords(
            visitor,
            middleware.every(({ ran }) => ran),
          ),
        ],
        [
          'Own for each member',
          visitor.memberFiles.length > 0
            ? `Yes: ${visitor.memberFiles.join(', ')}`
            : visitor.status === 'membersOnly'
              ? 'Yes'
              : 'No',
        ],
      ]),
  }
  const { status } = visitor
  const which =
    status === 'unpublished' || status === 'notRendered' || status === 'redirected'
      ? status
      : 'drawn'
  return [...answered, '', ...sent[which]()]
}

/** The page, and how its render ended. */
export function pageLine(report: DeveloperReport): string {
  const { page, status, outcome, error } = report
  const ended =
    status === 'drawn'
      ? `drawn in ${took(report.ms)}`
      : status === 'outcome'
        ? `answered ${outcome?.status}${outcome?.location ? `, to ${outcome.location}` : ''}`
        : status === 'noTemplate'
          ? 'its type has no template'
          : `failed${error?.location ? ` at ${error.location}` : ''}: ${oneLine(error?.message ?? '')}`
  return `${page.name}  (${page.type}${page.culture ? `, ${page.culture}` : ''})  ${ended}`
}
