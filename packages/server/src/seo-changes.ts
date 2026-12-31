/**
 * The site-wide search and sharing values as `crombolo seo` reads and changes them, one at a
 * time: run in a site's own folder and by a hosted site for the remote protocol alike.
 * docs/seo.md, "From the command line".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { hasSection } from '@crombolo/api-management/domain'
import { ObjectTypes } from '@crombolo/core'
import {
  type Db,
  describeRefFailure,
  looksLikeKey,
  type NodeRefResolution,
  SETTINGS_SEO_FILE,
  type Workspace,
} from '@crombolo/data'
import {
  refuseWhereLocked,
  type SettingAsked,
  saveSettingAsked,
  workspaceAsked,
  workspaceIfOpen,
} from './command-place.ts'
import { CommandRefusal } from './command-refusal.ts'
import type { CromboloConfig, NotFoundRule } from './config.ts'
import { resolveWithin } from './content-commands/reach.ts'
import {
  parseSettingsBody,
  readSeoSettings,
  type SeoSettings,
  type SeoSettingsOverrides,
  type SeoSettingsState,
  type SettingSource,
  saveSeoSettings,
  seoFileWith,
  seoSettingsIn,
} from './seo.ts'
import { recordSettingsEdit, settingsPlace } from './settings-edits.ts'
import { CARRIED_SEO_FIELDS } from './settings-files.ts'
import { namedPath } from './undo.ts'

export type SeoField = keyof SeoSettings

export const SEO_FIELDS: readonly SeoField[] = [
  'indexable',
  'sitemap',
  'siteName',
  'titleSuffix',
  'defaultImage',
  'notFoundPage',
  'holdingPage',
  'robotsTxt',
]

/** A field as the configuration names it, from any case or kebab-case. */
export function seoFieldNamed(name: string): SeoField {
  const squashed = name.replace(/[-_\s]/g, '').toLowerCase()
  const field = SEO_FIELDS.find((f) => f.toLowerCase() === squashed)
  if (!field)
    throw new CommandRefusal(
      'usage',
      `There is no search and sharing setting called "${name}".`,
      `Choose one of ${SEO_FIELDS.join(', ')}.`,
    )
  return field
}

/** Where a value comes from, as JSON names it. */
export type SeoSourceName = 'saved' | 'config' | 'default'
const SOURCE_NAMES: Record<SettingSource, SeoSourceName> = {
  backoffice: 'saved',
  config: 'config',
  default: 'default',
}

/** The settings as `crombolo seo` shows them. */
export interface SeoShown {
  effective: SeoSettings
  /** The values saved on the site. */
  saved: Partial<SeoSettings>
  sources: Record<SeoField, SeoSourceName>
  /** The path of each page and media item they name, by key; none for one that is gone. */
  names: Record<string, string>
  /** The configuration's `pages.notFound` chooses the page instead. */
  notFoundConfigured: boolean
}

async function shown(
  db: Db,
  config: CromboloConfig,
  settings: SeoSettingsState,
  workspaceId?: number,
): Promise<SeoShown> {
  const { effective } = settings
  const saved: Partial<SeoSettings> = {}
  const sources = {} as Record<SeoField, SeoSourceName>
  for (const field of SEO_FIELDS) {
    const value = settings.overrides[field]
    if (value !== undefined && value !== null) (saved as Record<string, unknown>)[field] = value
    sources[field] = SOURCE_NAMES[settings.sources[field]]
  }
  const names: Record<string, string> = {}
  const name = async (key: string, kind: 'content' | 'media') => {
    const path = await namedPath(db, key, kind, workspaceId)
    if (path !== undefined) names[key] = `/${path}`
  }
  if (looksLikeKey(effective.defaultImage)) await name(effective.defaultImage, 'media')
  for (const rule of [...effective.notFoundPage, ...effective.holdingPage])
    await name(rule.document, 'content')
  return {
    effective,
    saved,
    sources,
    names,
    notFoundConfigured: config.pages?.notFound !== undefined,
  }
}

/** The settings as `crombolo seo show` gives them: Main's, or as a workspace has them. */
export async function showSeo(
  db: Db,
  config: CromboloConfig,
  { workspace, person }: { workspace?: string; person?: Principal | undefined } = {},
): Promise<SeoShown & { workspace: string | null }> {
  const named =
    workspace === undefined
      ? undefined
      : await workspaceAsked(db, workspace, { person }, { reading: true })
  const settings = seoSettingsIn(db, config, await readSeoSettings(db, config), named?.id)
  return { ...(await shown(db, config, await settings, named?.id)), workspace: named?.name ?? null }
}

/** What came of a change: the settings where it was made, and anything to tell whoever asked. */
export interface SeoChanged {
  changed: boolean
  /** The name of the workspace that holds it; null for the site itself. */
  workspace: string | null
  notes: string[]
  settings: SeoShown
}

/** Whether any rule chooses a page for one hostname or language only. */
export const hasScopedRules = (rules: readonly NotFoundRule[]): boolean =>
  rules.some((rule) => rule.host || rule.culture)

/** Why a path names nothing; what is there instead only for someone with its section. */
function refFailure(
  ref: string,
  failure: NodeRefResolution,
  person: Principal | undefined,
  tree: 'document' | 'media',
): string {
  const told = !person || hasSection(person, tree === 'document' ? 'pages' : 'media')
  return describeRefFailure(ref, failure.ok || told ? failure : { ...failure, candidates: [] })
}

const ON = new Set(['on', 'yes', 'true'])
const OFF = new Set(['off', 'no', 'false'])

/** What a value as it is typed saves. */
async function typed(
  db: Db,
  field: SeoField,
  value: string,
  who: { person: Principal | undefined; workspaceId: number | undefined; notes: string[] },
): Promise<unknown> {
  switch (field) {
    case 'indexable':
    case 'sitemap': {
      const word = value.trim().toLowerCase()
      return ON.has(word) ? true : OFF.has(word) ? false : value
    }
    case 'defaultImage': {
      const trimmed = value.trim()
      if (!trimmed || /^https?:\/\//i.test(trimmed)) return trimmed
      const resolved = await resolveWithin(
        db,
        who.person,
        [ObjectTypes.Media],
        trimmed,
        who.workspaceId,
      )
      if (resolved.ok) return resolved.node.key
      if (trimmed.startsWith('/') && !looksLikeKey(trimmed)) {
        who.notes.push(`No media item is at ${trimmed}, so it is kept as an address.`)
        return trimmed
      }
      throw new CommandRefusal(
        'not_found',
        refFailure(trimmed, resolved, who.person, 'media'),
        'Name a media item by its path or key, or give an address beginning with / or http.',
      )
    }
    case 'notFoundPage':
    case 'holdingPage': {
      const resolved = await resolveWithin(
        db,
        who.person,
        [ObjectTypes.Document],
        value,
        who.workspaceId,
      )
      if (!resolved.ok)
        throw new CommandRefusal('not_found', refFailure(value, resolved, who.person, 'document'))
      return [{ document: resolved.node.key }]
    }
    default:
      return value
  }
}

const CARRIED = new Set<string>(CARRIED_SEO_FIELDS)

/**
 * One value saved, or with `null` its saved value removed. What travels between sites goes
 * where `asked` says, and is refused where the site takes its content by change; what is the
 * site's own is saved there at once. Refused before anything is written, or a workspace opened.
 */
export async function changeSeo(
  db: Db,
  config: CromboloConfig,
  asked: SettingAsked,
  field: SeoField,
  value: string | null,
): Promise<SeoChanged> {
  const carried = CARRIED.has(field)
  const { person } = asked.asker
  const open = carried ? await workspaceIfOpen(db, asked.workspace, person) : undefined
  const notes: string[] = []
  const changes: SeoSettingsOverrides = { [field]: null }
  if (value !== null) {
    const wanted = await typed(db, field, value, { person, workspaceId: open?.id, notes })
    const parsed = parseSettingsBody({ [field]: wanted })
    if (!parsed.ok) throw new CommandRefusal('usage', parsed.message)
    Object.assign(changes, parsed.overrides)
  }
  if (carried) refuseWhereLocked(config)

  const settingsAt = async (id: number | undefined) =>
    seoSettingsIn(db, config, await readSeoSettings(db, config), id)
  const before = await settingsAt(open?.id)
  if (value === null && before.sources[field] !== 'backoffice')
    return {
      changed: false,
      workspace: open?.name ?? null,
      notes,
      settings: await shown(db, config, before, open?.id),
    }

  const saveInMain = async () => {
    const saved = await recordSettingsEdit(db, SETTINGS_SEO_FILE, person?.id, (tx) =>
      saveSeoSettings(tx, config, changes),
    )
    if (!saved.ok) throw new CommandRefusal('usage', saved.message)
  }
  const save = async () => {
    const place = settingsPlace(db, SETTINGS_SEO_FILE)
    if (place.workspaceId === undefined) return saveInMain()
    const refused = await place.write(seoFileWith(await place.read(), changes), person?.id)
    if (refused) throw new CommandRefusal('usage', refused)
  }
  let workspace: Workspace | undefined
  if (carried)
    ({ workspace } = await saveSettingAsked(
      db,
      config,
      asked,
      { key: SETTINGS_SEO_FILE, name: 'SEO' },
      save,
    ))
  else await saveInMain()

  if (
    value !== null &&
    (field === 'notFoundPage' || field === 'holdingPage') &&
    hasScopedRules(before.effective[field])
  )
    notes.push(
      'The pages chosen per hostname or language are replaced: this page is now used everywhere.',
    )
  return {
    changed: true,
    workspace: workspace?.name ?? null,
    notes,
    settings: await shown(db, config, await settingsAt(workspace?.id), workspace?.id),
  }
}
