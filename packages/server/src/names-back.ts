/** Story 1312: the names an undo gives back to a page a restore named anew. Pure. docs/changes.md, "Reverting". */
import { type Named, nameIn } from '@crombolo/data'

/** `now` with the name each language had before; undefined where none of them differs. */
export function namesBack(before: readonly Named[], now: readonly Named[]): Named[] | undefined {
  const back = now.map(({ culture, name }) => ({
    culture,
    name: nameIn(before, culture) || name,
  }))
  return back.some(({ name }, at) => name !== now[at]?.name) ? back : undefined
}
