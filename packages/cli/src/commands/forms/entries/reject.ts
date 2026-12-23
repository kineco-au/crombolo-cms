import { sayDeprecated } from '../../../support/form-entries.ts'
import EntriesReject from '../../entries/reject.ts'

/** What `crombolo entries reject` was called before story 744. */
export default class FormsEntriesReject extends EntriesReject {
  static override summary = 'deprecated: use `crombolo entries reject`'
  static override examples = []
  static override spec = { ...EntriesReject.spec, stability: 'deprecated' } as const

  override run() {
    sayDeprecated(this, 'entries reject')
    return super.run()
  }
}
