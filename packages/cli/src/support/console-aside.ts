/**
 * Runs the site's code in a command with what it writes to stdout on stderr instead: a command's
 * stdout is its answer alone (story 763).
 */
export async function consoleAside<T>(run: () => Promise<T>): Promise<T> {
  const aside = {
    log: (...said: unknown[]) => console.error(...said),
    info: (...said: unknown[]) => console.error(...said),
    debug: (...said: unknown[]) => console.error(...said),
    dir: (said: unknown) => console.error(said),
    table: (said: object, columns?: string[]) => console.error(Bun.inspect.table(said, columns)),
  }
  const { log, info, debug, dir, table } = console
  Object.assign(console, aside)
  try {
    return await run()
  } finally {
    Object.assign(console, { log, info, debug, dir, table })
  }
}
