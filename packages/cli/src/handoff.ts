/**
 * Story 533: a `crombolo` installed globally, run inside a site, runs the site's own CLI
 * instead, so one copy of crombolo serves the site. Two copies loaded at once do not
 * recognise each other's rendered HTML.
 */
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Set on the site's CLI when it was handed a command, so it never hands one on again. */
export const HANDED_OFF = 'CROMBOLO_HANDED_OFF'

const real = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/**
 * The site's own CLI to run in place of `self`: the nearest `@crombolo/cli` installed at or
 * above `from`, unless it is `self`, or a command was already handed on.
 */
export function siteCli(
  from: string,
  self: string,
  env: Record<string, string | undefined> = Bun.env,
): string | undefined {
  if (env[HANDED_OFF]) return undefined
  let dir = from
  for (;;) {
    const bin = join(dir, 'node_modules', '@crombolo', 'cli', 'bin', 'crombolo.ts')
    if (existsSync(bin)) return real(bin) === real(self) ? undefined : bin
    const up = dirname(dir)
    if (up === dir) return undefined
    dir = up
  }
}

/** Runs the command with the site's own CLI and exits with its code, when there is one. */
export async function handOff(self: string): Promise<void> {
  const target = siteCli(process.cwd(), self)
  if (!target) return
  const child = Bun.spawn([process.execPath, target, ...process.argv.slice(2)], {
    stdio: ['inherit', 'inherit', 'inherit'],
    env: { ...process.env, [HANDED_OFF]: '1' },
  })
  // Ctrl-C reaches the whole terminal group, the site's CLI with it; a supervisor's signal
  // reaches only this process, so it is passed on.
  process.on('SIGINT', () => {})
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, () => child.kill(signal))
  process.exit(await child.exited)
}
