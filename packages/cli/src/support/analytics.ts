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

export interface AnalyticsSetupView {
  tools: Array<{
    id: string
    name: string
    fields: AnalyticsField[]
    secret: AnalyticsSecret | null
  }>
  consent: 'banner' | 'always'
  websites: Array<{ key: string; name: string; hosts: string[] }>
  website: { key: string; name: string; hosts: string[] } | null
  source: 'config' | 'environment' | 'settings' | 'none' | 'off' | 'everything'
  tool: { id: string; name: string } | null
  values: Record<string, string>
  secret: AnalyticsSecret | null
  own: Array<{
    key: string
    name: string
    hosts: string[]
    counts: 'everything' | 'own' | 'off'
    values: Record<string, string>
  }>
  reads: boolean
  origins: string[]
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

/** The query naming a website, for a command given `--website`. */
export const websiteQuery = (website: string | undefined): string =>
  website ? `?${new URLSearchParams({ website })}` : ''

const SOURCES: Record<AnalyticsSetupView['source'], string> = {
  config: "set in the site's crombolo.config.ts",
  environment: 'set in the environment',
  settings: 'set up in Settings',
  none: 'not set up',
  off: 'counts nothing',
  everything: 'uses the setup for every website',
}

/** A setup as `show`, `set` and `clear` print it: never a key, only whether one is set. */
export function setupLines(view: AnalyticsSetupView): string[] {
  const lines = [`  ${view.website ? `${view.website.name}: ` : ''}${SOURCES[view.source]}`]
  if (view.tools.length === 0) {
    lines.push(
      '  This site has no analytics tool: name one as analytics in its crombolo.config.ts.',
    )
    return lines
  }
  if (!view.tool) return lines
  const tool = view.tools.find((t) => t.id === view.tool?.id)
  lines.push(`  tool      ${view.tool.name}`)
  for (const field of tool?.fields ?? [])
    lines.push(`  ${field.label.padEnd(9)} ${view.values[field.id] ?? ''}`)
  if (view.secret)
    lines.push(
      `  ${view.secret.label.padEnd(9)} ${view.secret.set ? 'set in the environment' : 'not set'}, ${view.secret.variable}`,
    )
  lines.push(`  starts    ${view.consent === 'always' ? 'at once' : 'when a visitor agrees'}`)
  if (view.origins.length) lines.push(`  allow     ${view.origins.join(', ')}`)
  for (const website of view.own)
    lines.push(
      `  ${(website.hosts[0] ?? website.name).padEnd(9)} ${
        website.counts === 'everything'
          ? 'same as every website'
          : website.counts === 'off'
            ? 'counts nothing'
            : `its own, ${website.values.site ?? ''}`
      }`,
    )
  return lines
}

export const setupFields = [
  {
    name: 'source',
    type: 'string',
    enum: ['config', 'environment', 'settings', 'none', 'off', 'everything'],
  },
  {
    name: 'tool',
    type: 'object',
    nullable: true,
    fields: [
      { name: 'id', type: 'string' },
      { name: 'name', type: 'string' },
    ],
  },
  { name: 'values', type: 'object', description: 'what the setup gives' },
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
  {
    name: 'own',
    type: 'array',
    description: 'with several websites, how each counts',
    items: { type: 'object' },
  },
  { name: 'reads', type: 'boolean', description: 'whether figures can be read' },
  { name: 'consent', type: 'string', enum: ['banner', 'always'] },
  {
    name: 'origins',
    type: 'array',
    items: { type: 'string' },
    description: 'the addresses to allow',
  },
] as const
