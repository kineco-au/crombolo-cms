/**
 * Preview for a page type (story 501): saves in a workspace, then opens a page of the type in the
 * site's preview, the one last previewed from this type in this browser, else the one
 * edited last. Its menu lists the type's recent pages to pick another. Registered by
 * `type-tabs.js`.
 */
import { UMB_CONTENT_TYPE_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/content-type'
import { UmbPreviewController } from '@umbraco-cms/backoffice/preview'
import { UmbWorkspaceActionBase } from '@umbraco-cms/backoffice/workspace'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'
import { saveType } from './type-save.js'
import { previewedKey, previewPage } from './type-tabs.js'
import { inAWorkspace } from './workspace-client.js'

/** Saves the type, but in Main, where nothing is typed; then previews `page`, or the one `previewPage` chooses. */
export async function previewType(host, page) {
  const workspace = await host.getContext(UMB_CONTENT_TYPE_WORKSPACE_CONTEXT)
  const files = await host.getContext(CROMBOLO_TYPE_FILES_CONTEXT)
  const key = workspace?.getUnique?.()
  const pages = files?.getFiles()?.pages ?? []
  const chosen = page ?? previewPage(pages, localStorage.getItem(previewedKey(key)))
  if (!chosen) return
  if (inAWorkspace()) await saveType(workspace, files)
  localStorage.setItem(previewedKey(key), chosen.key)
  await new UmbPreviewController(host).preview({
    unique: chosen.key,
    urlProviderAlias: 'umbDocumentUrlProvider',
  })
}

export class CromboloTypePreviewAction extends UmbWorkspaceActionBase {
  async execute() {
    await previewType(this)
  }
}

export { CromboloTypePreviewAction as api }
