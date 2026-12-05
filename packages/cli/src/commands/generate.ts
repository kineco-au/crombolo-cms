import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { isAllowedContentType, resolveDeliveryApiSettings } from '@crombolo/api-delivery'
import {
  definedInTypeScript,
  generateDeliveryTypes,
  generateTypes,
  validateSchemaSet,
} from '@crombolo/schema'
import { formTypesFor } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../base.ts'
import { here } from '../support/describe.ts'
import { siteConfig } from '../support/site.ts'
import { loadTypes, refuseProblems } from '../support/types.ts'

export default class Generate extends BaseCommand {
  static override summary = 'TypeScript for the content types in schema/'
  static override description = [
    'Writes schema/content-types.d.ts, the values a view receives.',
    "With --delivery, writes the Delivery API's JSON instead, for an app using @crombolo/delivery-client, to the file --out names.",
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
    const text = flags.delivery
      ? generateDeliveryTypes(loaded.set, {
          serves: (alias) => isAllowedContentType(settings, alias),
        })
      : generateTypes(loaded.set, { leaveOut: definedInTypeScript(loaded.files) })
    // Story 499: a TypeScript type's template imports the type's own file, so with no
    // type left in TOML there is nothing to write, and a file from before goes.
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
