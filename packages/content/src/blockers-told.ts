/** What stands in a publish's way that somebody may not be told whole, and what they are told. */

/** The items a sentence tells of beyond their names, and the sentence for who may not open them all. */
export interface Tells {
  keys: readonly string[]
  untold: string
}

/** One among a refusal's blockers, as it is said whole. */
export interface TellingBlocker extends Tells {
  says: string
  /** The workspace whose items they are, where whether they may be opened is judged. */
  workspace: number
}

/** Of something of a page's own: a field's value, or who may see it. */
export const ofPage = (key: string, name: string): Tells => ({
  keys: [key],
  untold: `“${name}” isn’t ready to be published. Ask someone who can open it to see why.`,
})

/** Says blockers in a refusal's words, and keeps those that tell more than a name. */
export class Telling {
  readonly all: TellingBlocker[] = []

  say(
    blocker: { says: string; tells?: Tells | undefined },
    workspace: number,
    words: (says: string) => string = (says) => says,
  ): string {
    const says = words(blocker.says)
    const { tells } = blocker
    if (tells) this.all.push({ says, untold: words(tells.untold), keys: tells.keys, workspace })
    return says
  }
}

/** The blockers as somebody is told them. */
export function blockersTold(
  blockers: readonly string[],
  telling: readonly TellingBlocker[],
  mayOpen: (key: string, workspace: number) => boolean,
): string[] {
  const untold = new Map(
    telling
      .filter((one) => !one.keys.every((key) => mayOpen(key, one.workspace)))
      .map((one) => [one.says, one.untold]),
  )
  return [...new Set(blockers.map((says) => untold.get(says) ?? says))]
}

/** A plan's findings in the same way, with nothing left of what was held back. */
export const findingsTold = <T extends { says: string; tells?: Tells }>(
  findings: readonly T[],
  mayOpen: (key: string) => boolean,
): Array<Omit<T, 'tells'>> =>
  findings.map(({ tells, ...finding }) =>
    tells && !tells.keys.every(mayOpen) ? { ...finding, says: tells.untold } : finding,
  )
