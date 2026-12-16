#!/usr/bin/env bun
/**
 * Rebuilds what is generated in the Crombolo demo:
 *
 *   bun run build:template
 *
 * Its Documentation and Walkthroughs pages, as content files, from
 * `sites/crombolo-demo/docs/`, the CLI manifest, the settings and the templates
 * (`writeDemoDocs`), and the list of templates in its Use a template page
 * (`writeDemoTemplates`).
 *
 * Every other site and template is its files: `crombolo init --template` copies
 * them, and `crombolo start --bundle .` applies their content. tests/docs-site.test.ts fails
 * when an output is out of date.
 */
import { buildManifest } from '../packages/cli/src/manifest.ts'
import { writeDemoDocs, writeDemoTemplates } from './docs-site.ts'

const pages = writeDemoDocs(await buildManifest())
writeDemoTemplates()
console.log(`  demo/crombolo  ${pages.length} generated page(s)`)
