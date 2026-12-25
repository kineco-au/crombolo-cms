/**
 * What drew a page, as `content inspect` prints it (story 799). Each part of the report has a
 * flag and the lines it is printed as; a new one is an entry in `PARTS`, with its flag.
 */
import {
  type DeveloperReport,
  type ReportComponent,
  type ReportDrawing,
  type ReportFile,
  type ReportPost,
  type ReportText,
  reportText,
} from '@crombolo/core'

type Printed = (report: DeveloperReport, width: number) => string[]

/** By the flag that asks for it; the first is what is printed when none is asked for. */
export const PARTS = {
  components: (report, width) => componentLines(report.components, width),
  activity: (report, width) => activityLines(report.activity ?? [], width),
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

const sizeOf = (bytes: number) =>
  bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} bytes`

/** What was sent or said, as it was written. */
const said = (value: ReportText | ReportFile): string =>
  oneLine(
    typeof value === 'string'
      ? value
      : value.$ === 'file'
        ? `${value.name} (${sizeOf(value.size)})`
        : value.$ === 'text'
          ? `${value.start}… (${value.length} characters)`
          : reportText(value),
  )

const answered = ({ answer, location, message, errors, status }: ReportPost): string => {
  if (answer === 'accepted')
    return location === undefined ? 'Accepted' : `Accepted, then sent to ${said(location)}`
  const why = [
    ...(message === undefined ? [] : [said(message)]),
    ...errors.map((one) => `${one.field}: ${said(one.message)}`),
  ]
  return `${answer === 'threw' ? 'Threw' : 'Refused'} ${status}${why.length > 0 ? `  ${why.join(', ')}` : ''}`
}

/** What each post did, newest first. */
function activityLines(posts: readonly ReportPost[], width: number): string[] {
  if (posts.length === 0) return ['  No posts yet.']
  return posts.flatMap((post) => {
    const parts: Array<[string, string[]]> = [
      ['Sent', post.sent.map(({ name, values }) => `${name}: ${values.map(said).join(', ')}`)],
      [
        'Not performed',
        post.intercepted.map(({ does, shows, email }) =>
          email
            ? `Email to ${email.to}: ${email.subject}`
            : `${said(does)}${shows === undefined ? '' : `  ${said(shows)}`}`,
        ),
      ],
      [
        'Made',
        post.made.length > 0
          ? [
              `${post.made.length} temporary record${post.made.length === 1 ? '' : 's'}: ${post.made.map(({ kind, name }) => `${kind} ${said(name)}`).join(', ')}`,
            ]
          : [],
      ],
      ['Queued', post.queued.map((name) => `Job ${name}`)],
    ]
    const at = new Date(post.at).toLocaleTimeString('en-GB', { timeStyle: 'medium' })
    return [
      cut(`  ${at}  ${post.name}  ${answered(post)}`, width),
      ...parts.flatMap(([title, lines]) =>
        lines.map((line, index) =>
          cut(`    ${(index === 0 ? title : '').padEnd(13)}  ${line}`, width),
        ),
      ),
    ]
  })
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
