/** Undoing a change as people do it: the undo is a change, which somebody then publishes. */
import { DEFAULTS } from '@crombolo/server'
import type { Harness } from './harness.ts'
import { publishedAsMade } from './in-main.ts'

const CHANGES = `${DEFAULTS.backOfficePath}/crombolo/api/changes`

/** What undoing a change answered: a workspace of its own to publish, or done at once. */
export interface Undone {
  revertId: string | null
  change?: { key: string; name: string }
  workspace?: string
  notBack: unknown[]
  emptied: unknown[]
  drafts: unknown[]
  left: string[]
}

/** Undoes it, and answers what it said: nothing on the site has changed where `change` is there. */
export async function undo(who: Harness, change: string, body: unknown = {}): Promise<Undone> {
  const answer = await who.post(`${CHANGES}/${change}/revert`, body)
  if (!answer.ok)
    throw new Error(`Undoing ${change} was refused with ${answer.status}: ${await answer.text()}`)
  return (await answer.json()) as Undone
}

/** The change a workspace was published as. */
export async function publishedAs(who: Harness, workspace: string): Promise<string> {
  const { items } = await who.json<{ items: Array<{ id: string; workspaceKey?: string | null }> }>(
    `${CHANGES}?skip=0&take=200&others=true`,
  )
  const found = items.find((change) => change.workspaceKey === workspace)
  if (!found) throw new Error(`No change was made of the workspace ${workspace}.`)
  return found.id
}

/** Undoes it, and publishes the change that makes as `by`; answers with the id it is undone by. */
export async function undone(
  who: Harness,
  change: string,
  { by = who, ...body }: { by?: Harness; accept?: string[]; name?: string } = {},
): Promise<Undone & { revertId: string }> {
  const answer = await undo(who, change, body)
  if (!answer.change) return { ...answer, revertId: answer.revertId as string }
  await publishedAsMade(by, answer.change.key)
  return { ...answer, revertId: await publishedAs(by, answer.change.key) }
}

interface Ran {
  code: number | null
  out: string
  err: string
}

/** `crombolo revert` of a change, then the publish of the undo it makes; what `revert` answered. */
export async function undoneByCommand(
  run: (args: readonly string[]) => Ran | Promise<Ran>,
  change: string,
  accept: readonly string[] = [],
): Promise<{ undoWorkspace: string; left: string[] }> {
  const taken = async (args: readonly string[]) => {
    const ran = await run(args)
    if (ran.code !== 0) throw new Error(`${args.join(' ')}: ${ran.code}\n${ran.out}${ran.err}`)
    return ran.out
  }
  const said = JSON.parse(await taken(['revert', change, '--yes', '-o', 'json']))
  if (!said.undoWorkspace) throw new Error(`Undone at once: ${JSON.stringify(said)}`)
  const accepted = accept.flatMap((kind) => ['--accept-lossy', kind])
  await taken(['changes', 'publish', said.undoWorkspace, '--yes', ...accepted])
  return said
}
