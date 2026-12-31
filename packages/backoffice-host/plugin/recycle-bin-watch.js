/** Story 1154: the item a screen has open, followed while it is in the recycle bin. */
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_ENTITY_CONTEXT } from '@umbraco-cms/backoffice/entity'
import { UMB_IS_TRASHED_ENTITY_CONTEXT } from '@umbraco-cms/backoffice/recycle-bin'
import { binnedItem, watchBin } from './recycle-bin-client.js'

/** Calls `told` with what the server says of the item, and with undefined where it isn't in the bin. */
export class CromboloBinWatcher extends UmbControllerBase {
  #told
  #unique
  #trashed = false
  #reads = 0
  #stop

  constructor(host, told) {
    super(host)
    this.#told = told
    this.#stop = watchBin(() => this.#read())
    this.consumeContext(UMB_ENTITY_CONTEXT, (entity) => {
      this.observe(
        entity?.unique,
        (unique) => {
          this.#unique = unique
          this.#read()
        },
        'cromboloBinUnique',
      )
    })
    this.consumeContext(UMB_IS_TRASHED_ENTITY_CONTEXT, (context) => {
      this.observe(
        context?.isTrashed,
        (trashed) => {
          this.#trashed = trashed === true
          this.#read()
        },
        'cromboloBinTrashed',
      )
    })
  }

  async #read() {
    const read = ++this.#reads
    const item = this.#trashed && this.#unique ? await binnedItem(this.#unique) : undefined
    if (read === this.#reads) this.#told(item)
  }

  destroy() {
    this.#reads++
    this.#stop?.()
    super.destroy()
  }
}
