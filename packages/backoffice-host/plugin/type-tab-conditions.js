/**
 * The conditions on a type's tabs and Save (story 501), each read from the type's files.
 * Registered by `type-tabs.js`.
 */
import { UmbConditionBase } from '@umbraco-cms/backoffice/extension-registry'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'
import { hasPages, hasSourceTab, hasTemplateTab, maySave } from './type-tabs.js'

const fromFiles = (test, before) =>
  class extends UmbConditionBase {
    constructor(host, args) {
      super(host, args)
      this.permitted = before
      this.consumeContext(CROMBOLO_TYPE_FILES_CONTEXT, (context) => {
        this.observe(context?.files, (files) => {
          this.permitted = files === undefined ? before : test(files)
        })
      })
    }
  }

/** `Crombolo.Condition.Type.CanSave`: the type, its template or its file can be saved. */
export const CromboloTypeCanSave = fromFiles(maySave, true)
export const CromboloTypeHasTemplate = fromFiles(hasTemplateTab, false)
export const CromboloTypeHasSource = fromFiles(hasSourceTab, false)
export const CromboloTypeHasPages = fromFiles(hasPages, false)
