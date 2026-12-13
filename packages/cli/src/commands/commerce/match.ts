import { boundedCommerce } from '@crombolo/core'
import {
  CommerceReferenceRepository,
  ContentTypeRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { bootstrapDatabase, schemaLookup, siteDocumentOperations } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  isProductPicker,
  matchPage,
  type PageMatch,
  shopSkus,
  withProducts,
} from '../../support/commerce-match.ts'
import { ownerHere, pageActor, refusedPage } from '../../support/pages.ts'
import { siteConfig } from '../../support/site.ts'

const LABELS: Record<PageMatch['outcome'], string> = {
  matched: 'matched',
  replaced: 'replaced',
  already: 'already set',
  differs: 'kept, differs',
  'no-sku': 'no SKU',
  'not-found': 'not found',
}

/** Story 575: each page's product picker set from the SKUs it holds. */
export default class CommerceMatch extends BaseCommand {
  static override summary = "set each page's products from the SKUs it holds"
  static override description =
    'For a site brought from another store: finds each page whose type has both properties, asks the shop which product holds each SKU in --property, and sets --into to those products. A page already holding a product keeps it unless --replace is given. On a site requiring a workspace, the changes go into a workspace of their own, to be looked at and merged.'
  static override examples = [
    '<%= config.bin %> commerce match --by sku --property sku --into products --dry-run',
    '<%= config.bin %> commerce match --by sku --property sku --into products --workspace "Imported shop"',
  ]
  static override flags = {
    by: Flags.string({
      summary: 'what pages and products are matched by',
      options: ['sku'],
      required: true,
    }),
    property: Flags.string({
      summary: 'the property holding the SKUs',
      helpValue: '<alias>',
      required: true,
    }),
    into: Flags.string({
      summary: 'the product picker to set',
      helpValue: '<alias>',
      required: true,
    }),
    type: Flags.string({ summary: 'only pages of this type', helpValue: '<alias>' }),
    replace: Flags.boolean({ summary: 'set a picker already holding other products too' }),
    workspace: Flags.string({
      summary: 'write into this workspace, by its name',
      helpValue: '<name>',
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
  }
  static override access = 'site' as const
  static override section = 'content' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'bounded',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'outcome', type: 'string' },
      { name: 'skus', type: 'array', items: { type: 'string' } },
      { name: 'products', type: 'array', items: { type: 'object' } },
      { name: 'missing', type: 'array', items: { type: 'string' } },
      { name: 'ambiguous', type: 'array', items: { type: 'object' } },
    ],
    errors: ['usage', 'refused', 'not_found', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(CommerceMatch)
    const config = await siteConfig()
    if (!config.commerce)
      this.fail(
        'refused',
        'This site names no shop.',
        'Name one as commerce in crombolo.config.ts.',
      )
    const shop = boundedCommerce(config.commerce)
    if (!shop.bySkus)
      this.fail(
        'refused',
        `${shop.name} cannot find products by SKU, so pages cannot be matched to them.`,
      )
    const { db } = await bootstrapDatabase(config)
    try {
      const lookup = schemaLookup(db)
      const types = (await new ContentTypeRepository(db).all()).filter(
        (type) => !type.isElement && (!flags.type || type.alias === flags.type),
      )
      if (flags.type && types.length === 0)
        this.fail('not_found', `There is no page type "${flags.type}".`)
      const chosen: Array<{ key: string; name: string; intoVaries: boolean }> = []
      for (const type of types) {
        const editors = await lookup.editorsOf('document', type)
        const sku = editors.get(flags.property)
        const into = editors.get(flags.into)
        if (!sku || !into) continue
        if (!isProductPicker(into.editor))
          this.fail('refused', `"${flags.into}" on ${type.name} is not a product picker.`)
        chosen.push({ key: type.key, name: type.name, intoVaries: into.variesByCulture })
      }
      if (chosen.length === 0)
        this.fail('not_found', `No page type has both "${flags.property}" and "${flags.into}".`)

      const shared = (await siteDocumentOperations(db, config)).operations
      const keys = await new CommerceReferenceRepository(db).pagesOfTypes(chosen.map((t) => t.key))
      const docs = (await Promise.all(keys.map((key) => shared.repository.byKey(key)))).filter(
        (doc) => doc !== undefined,
      )
      const skus = new Set<string>()
      const nameOf = (doc: (typeof docs)[number]) =>
        doc.variants.find((v) => v.segment === null)?.name ?? doc.key
      for (const doc of docs)
        for (const sku of matchPage(doc, '', flags.property, flags.into, new Map(), false).skus)
          skus.add(sku)
      let found: Awaited<ReturnType<typeof shopSkus>>
      try {
        found = await shopSkus(shop, [...skus])
      } catch (error) {
        this.fail('unavailable', error instanceof Error ? error.message : String(error))
      }
      const results = docs.map((doc) =>
        matchPage(doc, nameOf(doc), flags.property, flags.into, found, flags.replace === true),
      )
      const changing = results.filter((r) => r.outcome === 'matched' || r.outcome === 'replaced')

      let workspaceName: string | null = null
      if (changing.length > 0 && !flags['dry-run']) {
        const workspaces = new WorkspaceRepository(db)
        let workspace: Awaited<ReturnType<typeof workspaces.byKey>>
        if (flags.workspace) {
          if (!config.workspaces) this.fail('refused', 'This site has workspaces turned off.')
          workspace = (await workspaces.all()).find(
            (w) => w.name.toLowerCase() === flags.workspace?.toLowerCase(),
          )
          if (!workspace) this.fail('not_found', `There is no workspace "${flags.workspace}".`)
        } else if (config.workspaces && config.workspacesRequired) {
          const owner = await ownerHere(db)
          if (!owner)
            this.fail(
              'refused',
              'There is nobody here to own the workspace.',
              'Sign in with `crombolo login`.',
            )
          workspace = await workspaces.open({
            name: `Products matched ${new Date().toISOString().slice(0, 10)}`,
            ownerKey: owner.key,
          })
        }
        workspaceName = workspace?.name ?? null
        const operations = (
          await siteDocumentOperations(db, config, workspace ? { workspace } : {})
        ).operations
        const typeOf = new Map(chosen.map((t) => [t.key, t]))
        for (const result of changing) {
          const doc = docs.find((d) => d.key === result.key)
          if (!doc) continue
          const intoVaries = typeOf.get(doc.contentTypeKey)?.intoVaries ?? false
          const culture = intoVaries ? (doc.variants.find((v) => v.culture)?.culture ?? null) : null
          const saved = await operations.save(
            pageActor(),
            doc.key,
            {
              key: doc.key,
              contentTypeKey: doc.contentTypeKey,
              parentKey: doc.parentKey,
              values: withProducts(doc, flags.into, intoVaries, culture, result.products),
              variants: doc.variants.map(({ culture, segment, name }) => ({
                culture,
                segment,
                name,
              })),
            },
            { overwrite: true },
          )
          if (!saved.ok) throw refusedPage(saved)
        }
      }
      this.#report(results, changing.length, workspaceName, flags['dry-run'] === true)
      return results
    } finally {
      await db.close()
    }
  }

  #report(results: PageMatch[], changing: number, workspace: string | null, dryRun: boolean) {
    for (const r of results) {
      const products = r.products.map((p) => p.title).join(', ')
      this.say(`  ${LABELS[r.outcome].padEnd(13)} ${r.name}${products ? `: ${products}` : ''}`)
      for (const sku of r.missing) this.say(`                  ${sku}: no product holds it`)
      for (const a of r.ambiguous)
        this.say(
          `                  ${a.sku}: on ${a.products.length} products, ${a.products.join(', ')}`,
        )
    }
    const count = (outcome: PageMatch['outcome']) =>
      results.filter((r) => r.outcome === outcome).length
    this.say(
      `\n${results.length} pages: ${count('matched')} matched, ${count('replaced')} replaced, ${count('already')} already set, ${count('differs')} kept, ${count('no-sku')} without a SKU, ${count('not-found')} not found.`,
    )
    if (dryRun) this.say('Nothing was changed (--dry-run).')
    else if (changing > 0 && workspace)
      this.say(`Saved in the workspace "${workspace}", to be looked at and merged.`)
    else if (changing > 0) this.say('Saved as drafts: `crombolo content publish` takes them live.')
    if (!dryRun && results.some((r) => r.outcome === 'differs'))
      this.say('A page already holding other products was kept: --replace sets those too.')
  }
}
