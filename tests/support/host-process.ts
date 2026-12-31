/** A host's one-off process beside a site's running servers, on the same database (story 1256). */
import {
  contentCheck,
  loadConfig,
  removeLanguage,
  setDefinitions,
  setLanguage,
} from '@crombolo/crombolo/host'
import type { CromboloConfig } from '@crombolo/server'

const CALLS = { setDefinitions, setLanguage, removeLanguage, contentCheck }
export type HostCall = keyof typeof CALLS

/** What the server was told of itself that a process beside it is told too. */
const TOLD = [
  'siteDir',
  'schemaDir',
  'componentsDir',
  'stylesheetsDir',
  'scriptsDir',
  'mediaDir',
  'publicDir',
  'dialect',
  'sqliteFile',
  'schemaWritable',
  'contentEditing',
  'runtimeInstalls',
  'nodeId',
] as const

/** Runs one of the host's calls in a process of its own, and answers what it did. */
export async function hostCalls<T>(
  config: CromboloConfig,
  call: HostCall,
  input: unknown,
): Promise<T> {
  const told = Object.fromEntries(
    Object.entries(config).filter(([name]) => (TOLD as readonly string[]).includes(name)),
  )
  const child = Bun.spawn(['bun', import.meta.path, call, JSON.stringify({ told, input })], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: process.env,
  })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (code !== 0) throw new Error(`${call} ended with ${code}: ${err}`)
  return JSON.parse(out.trim().split('\n').at(-1) ?? '') as T
}

if (import.meta.main) {
  const [, , call, said] = process.argv
  const { told, input } = JSON.parse(said ?? '{}')
  const work = CALLS[call as HostCall] as (...args: unknown[]) => Promise<unknown>
  const answer = await work(loadConfig({ development: false, ...told }), input, {
    vouchedBy: 'host',
  })
  console.log(JSON.stringify(answer))
  process.exit(0)
}
