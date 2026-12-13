import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import {
  CART_IMPORT,
  type KitFileState,
  mapsActions,
  withCartAction,
  writeKit,
} from '../../support/commerce-kit.ts'
import { cwd, siteConfig } from '../../support/site.ts'

const WORDS: Record<KitFileState, string> = {
  written: 'wrote',
  refreshed: 'refreshed',
  unchanged: 'unchanged',
  kept: 'kept, changed by you',
}

/** Story 572: copies the cart's actions and components into the site. */
export default class CommerceAdd extends BaseCommand {
  static override summary = "copy the shop's components and the cart's actions into this site"
  static override description =
    'Writes actions/cart.ts, <AddToCart>, <Cart>, <CartLink>, <Price>, <ProductJsonLd> and the Cart page template, with the browser parts: plain modules by default, React components with --react. Run again, it refreshes what you have not changed and names what you have.'
  static override flags = {
    react: Flags.boolean({ summary: "write the browser parts as React 'use client' components" }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      {
        name: 'files',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'path', type: 'string' },
            { name: 'state', type: 'string', description: 'written, refreshed, unchanged or kept' },
          ],
        },
      },
      { name: 'config', type: 'string', description: 'updated, unchanged, or by hand' },
    ],
  } as const

  async run() {
    const { flags } = await this.parse(CommerceAdd)
    const config = await siteConfig()
    const site = cwd()
    const files = writeKit(site, flags.react ? 'react' : 'plain')
    for (const file of files) this.say(`  ${WORDS[file.state].padEnd(22)}${file.path}`)

    const configFile = join(site, 'crombolo.config.ts')
    const before = existsSync(configFile) ? readFileSync(configFile, 'utf8') : undefined
    const after = before === undefined ? undefined : withCartAction(before)
    let state: 'updated' | 'unchanged' | 'by hand'
    if (after === undefined) {
      state = 'by hand'
      this.say(`  add to crombolo.config.ts: ${CART_IMPORT}, and actions: { cart }`)
    } else if (after === before) state = 'unchanged'
    else {
      writeFileSync(configFile, after)
      state = 'updated'
      this.say('  updated               crombolo.config.ts: actions: { cart }')
    }
    if (!mapsActions(site))
      this.say('  add to package.json:   "imports": { "#actions/*": "./actions/*" }')
    if (!config.commerce)
      this.say('  This site names no shop yet: name one as commerce in crombolo.config.ts.')
    return { files, config: state }
  }
}
