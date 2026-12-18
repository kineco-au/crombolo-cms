/**
 * The ids of every server action this process loaded, whatever its generation
 * (story 644): a page renders a form for an action by its id. Apart from
 * `actions.ts`, which imports modules by path, so the JSX runtime an extension
 * is built with never carries that import.
 */

const known = new WeakMap<object, string>()

/** The id an action answers at, or undefined for any other function. */
export function knownActionId(action: unknown): string | undefined {
  return typeof action === 'function' ? known.get(action) : undefined
}

/** Records a generation's actions under their ids. */
export function rememberActionIds(ids: Iterable<[unknown, string]>): void {
  for (const [action, id] of ids) if (typeof action === 'function') known.set(action, id)
}
