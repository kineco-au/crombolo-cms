/** Story 1355: a save asked for while files are on their way, held until none is. */
export class UploadsUnderWay {
  #fields = new Set()
  #held
  #letGo

  /** What a field says of its upload: that one is under way, or that none is. */
  tell(field, underWay) {
    if (underWay) this.#fields.add(field)
    else if (this.#fields.delete(field) && this.#fields.size === 0) {
      this.#letGo?.()
      this.#held = this.#letGo = undefined
    }
  }

  /** Runs the save once no upload is under way; asked again meanwhile, it is the same save. */
  save(run) {
    if (this.#fields.size === 0) return run()
    this.#held ??= new Promise((resolve) => {
      // What a file gives its field is in the item a few promises later.
      this.#letGo = () => setTimeout(resolve)
    }).then(() => this.save(run))
    return this.#held
  }
}
