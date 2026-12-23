/** Why a form is left as it is (story 751), and what has to be written in its place. */
export class FormLeft extends Error {
  constructor(
    readonly reason: string,
    readonly write: string,
  ) {
    super(reason)
  }
}
