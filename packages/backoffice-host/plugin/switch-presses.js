/**
 * Story 1300: the presses of switches that are saved as they are pressed. One is sent at a time;
 * a switch pressed again meanwhile shows its last press, which is sent when the first is answered.
 */
export class SwitchPresses {
  #asked = new Map()
  #sending = false
  #send
  #drawn

  /**
   * @param {(key: string, on: boolean) => Promise<unknown>} send says itself what was refused
   * @param {() => void} drawn called once a switch shows what the site has again
   */
  constructor(send, drawn) {
    this.#send = send
    this.#drawn = drawn
  }

  /** What a switch shows: its last press while that waits, else what is so. */
  shown(key, is) {
    return this.#asked.get(key) ?? is
  }

  async press(key, on) {
    this.#asked.set(key, on)
    if (this.#sending) return
    this.#sending = true
    try {
      // One pressed while another waits joins the end of the map, so is reached too.
      for (const switched of this.#asked.keys()) {
        let sent
        do {
          sent = this.#asked.get(switched)
          await this.#send(switched, sent)
        } while (this.#asked.get(switched) !== sent)
        this.#asked.delete(switched)
        this.#drawn()
      }
    } finally {
      this.#asked.clear()
      this.#sending = false
    }
  }
}
