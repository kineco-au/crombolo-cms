/**
 * What a command changes, live (story 1120): made in a workspace of its own, which is then
 * published. For a test whose commands set up a site, or show what a change does once it is live.
 */
import { command, commandBeside, type Ran, type RunOptions } from './command.ts'
import type { LocalSite } from './local-site.ts'

/** Commands that always change what a workspace holds. */
const CHANGES =
  /^(assets new|components new|commerce match|content (access (clear|set)|block (add|move|remove|update)|blueprint (new|remove)|bring-back|copy|delete|menu (add|move|remove)|move|new|publish|rollback|sort|unpublish|update)|forms (new|remove)|media (access set|delete|folder new|import|move|rollback|update)|synonyms (add|remove|update))\b/
/** Those that do for some of what they take: asked first, and again where they want a workspace. */
const ASKS = /^(extension settings|seo (set|unset)|types (new|property|remove|rename|tab|update))\b/
/** Those that put a bundle in, as a change of their own where no workspace is named. */
const PUTS_IN = /^site (apply|import)\b/
const WANTED = 'Name a workspace to make this change in'
const OPENS = 'Add --new to make it.'

/** Whether a command, by its words, always changes what a workspace holds. */
export const changesWhatAWorkspaceHolds = (args: readonly string[]): boolean =>
  CHANGES.test(args.join(' '))

const kept = (args: readonly string[], ...names: string[]): string[] =>
  args.flatMap((arg, at) =>
    names.includes(arg)
      ? [arg, args[at + 1] as string]
      : names.some((n) => arg.startsWith(`${n}=`))
        ? [arg]
        : [],
  )

const site = (args: readonly string[]) => kept(args, '--profile', '--env')

/** Publishes, accepting whatever it asks to have accepted; returns the refusal where it is refused. */
function* publishes(
  publish: readonly string[],
): Generator<readonly string[], Ran | undefined, Ran> {
  let published = yield publish
  const said = published.out + published.err
  const accept = [...said.matchAll(/Accept "([^"]+)"/g)].map(([, kind]) => kind as string)
  if (said.includes('changes made to it in Main that were not published'))
    accept.push('publishes-shared-draft')
  if (accept.length > 0)
    published = yield [...publish, ...[...new Set(accept)].flatMap((id) => ['--accept-lossy', id])]
  return published.code !== 0 && !/no open workspace|nothing to publish/i.test(published.err)
    ? published
    : undefined
}

/**
 * Yields each command to run and is sent what it did; returns what the first made of it. One that
 * names a workspace works there, opened where it isn't there yet, and nothing is published.
 * Where the publish is refused its refusal is what is returned, and the workspace is discarded.
 */
function* steps(args: readonly string[]): Generator<readonly string[], Ran, Ran> {
  const words = args.join(' ')
  if (PUTS_IN.test(words) && !args.includes('--dry-run')) {
    const done = yield args
    const change = /(?:changes publish |"change":\s*\{\s*"id":\s*")([\w-]+)/.exec(
      done.out + done.err,
    )?.[1]
    const waits = /"request":\s*\{|^Sent for approval/m.test(done.out)
    if (done.code !== 0 || !change || waits) return done
    return (
      (yield* publishes([
        ...['changes', 'publish', change, '--yes'],
        ...kept(args, '--accept'),
        ...site(args),
      ])) ?? done
    )
  }
  if (args.includes('--help') || !(CHANGES.test(words) || ASKS.test(words))) return yield args
  if (args.some((arg) => /^--workspace\b/.test(arg))) {
    const asked = yield args
    return asked.err.includes(OPENS) ? yield [...args, '--new'] : asked
  }
  if (ASKS.test(words)) {
    const asked = yield args
    if (!asked.err.includes(WANTED)) return asked
  }
  const name = 'The change'
  const done = yield [...args, '--workspace', name, '--new']
  if (done.code !== 0 || args.includes('--dry-run')) return done
  const accepts = [
    ...(kept(args, '--accept').includes('scheduled') ? ['--accept', 'scheduled'] : []),
    ...site(args),
  ]
  const refused = yield* publishes(['workspace', 'publish', name, '--yes', ...accepts])
  if (refused) yield ['workspace', 'discard', name, '--yes', ...site(args)]
  return refused ?? done
}

/** Runs a command with `run`, then publishes what it changed. */
export function published(args: readonly string[], run: (args: string[]) => Ran): Ran {
  const going = steps(args)
  let step = going.next()
  while (!step.done) step = going.next(run([...step.value]))
  return step.value
}

/** The same, where `run` lets this process's own server answer it. */
export async function publishedBeside(
  args: readonly string[],
  run: (args: string[]) => Promise<Ran>,
): Promise<Ran> {
  const going = steps(args)
  let step = going.next()
  while (!step.done) step = going.next(await run([...step.value]))
  return step.value
}

/** `command`, its change published. */
export const commandLive = (args: readonly string[], options: RunOptions = {}): Ran =>
  published(args, (each) => command(each, options))

/** `commandBeside`, its change published. */
export const commandBesideLive = (args: readonly string[], options: RunOptions = {}) =>
  publishedBeside(args, (each) => commandBeside(each, options))

/** `cli` of `local-site.ts`, its change published. */
export const cliLive = (site: LocalSite, args: string[], extra: Record<string, string> = {}): Ran =>
  commandLive(args, { cwd: site.dir, env: site.env(extra) })
