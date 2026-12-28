/** What was to be made has an id that something else has (story 1007). It never says what. */
export class IdInUse extends Error {
  constructor() {
    super('That id is already in use. Use another, or leave it out.')
  }
}
