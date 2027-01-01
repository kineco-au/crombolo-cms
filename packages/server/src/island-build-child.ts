/**
 * One build of a generation's islands (story 755), started by `island-builds.ts`:
 * `<generation's folder> development|production [again]`. It exits 0, or says what stopped it and exits 1.
 */
import { basename } from 'node:path'
import { buildIslands, clientModulesIn } from './islands.ts'

const [dir = '', mode, again] = process.argv.slice(2)
try {
  await buildIslands({
    dir,
    hash: basename(dir),
    transformed: clientModulesIn(dir),
    development: mode === 'development',
    again: again === 'again',
  })
} catch (error) {
  await Bun.write(Bun.stdout, error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
