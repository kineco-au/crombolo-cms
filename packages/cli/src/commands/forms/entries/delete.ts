import { sayDeprecated } from '../../../support/form-entries.ts'
import EntriesDelete from '../../entries/delete.ts'

/** What `crombolo entries delete` was called before story 744. */
export default class FormsEntriesDelete extends EntriesDelete {
  static override summary = 'deprecated: use `crombolo entries delete`'
  static override examples = []
  // oclif parses by a command's own args alone, never those it inherits.
  static override args = EntriesDelete.args
  static override spec = { ...EntriesDelete.spec, stability: 'deprecated' } as const

  override run() {
    sayDeprecated(this, 'entries delete')
    return super.run()
  }
}
