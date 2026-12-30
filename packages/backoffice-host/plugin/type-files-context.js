/**
 * What a type's Template and Source tabs and its Save share (story 501): the type's
 * files as the server answers them, the text in each editor, and a refusal to show.
 * It sets the workspace's read-only rule too. Registered by `type-tabs.js`.
 */
import { UmbContextBase } from '@umbraco-cms/backoffice/class-api'
import { UmbContextToken } from '@umbraco-cms/backoffice/context-api'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { UmbObjectState } from '@umbraco-cms/backoffice/observable-api'
import { UMB_ENTITY_DETAIL_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/workspace'
import { definitionOf, filesInMain, opensReadOnly, READ_ONLY_RULE } from './type-tabs.js'
import { sendTypeFile, typeFiles } from './types-client.js'
import { inAWorkspace } from './workspace-client.js'

export const CROMBOLO_TYPE_FILES_CONTEXT = new UmbContextToken('CromboloTypeFilesContext')

const EMPTY = { files: undefined, template: undefined, source: undefined, problem: undefined }

export class CromboloTypeFilesContext extends UmbContextBase {
  #state = new UmbObjectState(EMPTY)
  /** The server's answer: `undefined` while it is asked, `null` for a type not yet saved. */
  files = this.#state.asObservablePart((state) => state.files)
  /** The template's text as it stands in the editor; `null` where there is none. */
  template = this.#state.asObservablePart((state) => state.template)
  source = this.#state.asObservablePart((state) => state.source)
  /** What the server refused: `{ at: 'template' | 'source', message, line? }`. */
  problem = this.#state.asObservablePart((state) => state.problem)
  #workspace
  #notifications
  #key
  /** `document`, or the kind of definition the workspace edits: `media`, `member` or `data`. */
  #of = 'document'

  constructor(host) {
    super(host, CROMBOLO_TYPE_FILES_CONTEXT)
    this.consumeContext(UMB_NOTIFICATION_CONTEXT, (context) => {
      this.#notifications = context
    })
    this.consumeContext(UMB_ENTITY_DETAIL_WORKSPACE_CONTEXT, (workspace) => {
      this.#workspace = workspace
      this.#of = definitionOf(workspace?.getEntityType?.())
      this.observe(workspace?.unique, (unique) => this.#load(unique), '_observeUnique')
    })
  }

  async #load(unique) {
    this.#key = unique
    // The address says a create before the workspace does: an unsaved type has no files.
    const isNew =
      !unique ||
      this.#workspace?.getIsNew?.() ||
      /\/workspace\/[^/]+\/create\//.test(window.location.pathname)
    const files = isNew
      ? null
      : filesInMain(await typeFiles(unique, this.#of), this.#of, inAWorkspace())
    if (unique !== this.#key) return
    this.#state.setValue({
      files,
      template: files?.template,
      source: files?.source?.content,
      problem: undefined,
    })
    const guard = this.#workspace?.readOnlyGuard
    if (!guard) return
    if (opensReadOnly(files)) guard.addRule({ unique: READ_ONLY_RULE, permitted: true })
    else guard.removeRule(READ_ONLY_RULE)
  }

  /** Reads the files again, as a save leaves them. */
  reload() {
    return this.#load(this.#key)
  }

  getFiles() {
    return this.#state.getValue().files
  }

  setTemplate(text) {
    this.#state.update({ template: text, problem: undefined })
  }

  setSource(text) {
    this.#state.update({ source: text, problem: undefined })
  }

  /** Shows a refusal: on its tab, at its line, and said once wherever the person is. */
  refuse(at, message, line) {
    this.#state.update({ problem: { at, message, ...(line ? { line } : {}) } })
    this.#notifications?.peek('danger', {
      data: { message: line ? `Line ${line}: ${message}` : message },
    })
  }

  templateChanged() {
    const { files, template } = this.#state.getValue()
    return (
      Boolean(files?.editable?.template) &&
      typeof template === 'string' &&
      template !== files.template
    )
  }

  sourceChanged() {
    const { files, source } = this.#state.getValue()
    return (
      Boolean(files?.editable?.source) &&
      typeof source === 'string' &&
      source !== files.source?.content
    )
  }

  /** Makes the type's template, as `crombolo components new` writes it. */
  async newTemplate() {
    const sent = await sendTypeFile(this.#key, 'template/new', undefined, this.#of)
    if (!sent.ok) return this.refuse('template', sent.message, sent.line)
    const files = { ...this.#state.getValue().files, template: sent.content }
    this.#state.update({ files, template: sent.content, problem: undefined })
  }

  /** Whether the template in the editor compiles; a refusal is shown on its tab. */
  async templateCompiles() {
    if (!this.templateChanged()) return true
    const sent = await sendTypeFile(
      this.#key,
      'template/check',
      this.#state.getValue().template,
      this.#of,
    )
    if (!sent.ok) this.refuse('template', sent.message, sent.line)
    return sent.ok
  }

  async saveTemplate() {
    if (!this.templateChanged()) return true
    const content = this.#state.getValue().template
    const sent = await sendTypeFile(this.#key, 'template', content, this.#of)
    if (!sent.ok) {
      this.refuse('template', sent.message, sent.line)
      return false
    }
    this.#state.update({ files: { ...this.#state.getValue().files, template: content } })
    return true
  }

  async saveSource() {
    const content = this.#state.getValue().source
    const sent = await sendTypeFile(this.#key, 'source', content, this.#of)
    if (!sent.ok) this.refuse('source', sent.message, sent.line)
    return sent.ok
  }
}

export { CromboloTypeFilesContext as api }
