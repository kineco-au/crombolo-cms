/** Small schema files in TypeScript, as the tests' sites are written. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** `schema/schema.ts` at a version. */
export const schemaTs = (version = '1.0.0') =>
  `import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({\n  version: '${version}',\n})\n`

export const SCHEMA_TS = schemaTs()

/** Writes each file under `root`, by its `/`-separated path, making its folders. */
export function writeFiles(root: string, files: Readonly<Record<string, string>>): string {
  for (const [path, text] of Object.entries(files)) {
    const file = join(root, ...path.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  return root
}
