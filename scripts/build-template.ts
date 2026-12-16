#!/usr/bin/env bun
/**
 * Rebuilds what is generated in the product site (story 164):
 *
 *   bun run build:template
 *
 * 1. The docs section's pages, as content files under
 *    `sites/crombolo/content/pages/home/docs/`, from `sites/crombolo-demo/docs/*.md`,
 *    the CLI manifest and the settings (`writeDocsSeed`).
 * 2. The product site's bundle, from its directory with `crombolo bundle build`'s
 *    own code: its schema, components, styles and content. The platform installs
 *    the product site from this bundle.
 *
 * 3. The Crombolo demo's Documentation pages, as content files, from the CLI manifest
 *    (`writeDemoDocs`), and its list of templates, from the templates (`writeDemoTemplates`).
 *
 * Every other site and template is its files: `crombolo init --template` copies
 * them, and `crombolo start --bundle .` applies their content. tests/docs-site.test.ts fails
 * when an output is out of date.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { buildBundleFromDirectory } from '@crombolo/server'
import { buildManifest } from '../packages/cli/src/manifest.ts'
import { writeDemoDocs, writeDemoTemplates, writeDocsSeed } from './docs-site.ts'
import { findSite } from './sites.ts'

const site = findSite('product/crombolo')
if (!site) throw new Error('no product/crombolo in sites/')

const manifest = await buildManifest()
const docs = writeDocsSeed(manifest)
const demoDocs = writeDemoDocs(manifest)
writeDemoTemplates()

const built = await buildBundleFromDirectory(site.dir, { name: basename(site.bundle) })
if (built.problems.length > 0 || !built.files)
  throw new Error(`product/crombolo cannot be built:\n  ${built.problems.join('\n  ')}`)
const bundleDir = join(site.dir, site.bundle)
// The package is the payload, replaced whole, so a node the content no longer has does not linger.
rmSync(bundleDir, { recursive: true, force: true })
for (const file of built.files) {
  const target = join(bundleDir, file.path)
  mkdirSync(join(target, '..'), { recursive: true })
  writeFileSync(target, file.bytes ?? (file.text as string))
}
console.log(
  `  docs pages           ${docs.length} page(s)\n  demo/crombolo docs   ${demoDocs.length} page(s)\n  product/crombolo     ${built.seed?.set?.nodes.length ?? 0} node(s)`,
)
