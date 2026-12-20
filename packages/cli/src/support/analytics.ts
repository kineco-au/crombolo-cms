/** What the analytics commands share (story 602), loading no site package until one runs. */
import { CliError } from '../errors.ts'
import type { ProfileFlagValues } from '../profiles/choose.ts'
import type { WorkSite } from './work-site.ts'

export interface AnalyticsField {
  id: string
  label: string
  optional?: boolean
}

/** A tool's secret, which only the environment gives. */
export interface AnalyticsSecret {
  label: string
  variable: string
  set: boolean
}

export interface AnalyticsToolView {
  id: string
  name: string
  fields: AnalyticsField[]
  secret: AnalyticsSecret | null
  /** Its IDs as kept in Settings; never a secret. */
  values: Record<string, string>
  /** Its IDs are given. */
  setUp: boolean
  /** Given, and not refused by the tool when it was last asked. */
  connected: boolean
  refused: { failure: string; message: string } | null
  reads: boolean
}

export interface AnalyticsSetupView {
  tools: AnalyticsToolView[]
  consent: 'banner' | 'always'
  /** The tool that counts visits for every website. */
  counting: { id: string; name: string } | null
  /** With more than one website: each, and whether it is counted. */
  websites: Array<{ key: string; name: string; hosts: string[]; counted: boolean }>
}

/** Runs `work` on the site chosen, refusing one too old to count visits with a tool. */
export async function withAnalytics<T>(
  flags: ProfileFlagValues,
  work: (site: WorkSite) => Promise<T>,
): Promise<T> {
  const { workSite } = await import('./work-site.ts')
  const site = await workSite(flags)
  try {
    if (!site.offers('analytics'))
      throw new CliError('refused', 'This site needs a newer crombolo to show its analytics.', {
        hint: `${site.site} has to be upgraded first.`,
      })
    return await work(site)
  } finally {
    await site.close()
  }
}

/** The tool a command names, or the only one the site has. */
export function toolOf(view: AnalyticsSetupView, named: string | undefined): AnalyticsToolView {
  if (view.tools.length === 0)
    throw new CliError('usage', 'This site has no analytics tool.', {
      hint: 'Name one as analytics in its crombolo.config.ts.',
    })
  const id = named ?? (view.tools.length === 1 ? view.tools[0]?.id : undefined)
  const tool = view.tools.find((t) => t.id === id)
  if (!tool)
    throw new CliError(
      'usage',
      named
        ? `This site has no analytics tool called ${named}.`
        : `Choose a tool with --tool: ${view.tools.map((t) => t.id).join(', ')}.`,
    )
  return tool
}

/** The setup as `show` and the commands that change it print it: never a key. */
export function setupLines(view: AnalyticsSetupView): string[] {
  if (view.tools.length === 0)
    return ['  This site has no analytics tool: name one as analytics in its crombolo.config.ts.']
  const lines: string[] = []
  for (const tool of view.tools) {
    lines.push(
      `  ${tool.name}: ${tool.connected ? 'connected' : 'not connected'}${tool.refused ? `, ${tool.refused.message}` : ''}`,
    )
    for (const field of tool.fields)
      lines.push(`    ${field.label.padEnd(12)} ${tool.values[field.id] ?? ''}`)
    if (tool.secret)
      lines.push(
        `    ${tool.secret.label.padEnd(12)} ${tool.secret.variable}, ${tool.secret.set ? 'set' : 'not set'}`,
      )
  }
  lines.push(`  counts with  ${view.counting?.name ?? 'nothing'}`)
  lines.push(`  starts       ${view.consent === 'always' ? 'at once' : 'when a visitor agrees'}`)
  for (const website of view.websites)
    lines.push(
      `  ${(website.hosts[0] ?? website.name).padEnd(12)} ${website.counted ? 'counted' : 'left out'}`,
    )
  return lines
}

/** Prints the setup a command changed, and answers it. */
export function printed(say: (line: string) => void, where: string, view: AnalyticsSetupView) {
  say(`  ${where}`)
  for (const line of setupLines(view)) say(line)
  return { where, ...view }
}

export const setupFields = [
  {
    name: 'tools',
    type: 'array',
    description: 'each tool the site has: its IDs, its key variable and whether it is set',
    items: {
      type: 'object',
      fields: [
        { name: 'id', type: 'string' },
        { name: 'name', type: 'string' },
        { name: 'values', type: 'object', description: 'its IDs' },
        {
          name: 'secret',
          type: 'object',
          nullable: true,
          description: "the tool's key: its variable, and whether the environment sets it",
          fields: [
            { name: 'label', type: 'string' },
            { name: 'variable', type: 'string' },
            { name: 'set', type: 'boolean' },
          ],
        },
        { name: 'setUp', type: 'boolean', description: 'its IDs are given' },
        { name: 'connected', type: 'boolean' },
        { name: 'refused', type: 'object', nullable: true, description: 'why the tool refused' },
        { name: 'reads', type: 'boolean', description: 'whether figures can be read' },
      ],
    },
  },
  {
    name: 'counting',
    type: 'object',
    nullable: true,
    description: 'the tool that counts visits',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'name', type: 'string' },
    ],
  },
  { name: 'consent', type: 'string', enum: ['banner', 'always'] },
  {
    name: 'websites',
    type: 'array',
    description: 'with several websites, whether each is counted',
    items: { type: 'object' },
  },
] as const
