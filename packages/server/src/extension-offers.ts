/**
 * What the site's extensions offer its forms (story 750), for whoever is not the server running
 * them: the command line starts a granted one apart, asks it and stops it. And which forms use an
 * extension's fields, for a person taking it away. docs/extensions.md, "Fields and functions".
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BundlePackage } from '@crombolo/backoffice-host'
import { createExtensionRegistry } from '@crombolo/backoffice-host/registry'
import {
  extensionFieldName,
  type OfferedExtensionField,
  type SiteForms,
  settingsProblems,
} from '@crombolo/core'
import {
  allProperties,
  loadSchemaDirectory,
  type SchemaProblem,
  type SchemaSet,
  siteFormsIn,
} from '@crombolo/schema'
import type { BundleLog, ServerBundle } from './bundles.ts'
import type { CromboloConfig } from './config.ts'
import {
  type RecordedExtensions,
  readRecordedExtensions,
  startExtension,
} from './extension-discovery.ts'
import { offeredFields } from './extension-fields.ts'

/** What one extension offers; `unknown` says why that cannot be told. */
export interface ExtensionOffer {
  id: string
  fields: OfferedExtensionField[]
  functions: string[]
  unknown?: string
}

export const offerOf = (bundle: Pick<ServerBundle, 'id' | 'fields' | 'functions'>) => ({
  id: bundle.id,
  fields: offeredFields(bundle),
  functions: Object.keys(bundle.functions ?? {}),
})

/** Why one that is not granted, or is turned off, cannot be asked. */
export const NOT_GRANTED = 'it is not granted'

export const quiet: BundleLog = { info: () => {}, warn: () => {}, error: () => {} }

/** One extension asked something: what it `told`, or `unknown`, why it could not be asked. */
export interface AskedExtension<T> {
  id: string
  name: string
  told?: T
  unknown?: string
}

/**
 * Asks extensions of the site something of their server half: those its config imports as they
 * are, an installed one by starting it as its grant has it. One the site has not got is left out.
 */
export async function askExtensions<T>(
  config: CromboloConfig,
  wanted: (extension: { id: string; pkg?: BundlePackage }) => boolean,
  tell: (bundle: ServerBundle) => T,
  options: { recorded?: RecordedExtensions } = {},
): Promise<Array<AskedExtension<T>>> {
  const present = createExtensionRegistry(config.siteDir, { cache: false }).bundles().bundles
  const wired = config.bundles
    .filter(({ id }) => wanted({ id }))
    .map((bundle) => ({
      id: bundle.id,
      name: present.find(({ id }) => id === bundle.id)?.name ?? bundle.id,
      told: tell(bundle),
    }))
  const packages = present.filter(
    (pkg) =>
      pkg.carries.server &&
      !config.bundles.some(({ id }) => id === pkg.id) &&
      wanted({ id: pkg.id, pkg }),
  )
  if (packages.length === 0) return wired
  const recorded = options.recorded ?? (await readRecordedExtensions(config))
  const home = await mkdtemp(join(tmpdir(), 'crombolo-offers-'))
  try {
    const installed = await Promise.all(
      packages.map(async (pkg): Promise<AskedExtension<T>> => {
        const { id, name } = pkg
        const started = await startExtension(
          config,
          pkg,
          {
            grant: recorded.grants.get(id),
            settings: recorded.settings.get(id),
            home: join(home, id),
          },
          quiet,
        )
        if (started.status === 'not-granted') return { id, name, unknown: NOT_GRANTED }
        if (started.status === 'failed') return { id, name, unknown: started.reason }
        await started.process.stop()
        return { id, name, told: tell(started.bundle) }
      }),
    )
    return [...wired, ...installed]
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

/** What the extensions named offer, or every one of the site's where none are. */
export async function extensionOffers(
  config: CromboloConfig,
  ids: readonly string[] | undefined,
  options: { recorded?: RecordedExtensions } = {},
): Promise<ExtensionOffer[]> {
  const asked = await askExtensions(config, ({ id }) => ids?.includes(id) ?? true, offerOf, options)
  return asked.map(
    ({ id, told, unknown }) =>
      told ?? { id, fields: [], functions: [], ...(unknown ? { unknown } : {}) },
  )
}

/** Why a field a form's type names cannot be used, by what its extension offers. Pure. */
export function extensionFieldProblem(
  offers: readonly ExtensionOffer[],
  named: { name: string; settings?: Record<string, unknown> },
): { problem?: string; unknown?: string } {
  const { extension, field } = extensionFieldName(named.name) ?? {}
  const offer = offers.find(({ id }) => id === extension)
  if (!offer) return { problem: `no extension "${extension}" is installed` }
  if (offer.unknown)
    return {
      unknown: `the extension "${extension}" cannot be asked for its field "${field}": ${offer.unknown}`,
    }
  const offered = offer.fields.find(({ name }) => name === named.name)
  if (!offered)
    return {
      problem: `the extension "${extension}" offers no field "${field}"${
        offer.fields.length > 0
          ? `; it offers ${offer.fields.map(({ name }) => name.split('/')[1]).join(', ')}`
          : ''
      }`,
    }
  const [wrong] = settingsProblems(
    offered.settings,
    named.settings ?? {},
    `the field "${named.name}"`,
  )
  return wrong ? { problem: wrong.replace(/\.$/, '') } : {}
}

/** What is wrong with the fields a site's types take from extensions, by what those offer. Pure. */
export function extensionFieldProblems(
  set: Pick<SchemaSet, 'contentTypes'>,
  offers: readonly ExtensionOffer[],
): { problems: SchemaProblem[]; unknown: string[] } {
  const problems: SchemaProblem[] = []
  const unknown = new Set<string>()
  for (const type of set.contentTypes)
    for (const { alias, formField } of allProperties(type)) {
      if (!formField?.extension) continue
      const found = extensionFieldProblem(offers, formField.extension)
      if (found.unknown) unknown.add(found.unknown)
      if (found.problem)
        problems.push({
          file: `schema/content-types/${type.alias}`,
          path: `property "${alias}".type`,
          message: found.problem,
        })
    }
  return { problems, unknown: [...unknown] }
}

/** The fields extensions make that a site's types name: `acme-forms/postcode`. */
export const extensionFieldsNamed = (set: Pick<SchemaSet, 'contentTypes'>): string[] => [
  ...new Set(
    set.contentTypes.flatMap((type) =>
      allProperties(type).flatMap(({ formField }) => formField?.extension?.name ?? []),
    ),
  ),
]

/** The extensions of those fields, by id. */
export const extensionsNamed = (set: SchemaSet): string[] => [
  ...new Set(
    extensionFieldsNamed(set).flatMap((name) => extensionFieldName(name)?.extension ?? []),
  ),
]

/**
 * What is wrong with the fields a site's forms' types take from extensions: `problems` by the
 * type's file, and `unknown`, which no extension here could say.
 */
export async function extensionFieldFindings(
  config: CromboloConfig,
  set: SchemaSet,
  options: { recorded?: RecordedExtensions } = {},
): Promise<{ problems: SchemaProblem[]; unknown: string[] }> {
  const named = extensionsNamed(set)
  return named.length === 0
    ? { problems: [], unknown: [] }
    : extensionFieldProblems(set, await extensionOffers(config, named, options))
}

/** A form that asks for a field an extension makes. */
export interface FormUsingExtension {
  alias: string
  name: string
  /** `acme-forms/postcode`. */
  fields: string[]
}

/** The forms that use an extension's fields. Pure. */
export const formsUsing = ({ forms }: Pick<SiteForms, 'forms'>, id: string): FormUsingExtension[] =>
  forms.flatMap(({ alias, name, fields }) => {
    const its = fields.flatMap(({ extension }) =>
      extension && extensionFieldName(extension.name)?.extension === id ? [extension.name] : [],
    )
    return its.length > 0 ? [{ alias, name, fields: [...new Set(its)] }] : []
  })

/** The site's forms as its files have them. */
export const formsInFiles = (config: CromboloConfig): SiteForms =>
  siteFormsIn(
    config.componentsDir,
    () => loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir }).set,
  )

/** What a person is told before an extension the forms use goes. Pure. */
export const formsStop = (forms: readonly Pick<FormUsingExtension, 'name'>[]): string =>
  forms.length === 0
    ? ''
    : `${forms.length === 1 ? 'The form' : 'The forms'} ${forms
        .map(({ name }) => `"${name}"`)
        .join(
          ', ',
        )} ${forms.length === 1 ? 'uses its fields, and takes' : 'use its fields, and take'} no more entries without it.`
