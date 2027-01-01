/** What is said of a type that an import brought and something made since uses (story 1284). */
import type { RemovedInUse } from '@crombolo/schema'

type Used = Pick<RemovedInUse, 'name' | 'items'>
const NAMED = 3

/** Up to three by name, and how many more. */
const namesOf = (items: readonly string[]): string => {
  const names = items.slice(0, NAMED).map((name) => `"${name}"`)
  if (items.length > NAMED) return `${names.join(', ')} and ${items.length - NAMED} more`
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : `${names[0]}`
}
const use = (items: readonly string[]) => (items.length === 1 ? 'uses' : 'use')

/** Why the import can't be reverted. */
export const keepsImport = ({ name, items }: Used): string =>
  `Can’t be reverted: ${namesOf(items)} ${use(items)} the type "${name}", which came with this import. Delete ${items.length === 1 ? namesOf(items) : 'them'} and revert again, or import the same package again.`

/** That it stays, where that was made as the import was being reverted. */
export const staysAfter = ({ name, items }: Used): string =>
  `The type "${name}" stays, as ${namesOf(items)} ${use(items)} it. Import the same package again before you change any types.`
