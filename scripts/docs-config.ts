/**
 * Regenerates the settings tables in docs/configuration.md from the settings
 * list, between the `settings:start` and `settings:end` markers.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { settingsMarkdown } from '@crombolo/server'
import { generateStep } from './generated.ts'

const FILE = join(import.meta.dir, '..', 'docs', 'configuration.md')
const REGION = /(<!-- settings:start -->)[\s\S]*?(<!-- settings:end -->)/

await generateStep(() => {
  const before = readFileSync(FILE, 'utf8')
  if (!REGION.test(before))
    throw new Error('docs/configuration.md has no settings:start / settings:end markers.')
  const after = before.replace(
    REGION,
    (_, start, end) => `${start}\n\n${settingsMarkdown()}\n\n${end}`,
  )
  return { files: new Map([[FILE, after]]) }
})
