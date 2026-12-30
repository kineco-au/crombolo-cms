/** A TypeScript compiler that only notes when it runs, installed in a site as its own (story 1058). */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFiles } from './schema-files.ts'

export function standInCompiler(root: string, takesMs = 0) {
  const log = join(root, 'compiler.log')
  writeFiles(root, {
    'tsconfig.json': '{ "include": ["components"] }\n',
    'node_modules/typescript/bin/tsc': `const { appendFileSync } = require('node:fs')
appendFileSync(${JSON.stringify(log)}, 'started\\n')
setTimeout(() => appendFileSync(${JSON.stringify(log)}, 'finished\\n'), ${takesMs})
`,
  })
  return {
    /** What it noted, oldest first. */
    runs: () =>
      existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : ([] as string[]),
  }
}
