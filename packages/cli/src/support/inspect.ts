/**
 * What drew a page, as `content inspect` prints it (story 799). Each part of the report has a
 * flag and the lines it is printed as; a new one is an entry in `PARTS`, with its flag.
 */
import {
  type DeveloperReport,
  isInformation,
  LINES_KEPT,
  type ReportComponent,
  type ReportDrawing,
  type ReportFile,
  type ReportHeadEntry,
  type ReportHeadMissing,
  type ReportLine,
  type ReportLogs,
  type ReportLookup,
  type ReportLookups,
  type ReportPost,
  type ReportProblem,
  type ReportProperty,
  type ReportText,
  reportText,
} from '@crombolo/core'

type Printed = (report: DeveloperReport, width: number) => string[]

/** By the flag that asks for it; the first is what is printed when none is asked for. */
export const PARTS = {
  components: (report, width) => componentLines(report.components, width),
  data: (report, width) => dataLines(report, width),
  activity: (report, width) => activityLines(report.activity ?? [], width),
  logs: (report, width) => logLines(report, width),
  timing: (report, width) => timingLines(report, width),
  route: (report) => routeLines(report),
  problems: (report) => problemLines(report),
  head: (report) => headLines(report),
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

/** Names, then a value, then a word on it, the names in a column. */
function columns(rows: ReadonlyArray<readonly [string, string, string]>, width: number): string[] {
  const names = Math.max(0, ...rows.map(([name]) => name.length))
  return rows.map(([name, value, note]) => {
    const end = note ? `  ${note}` : ''
    return `    ${name.padEnd(names)}  ${cut(oneLine(value), Math.max(20, width - names - end.length - 6))}${end}`
  })
}

const cameFrom = ({ from, culture, page }: ReportProperty): string => {
  const language = culture ?? 'all languages'
  if (from === 'nothing') return ''
  if (from === 'default') return '(default)'
  if (from === 'ancestor') return `(fallback from ${page})`
  return `(${from === 'language' ? 'fallback from ' : ''}${language})`
}

const propertyLines = (properties: readonly ReportProperty[], width: number) =>
  columns(
    properties.map((one) => [
      one.alias,
      one.value === null ? 'nothing' : reportText(one.value),
      cameFrom(one),
    ]),
    width,
  )

/** What each component drew a block for, by the block's key. */
const blockNames = (components: readonly ReportComponent[]): Array<[string, string]> =>
  components.flatMap((one) => [
    ...one.drawings.flatMap(
      ({ of }): Array<[string, string]> => (of?.kind === 'block' ? [[of.key, one.name]] : []),
    ),
    ...blockNames(one.children),
  ])

/** The page's values, each block's, and what else was read. */
function dataLines({ data, page, components }: DeveloperReport, width: number): string[] {
  if (!data) return []
  const names = new Map(blockNames(components))
  const { language, visitor, settings, dictionary } = data
  const groups = visitor?.groups.join(', ')
  return [
    `  ${page.name}  (${page.type})`,
    ...propertyLines(data.properties, width),
    ...Object.entries(data.blocks).flatMap(([key, block]) => [
      `  ${names.get(key) ?? 'Block'}  (${block.type ?? 'block'})`,
      ...propertyLines(block.properties, width),
      ...(block.settings?.properties.length
        ? ['    settings', ...propertyLines(block.settings.properties, width)]
        : []),
    ]),
    '  This render',
    ...columns(
      [
        ...(language ? [['Language', language, ''] as const] : []),
        ['Visitor', visitor ? `member${groups ? ` of ${groups}` : ''}` : 'signed out', ''],
        ...(settings.length > 0 ? [['Settings read', settings.join(', '), ''] as const] : []),
      ],
      Number.POSITIVE_INFINITY,
    ),
    ...(dictionary.length > 0
      ? [
          '  Dictionary',
          ...columns(
            dictionary.map(({ key, value, wanted, culture }) => [
              key,
              value === null ? 'nothing' : reportText(value),
              wanted && culture?.toLowerCase() !== wanted.toLowerCase()
                ? `(no words in ${wanted}${culture ? `, from ${culture}` : ''})`
                : '',
            ]),
            width,
          ),
        ]
      : []),
  ]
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

const clock = (at: string) => new Date(at).toLocaleTimeString('en-GB', { timeStyle: 'medium' })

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
    const at = clock(post.at)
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

/** The report with Crombolo's information lines left out of every part, but not of the counts. */
export function withoutInformation(report: DeveloperReport): DeveloperReport {
  const less = (logs: ReportLogs): ReportLogs => ({
    ...logs,
    lines: logs.lines.filter((line) => !isInformation(line)),
  })
  return {
    ...report,
    ...(report.logs ? { logs: less(report.logs) } : {}),
    ...(report.activity
      ? {
          activity: report.activity.map((post) =>
            post.logs ? { ...post, logs: less(post.logs) } : post,
          ),
        }
      : {}),
  }
}

const LEVEL_WORDS = { info: 'Info', warning: 'Warning', error: 'Error' } as const

/** What the page and its posts logged, newest first, each with what wrote it. */
function logLines({ logs, activity = [], components }: DeveloperReport, width: number): string[] {
  if (!logs) return ['  This site needs a newer crombolo to say what a page logged.']
  const all: Array<{ line: ReportLine; post?: ReportPost }> = [
    ...logs.lines.map((line) => ({ line })),
    ...activity.flatMap((post) => (post.logs?.lines ?? []).map((line) => ({ line, post }))),
  ].sort((a, b) => Date.parse(b.line.at) - Date.parse(a.line.at) || b.line.n - a.line.n)
  const newest = (information: boolean) =>
    all.filter(({ line }) => isInformation(line) === information).slice(0, LINES_KEPT)
  const [site, information] = [newest(false), newest(true)]
  const kept = new Set([...site, ...information])
  const sources = [logs, ...activity.flatMap((post) => (post.logs ? [post.logs] : []))]
  const of = sources.reduce(
    (sum, one) => sum + one.site + (information.length > 0 ? one.information : 0),
    0,
  )
  if (kept.size === 0) return ['  Nothing logged.']
  const by = ({ from, drawing, middleware }: ReportLine, post: ReportPost | undefined) => {
    const wrote = post
      ? `${post.name}, posted ${clock(post.at)}`
      : from === 'crombolo'
        ? undefined
        : (componentOf(components, drawing)?.name ?? middleware)
    return [from === 'crombolo' ? 'Crombolo' : undefined, wrote].filter(Boolean).join(', ')
  }
  return [
    ...(of > kept.size ? [`  The newest ${kept.size} of ${of}`] : []),
    ...all
      .filter((one) => kept.has(one))
      .map(({ line, post }) => {
        const at = `${clock(line.at)}.${line.at.slice(20, 23)}`
        const wrote = by(line, post)
        const start = `  ${at}  ${LEVEL_WORDS[line.level].padEnd(7)}  `
        const end = wrote ? `  ${wrote}` : ''
        return `${start}${cut(said(line.text), Math.max(20, width - start.length - end.length))}${end}`
      }),
  ]
}

const inQuotes = (text: string) =>
  `'${JSON.stringify(text).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`

/** A lookup as it is written in code. */
function lookupText({ kind, name, args }: ReportLookup): string {
  if (kind === 'search') return `search ${args.map(reportText).join(', ')}`
  const given = args.map((arg) => (typeof arg === 'string' ? inQuotes(arg) : reportText(arg)))
  if (kind === 'site') return `site().${name}(${given.join(', ')})`
  return `query ${name}${given.length > 0 ? `(${given.join(', ')})` : ''}`
}

/** What never answered took longest. */
const slowestFirst = (a: { ms: number | null }, b: { ms: number | null }) => {
  if (a.ms === b.ms) return 0
  if (a.ms === null) return -1
  return b.ms === null ? 1 : b.ms - a.ms
}

/** Each component over every place it was drawn, slowest first, with the lookups it made (story 804). */
function timingLines({ timing, components, ms: total, page }: DeveloperReport, width: number) {
  if (!timing) return ['  This site needs a newer crombolo to say what a page cost to draw.']
  const rows = new Map<string, { name: string; times: Array<number | null>; ids: number[] }>()
  const add = (all: readonly ReportComponent[]) => {
    for (const { name, file, extension, drawings, children } of all) {
      const key = `${name}@${file ?? extension ?? ''}`
      const row = rows.get(key) ?? { name, times: [], ids: [] }
      rows.set(key, row)
      row.times.push(...drawings.map(({ ms }) => ms))
      row.ids.push(...drawings.map(({ id }) => id))
      add(children)
    }
  }
  add(components)
  const madeBy = (is: (one: ReportLookups) => boolean) => timing.lookups.filter(is)
  const all = [...rows.values()].map(({ name, times, ids }) => {
    const own = new Set<number | null>(ids)
    return {
      name: times.length > 1 ? `${name} × ${times.length}` : name,
      ms: times.reduce((sum, ms) => (sum === null || ms === null ? null : sum + ms), 0),
      made: madeBy(({ by }) => own.has(by)),
    }
  })
  if (timing.metadata)
    all.push({
      name: 'generateMetadata',
      ms: timing.metadata.ms,
      made: madeBy(({ by }) => by === null),
    })
  all.sort(slowestFirst)
  const wide = Math.max(0, ...all.map(({ name }) => name.length))
  const time = (ms: number | null) => (ms === null ? '' : took(ms)).padStart(8)
  return [
    `  ${took(total)} to draw ${page.name}`,
    ...all.flatMap(({ name, ms, made }) => {
      const count = made.reduce((sum, one) => sum + one.count, 0)
      const waited = made.reduce((sum, one) => sum + one.ms, 0)
      const lookups = made.flatMap((one) => one.lookups).sort(slowestFirst)
      const said =
        count === 0 ? '' : `  ${count} ${count === 1 ? 'lookup' : 'lookups'}, ${took(waited)}`
      return [
        `    ${name.padEnd(wide)}  ${time(ms)}${said}`,
        ...lookups.map((one) => cut(`      ${time(one.ms)}  ${oneLine(lookupText(one))}`, width)),
        ...(count > lookups.length ? [`                …${count - lookups.length} more`] : []),
      ]
    }),
    ...(all.reduce((sum, { ms }) => sum + (ms ?? 0), 0) > total
      ? ['  Parts drawn at the same time overlap, so these add up to more than the total.']
      : []),
  ]
}

const HEAD_WORDS = {
  title: 'Title',
  description: 'Description',
  canonical: 'Canonical',
  language: 'Languages',
  sharing: 'Sharing',
  structuredData: 'Structured data',
} as const satisfies Record<ReportHeadEntry['kind'], string>

/** What the head does not say, and then what it does, each with the component that wrote it. */
function headLines({ head, components }: DeveloperReport): string[] {
  if (!head) return []
  const line = (label: string, said: string, by: number | null) =>
    `    ${[label.padEnd(16), oneLine(said), componentOf(components, by)?.name].filter(Boolean).join('  ')}`
  const missing = (one: ReportHeadMissing): string =>
    one.kind === 'language'
      ? `    Link to ${one.name ?? one.culture}`
      : one.kind === 'structuredData'
        ? line(
            HEAD_WORDS[one.kind],
            `Doesn’t parse: stops at line ${one.line}, column ${one.column}`,
            one.by,
          )
        : `    ${HEAD_WORDS[one.kind]}`
  const kinds = Object.keys(HEAD_WORDS) as Array<ReportHeadEntry['kind']>
  const entries = kinds.flatMap((kind) => head.entries.filter((one) => one.kind === kind))
  return [
    ...(head.missing.length > 0 ? ['  Missing', ...head.missing.map(missing)] : []),
    ...(entries.length > 0 ? ['  In the head'] : []),
    ...entries.map(({ kind, name, value, by }) => {
      const said = typeof value === 'string' ? value : reportText(value)
      return line(HEAD_WORDS[kind], name ? `${name}  ${said}` : said, by)
    }),
  ]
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
  id: number | null | undefined,
): ReportComponent | undefined => {
  for (const one of components) {
    const found = one.drawings.some((drawing) => drawing.id === id)
      ? one
      : componentOf(one.children, id)
    if (found) return found
  }
  return undefined
}

/** Each component that threw, with what it threw. */
const threw = (components: readonly ReportComponent[]): string[] =>
  components.flatMap((one) => [
    ...one.drawings.flatMap((drawing) =>
      drawing.threw === undefined ? [] : [`${one.name} threw: ${oneLine(drawing.threw)}`],
    ),
    ...threw(one.children),
  ])

const drawingOf = (
  components: readonly ReportComponent[],
  id: number | null,
): ReportDrawing | undefined => {
  for (const one of components) {
    const found = one.drawings.find((drawing) => drawing.id === id) ?? drawingOf(one.children, id)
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

/** Whether anything is wrong with the page's code, which `--problems` fails for. */
export const hasProblems = ({ problems, status, components }: DeveloperReport): boolean =>
  status === 'failed' || threw(components).length > 0 || (problems?.list.length ?? 0) > 0

/** Type errors, missing components and words, each with its component; and whether types were checked. */
function problemLines(report: DeveloperReport): string[] {
  const { problems, components, page } = report
  if (!problems) return []
  const { list, types } = problems
  const line = (...parts: Array<string | undefined>) => `    ${parts.filter(Boolean).join('  ')}`
  const said = (one: ReportProblem): string => {
    const by = componentOf(components, one.by)?.name
    switch (one.kind) {
      case 'type':
        return line(`${one.file}:${one.line}`, oneLine(one.message), by)
      case 'missing':
        return line(
          `${one.typeName ?? one.type ?? 'A block'} has no component`,
          one.of === 'block' ? `a block on ${page.name}` : page.name,
          componentOf(components, drawingOf(components, one.by)?.by)?.name,
        )
      case 'gap':
        return line(oneLine(one.reason), one.was && `was ${oneLine(one.was)}`, by)
      case 'dictionary':
        return line(one.key, by)
    }
  }
  const words = list.find((one) => one.kind === 'dictionary')
  const language = words?.name ?? words?.culture
  const parts: Array<[string, Array<ReportProblem['kind']>]> = [
    ['Type errors', ['type']],
    ['Missing components', ['missing', 'gap']],
    [language ? `No words in ${language}` : 'No words', ['dictionary']],
  ]
  return [
    ...threw(components).map((what) => `  ${what}`),
    ...parts.flatMap(([title, kinds]) => {
      const own = list.filter(({ kind }) => kinds.includes(kind))
      return own.length > 0 ? [`  ${title}`, ...own.map(said)] : []
    }),
    ...(hasProblems(report) ? [] : ['  No problems.']),
    ...(types.state === 'checked'
      ? []
      : [`  ${(types.note ?? 'types were not checked').replace(/^t/, 'T')}`]),
  ]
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
