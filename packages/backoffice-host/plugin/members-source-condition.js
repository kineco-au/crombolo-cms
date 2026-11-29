/**
 * `Crombolo.Condition.MembersSource` (story 461): with `answering: true`, a screen that
 * needs the site holding the members, shown unless it is known not to answer; with
 * `answering: false`, the line put in its place. Asks again as each screen opens.
 */
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { checkSource, shownFor, sourceState } from './members-source.js'

export class CromboloMembersSourceCondition extends UmbConditionBase {
  #stop

  constructor(host, args) {
    super(host, args)
    const needsAnswering = args.config?.answering !== false
    const apply = (answer) => {
      this.permitted = shownFor(answer, needsAnswering)
    }
    apply(sourceState.get())
    this.#stop = sourceState.subscribe(apply)
    void checkSource()
  }

  destroy() {
    this.#stop?.()
    super.destroy()
  }
}

export { CromboloMembersSourceCondition as api }
