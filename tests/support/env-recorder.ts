/**
 * Preloaded into a command (story 1264): writes a line to `ENV_RECORD` for each variable the
 * packages read from the environment, with where it is read and whose settings are in force, as
 * `WHOSE` in each site's `.env` says.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { ROOT } from '../../scripts/packages.ts'

const file = process.env.ENV_RECORD as string
const readers = new Map<string, NodeJS.ProcessEnv>()

function reader(at: string): NodeJS.ProcessEnv {
  const known = readers.get(at)
  if (known) return known
  const made = new Proxy(process.env, {
    get(env, name) {
      if (typeof name === 'string')
        appendFileSync(file, `${JSON.stringify({ at, name, whose: env.WHOSE })}\n`)
      return Reflect.get(env, name)
    },
  })
  readers.set(at, made)
  return made
}
Object.assign(globalThis, { readsEnvironment: reader })

Bun.plugin({
  name: 'who reads the environment',
  setup(build) {
    build.onLoad(
      { filter: /\/packages\/[^/]+\/src\/(?!.*\/site-env\.ts$).*\.ts$/ },
      ({ path }) => ({
        contents: readFileSync(path, 'utf8').replace(
          /\b(?:process|Bun)\.env\b/g,
          `readsEnvironment(${JSON.stringify(relative(ROOT, path))})`,
        ),
        loader: 'ts',
      }),
    )
  },
})
