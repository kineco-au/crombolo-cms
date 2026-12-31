/**
 * Search and sharing from the command line (stories 360, 852): the site-wide values
 * Settings → Search & sharing keeps, read and changed on this folder's site or, with
 * `--profile`, on a hosted one. Either way `changeSeo` in `@crombolo/server` does it.
 */
import { WITHOUT_APPROVAL_HEADER, WITHOUT_APPROVAL_REASON_HEADER } from '@crombolo/content'
import { looksLikeKey } from '@crombolo/data'
import {
  bootstrapDatabase,
  CARRIED_SEO_FIELDS,
  changeSeo,
  hasScopedRules,
  type NotFoundRule,
  SEO_FIELDS,
  type SeoChanged,
  type SeoField,
  type SeoShown,
  type SeoSourceName,
  seoFieldNamed,
  showSeo,
} from '@crombolo/server'
import type { BaseCommand, OutputField } from '../base.ts'
import { CliError } from '../errors.ts'
import { hostedOrHere, type ProfileFlagValues } from '../profiles/choose.ts'
import { commandActor, signedInPerson } from './acting.ts'
import { namedCommand, needsSection } from './gate.ts'
import { placeInBody } from './hosted-workspace.ts'
import { heldIn } from './in-workspace.ts'
import { type KindFlags, settingAsked } from './kinds.ts'
import { asCliError, hostedRefusal } from './refusals.ts'
import { siteConfig } from './site.ts'
import { whereField } from './site-flags.ts'
import { hostedWorkSite, whereOf } from './work-site.ts'

export { SEO_FIELDS, type SeoField }

const SOURCE_WORDS: Record<SeoSourceName, string> = {
  saved: 'Saved here',
  config: "From the site's configuration",
  default: 'Default',
}

export const fieldArgDescription = `one of ${SEO_FIELDS.join(', ')}; any case, or kebab-case`

/** A field as the configuration names it, from any case or kebab-case. */
export function seoField(name: string): SeoField {
  try {
    return seoFieldNamed(name)
  } catch (error) {
    throw asCliError(error)
  }
}

/** Whether a workspace holds it; the rest is the site's own, and changed there at once. */
export const heldByWorkspace = (field: SeoField): boolean =>
  CARRIED_SEO_FIELDS.some((one) => one === field)

export interface SeoSite {
  hosted: boolean
  /** `riverside › production (main)`, or the workspace there. */
  where(workspace?: string | null): string
  show(): Promise<SeoShown & { workspace?: string | null }>
  /** Saves a value as it is typed, or with `null` removes the saved one. */
  change(field: SeoField, value: string | null): Promise<SeoChanged>
}

/** Runs `work` on the site chosen: this one, a folder profile's, or a hosted one. */
export async function withSeo<T>(
  command: BaseCommand,
  flags: ProfileFlagValues & KindFlags,
  work: (site: SeoSite) => Promise<T>,
): Promise<T> {
  const hosted = hostedOrHere(flags)
  if (hosted) return work(await hostedSeo(command, hosted, flags))
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const where = whereOf(config.siteName, config.remote.environment)
    return await work({
      hosted: false,
      where: (workspace) => where(workspace ?? undefined),
      show: () => showSeo(db, config, placeOf(flags.workspace)),
      change: (field, value) =>
        changeSeo(db, config, settingAsked(db, config, flags), field, value),
    })
  } catch (error) {
    throw asCliError(error)
  } finally {
    await db.close()
  }
}

const placeOf = (workspace: string | undefined) =>
  workspace === undefined ? {} : { workspace, person: signedInPerson() }

async function hostedSeo(
  command: BaseCommand,
  chosen: Parameters<typeof hostedWorkSite>[0],
  flags: ProfileFlagValues & KindFlags,
): Promise<SeoSite> {
  const { 'without-approval': withoutApproval, reason, workspace } = flags
  commandActor({ withoutApproval, ...(reason !== undefined ? { reason } : {}) })
  const site = await hostedWorkSite(chosen, flags)
  if (!site.offers('seo-settings'))
    throw new CliError('refused', 'This site needs a newer crombolo for its search settings.', {
      hint: `${site.site} has to be upgraded first.`,
    })
  const answered = async <A>(response: Response): Promise<A> => {
    if (response.ok) return (await response.json()) as A
    const error = await hostedRefusal(response)
    throw 'problem' in error && (error.problem as { code: string }).code === 'needs-section'
      ? needsSection(namedCommand(command.constructor as typeof BaseCommand, command.id), [
          'settings',
        ])
      : error
  }
  return {
    hosted: true,
    where: (workspace) => site.where(workspace ?? undefined),
    show: async () => {
      if (workspace === undefined || workspace.toLowerCase() === 'main')
        return answered(await site.call('GET', 'seo-settings'))
      if (!site.offers('workspace-new'))
        throw new CliError('refused', 'This site needs a newer crombolo to show a workspace’s.', {
          hint: `${site.site} has to be upgraded first.`,
        })
      return answered(await site.call('GET', `seo-settings?${new URLSearchParams({ workspace })}`))
    },
    change: async (field, value) =>
      answered(
        await site.call(
          'PUT',
          `seo-settings/${field}`,
          { value, ...(await placeInBody(site, workspace)) },
          {
            ...(withoutApproval ? { [WITHOUT_APPROVAL_HEADER]: 'true' } : {}),
            ...(reason !== undefined
              ? { [WITHOUT_APPROVAL_REASON_HEADER]: encodeURIComponent(reason) }
              : {}),
          },
        ),
      ),
  }
}

/** What a change says beside its result: what it warns of, and the workspace that holds it. */
export function sayAside(command: BaseCommand, done: SeoChanged): void {
  if (done.changed && done.workspace !== null)
    command.warning(heldIn({ name: done.workspace }).trim())
  for (const note of done.notes) command.warning(note)
}

/** The configuration's `pages.notFound`, which wins over the page chosen here. */
const NOT_FOUND_CONFIGURED =
  "The site's configuration chooses the page for addresses that don't exist, so this one is not used."

const text = (value: string) => (value === '' ? '(none)' : JSON.stringify(value))

/** One field's lines: its name, value and where it comes from. Pure. */
export function fieldLines(settings: SeoShown, field: SeoField): string[] {
  const { effective, sources, names } = settings
  const source = `(${SOURCE_WORDS[sources[field]]})`
  const line = (value: string) => `${field.padEnd(14)}${value}  ${source}`
  const named = (key: string, what: string) =>
    names[key] === undefined ? `a ${what} that no longer exists (${key})` : `${names[key]} (${key})`
  switch (field) {
    case 'indexable':
    case 'sitemap':
      return [line(effective[field] ? 'on' : 'off')]
    case 'defaultImage': {
      const value = effective.defaultImage
      return [line(looksLikeKey(value) ? named(value, 'media item') : text(value))]
    }
    case 'notFoundPage':
    case 'holdingPage': {
      const rules = effective[field]
      const lines =
        rules.length === 0
          ? [line('(none)')]
          : rules.length === 1 && !hasScopedRules(rules)
            ? [line(named((rules[0] as NotFoundRule).document, 'page'))]
            : [
                line('a page per hostname or language:'),
                ...rules.map((rule) => {
                  const where = [rule.host, rule.culture].filter(Boolean).join(', ') || 'anywhere'
                  return `  ${where}: ${named(rule.document, 'page')}`
                }),
              ]
      if (field === 'notFoundPage' && settings.notFoundConfigured)
        lines.push(`  ${NOT_FOUND_CONFIGURED}`)
      return lines
    }
    case 'robotsTxt':
      return [`Robots file  ${source}`, ...effective.robotsTxt.split('\n').map((l) => `  ${l}`)]
    default:
      return [line(text(effective[field]))]
  }
}

/** The settings as JSON gives them. */
export const seoJson = ({ effective, saved, sources }: SeoShown) => ({ effective, saved, sources })

/** One field as JSON gives it after a change. */
export const fieldJson = (settings: SeoShown, field: SeoField) => ({
  field,
  value: settings.effective[field],
  source: settings.sources[field],
})

const settingFields: OutputField[] = [
  { name: 'indexable', type: 'boolean' },
  { name: 'sitemap', type: 'boolean' },
  { name: 'siteName', type: 'string' },
  { name: 'titleSuffix', type: 'string' },
  { name: 'defaultImage', type: 'string', description: "a media item's key, or an address" },
  ...(['notFoundPage', 'holdingPage'] as const).map(
    (name): OutputField => ({
      name,
      type: 'array',
      items: {
        type: 'object',
        fields: [
          { name: 'document', type: 'string' },
          { name: 'host', type: 'string' },
          { name: 'culture', type: 'string' },
        ],
      },
    }),
  ),
  { name: 'robotsTxt', type: 'string' },
]

export const seoOutputFields: readonly OutputField[] = [
  whereField,
  { name: 'effective', type: 'object', description: 'the values in force', fields: settingFields },
  { name: 'saved', type: 'object', description: 'the values saved on this site, by field' },
  {
    name: 'sources',
    type: 'object',
    description: 'where each value comes from: saved, config or default',
  },
]
