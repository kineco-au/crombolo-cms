/** What is wrong with a page's code (story 806), as a developer report holds it. docs/rendering.md, "A page's problems". */

/** Each with `by`, the number of the drawing it is about; null where it could not be told. */
export type ReportProblem =
  /** A type error in a file the page used. `by` drew from it. */
  | { kind: 'type'; file: string; line: number; message: string; by: number | null }
  /** A block, or the page itself, whose type has no component. `by` is the block's own drawing. */
  | {
      kind: 'missing'
      of: 'block' | 'page'
      type: string | null
      typeName?: string
      by: number | null
    }
  /** A part a component leaves out with `<Gap>`. */
  | { kind: 'gap'; reason: string; was?: string; by: number | null }
  /** A dictionary item a component asked for that has no words. `name` is what the site calls the language. */
  | { kind: 'dictionary'; key: string; culture: string | null; name?: string; by: number | null }

export interface ReportProblems {
  /**
   * Whether types were checked: `checking` while they still are, `off` where the site is not in
   * development. In any state but `checked`, no type error listed says nothing of there being none.
   */
  types: { state: 'checked' | 'checking' | 'unchecked' | 'off'; note?: string }
  list: ReportProblem[]
}
