/**
 * A workspace's islands, built in a process that lives for one build, so that its memory is
 * given back (story 755), and one build at a time on a node, Main's own among them: a small
 * instance has room for one. docs/workspaces.md, "Its islands".
 */
import { fileURLToPath } from 'node:url'
import { logger } from './logging.ts'

const BUILDER = fileURLToPath(new URL('./island-build-child.ts', import.meta.url))

const builtHere = new Set<string>()
/** Whether this process has yet to build this generation's islands: what is there is an earlier one's. */
export function firstBuildHere(dir: string): boolean {
  if (builtHere.has(dir)) return false
  builtHere.add(dir)
  return true
}

const waiting: Array<() => void> = []
let busy = false

/** Runs a build once no other is running; Main's goes before the workspaces' that wait. */
export async function inBuildTurn<T>(build: () => Promise<T>, first = false): Promise<T> {
  if (busy)
    await new Promise<void>((resolve) => {
      if (first) waiting.unshift(resolve)
      else waiting.push(resolve)
    })
  busy = true
  try {
    return await build()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else busy = false
  }
}

export type IslandBuilder = Pick<Bun.Subprocess, 'pid' | 'exited'>

export interface WorkspaceIslandBuild {
  workspace: { key: string; name?: string }
  /** The generation's folder. */
  dir: string
  development: boolean
  /** How long it may take, its wait for other builds included. */
  limitMs: number
  /** Aborted when the workspace's process stops. */
  signal?: AbortSignal
  /** Told of the build's process as it starts. */
  onStarted?: (builder: IslandBuilder) => void
}

/** Why it did not build, or undefined where it did, or where nobody waits for it any more. */
async function buildInChild(options: WorkspaceIslandBuild): Promise<string | undefined> {
  const late = AbortSignal.timeout(options.limitMs)
  const signal = options.signal ? AbortSignal.any([options.signal, late]) : late
  return inBuildTurn(async () => {
    const tooLong = `It took longer than ${options.limitMs / 1000} seconds.`
    if (signal.aborted) return options.signal?.aborted ? undefined : tooLong
    const child = Bun.spawn(
      [
        'bun',
        BUILDER,
        options.dir,
        options.development ? 'development' : 'production',
        ...(firstBuildHere(options.dir) ? ['again'] : []),
      ],
      { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore', signal, killSignal: 'SIGKILL' },
    )
    options.onStarted?.(child)
    const [said, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
    if (code === 0 || options.signal?.aborted) return undefined
    if (late.aborted) return tooLong
    return said.trim() || `The build stopped on its own (${child.signalCode ?? code}).`
  })
}

/** Builds a generation's islands; a failure is logged, and its pages show each one's fallback. */
export async function buildWorkspaceIslands(options: WorkspaceIslandBuild): Promise<void> {
  const problems = await buildInChild(options).catch((error: unknown) => String(error))
  if (problems === undefined) return
  logger('render').error(
    'The islands of the workspace "{workspace}" did not build; its pages show each island\'s fallback: {problems}',
    { workspace: options.workspace.name ?? options.workspace.key, problems },
  )
}
