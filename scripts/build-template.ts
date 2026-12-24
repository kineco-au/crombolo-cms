#!/usr/bin/env bun
/**
 * Rebuilds what is generated in the Crombolo demo:
 *
 *   bun run build:template
 *
 * Its Documentation and Walkthroughs pages, as content files, from
 * `sites/crombolo-demo/docs/`, the CLI manifest, the settings and the templates
 * (`demoDocs`), and the list of templates in its Use a template page
 * (`withDemoTemplates`).
 *
 * Every other site and template is its files: `crombolo init --template` copies
 * them, and `crombolo start --bundle .` applies their content. tests/docs-site.test.ts fails
 * when an output is out of date.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildManifest } from '../packages/cli/src/manifest.ts'
import {
  DEMO_DOCS_FOLDERS,
  DEMO_PAGES_DIR,
  DEMO_TEMPLATES_PAGE,
  demoDocs,
  withDemoTemplates,
} from './docs-site.ts'
import { generateStep } from './generated.ts'

const templates = join(DEMO_PAGES_DIR, DEMO_TEMPLATES_PAGE)

await generateStep(async () => ({
  files: demoDocs(await buildManifest()).set(
    templates,
    withDemoTemplates(readFileSync(templates, 'utf8')),
  ),
  folders: DEMO_DOCS_FOLDERS,
}))
