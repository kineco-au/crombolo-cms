import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { isAllowedContentType, resolveDeliveryApiSettings } from '@crombolo/api-delivery'
import { extensionFieldName } from '@crombolo/core'
import {
  definedInTypeScript,
  generateDeliveryTypes,
  generateTypes,
  validateSchemaSet,
} from '@crombolo/schema'
import { extensionOffers, formTypesFor } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../base.ts'
import { here } from '../support/describe.ts'
import { siteForms } from '../support/form-edit.ts'
import { siteConfig } from '../support/site.ts'
import { loadTypes, refuseProblems } from '../support/types.ts'

export default class Generate extends BaseCommand {
  static override summary = "TypeScript for the site's content types"
  static override description = [
    "Reads the site's types, from components/ and schema/. A type defined in its own TypeScript file is imported from that file by its template, so there is usually nothing to write; schema/content-types.d.ts is written only for a type that is not.",
    "With --delivery, writes the Delivery API's JSON instead, and what each form asks, for an app using @crombolo/delivery-client, to the file --out names.",
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> generate',
    '<%= config.bin %> generate --delivery --out ../app/src/cms-types.ts',
  ]
  static override flags = {
    delivery: Flags.boolean({
      summary: "types for the Delivery API's JSON, for an app; needs --out",
    }),
    out: Flags.string({ summary: 'the file to write', helpValue: '<file>' }),
    schema: Flags.string({
      summary: 'another site’s schema directory, read with the components folder beside it',
      helpValue: '<dir>',
    }),
  }
  static override access = 'none' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [{ name: 'wrote', type: 'string' }],
    errors: ['usage', 'refused'],
  } as const

  async run() {
    const { flags } = await this.parse(Generate)
    if (flags.delivery && !flags.out)
      this.fail('usage', '--delivery needs --out: the file in your app to write the types to.')
    const site = await siteConfig()
    // Another site's types are in the components folder beside its schema (story 507).
    const config = flags.schema
      ? {
          ...site,
          schemaDir: resolve(flags.schema),
          componentsDir: join(dirname(resolve(flags.schema)), 'components'),
        }
      : site
    const loaded = loadTypes(config)
    refuseProblems(
      [...loaded.problems, ...validateSchemaSet(loaded.set, { types: formTypesFor(config) })],
      config.schemaDir,
    )
    const target = flags.out ? resolve(flags.out) : join(config.schemaDir, 'content-types.d.ts')
    const settings = resolveDeliveryApiSettings(config.deliveryApi)
    const forms = flags.delivery ? siteForms(config) : undefined
    const [unread] = forms?.problems ?? []
    if (unread) this.fail('refused', `components/${unread.file}:${unread.line}: ${unread.message}`)
    // What a field an extension makes is answered with, where the extension can be asked.
    const offers = forms
      ? await extensionOffers(
          config,
          forms.forms.flatMap((form) =>
            form.fields.flatMap(
              ({ extension }) => extensionFieldName(extension?.name ?? '')?.extension ?? [],
            ),
          ),
        )
      : []
    const text = forms
      ? generateDeliveryTypes(loaded.set, {
          serves: (alias) => isAllowedContentType(settings, alias),
          forms: forms.forms,
          storesOf: (name) =>
            offers.flatMap(({ fields }) => fields).find((field) => field.name === name)?.stores,
        })
      : generateTypes(loaded.set, { leaveOut: definedInTypeScript(loaded.files) })
    // Story 499: a template imports its type's own file, so there is nothing to write,
    // and a file from before goes.
    if (text === '') {
      if (!flags.out) await rm(target, { force: true })
      this.say('  nothing to write: a template imports its type from the type’s own file')
      return { wrote: '' }
    }
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, text)
    this.say(`  wrote  ${here(target)}`)
    return { wrote: here(target) }
  }
}
