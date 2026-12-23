import { sayDeprecated } from '../../../support/form-entries.ts'
import EntriesApprove from '../../entries/approve.ts'

/** What `crombolo entries approve` was called before story 744. */
export default class FormsEntriesApprove extends EntriesApprove {
  static override summary = 'deprecated: use `crombolo entries approve`'
  static override examples = []
  static override spec = { ...EntriesApprove.spec, stability: 'deprecated' } as const

  override run() {
    sayDeprecated(this, 'entries approve')
    return super.run()
  }
}
