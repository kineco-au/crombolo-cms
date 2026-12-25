/**
 * Story 581: a media item's *Languages* list, saying which have a file. Umbraco gives pages and
 * Library items a list of their own and media the plain one, so its editor is extended to show
 * this in its place.
 */
import { css, html, ifDefined, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UMB_MEDIA_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/media'
import { UmbWorkspaceSplitViewVariantSelectorElement } from '@umbraco-cms/backoffice/workspace'
import { fileLine } from './language-model.js'

class CromboloMediaVariantSelectorElement extends UmbWorkspaceSplitViewVariantSelectorElement {
  static properties = { _files: { state: true } }

  constructor() {
    super()
    this.consumeContext(UMB_MEDIA_WORKSPACE_CONTEXT, (workspace) => {
      this.observe(
        workspace?.values,
        (values) => {
          this._files = (values ?? [])
            .filter(({ alias, value }) => alias === 'umbracoFile' && value?.src)
            .map(({ culture }) => culture ?? null)
        },
        'crombolo-language-files',
      )
    })
  }

  _renderVariantDetails({ culture, variant }) {
    return fileLine({
      created: Boolean(variant?.name),
      hasFile: Boolean(this._files?.includes(culture)),
      readOnly: this._readOnlyCultures.includes(culture),
    })
  }

  updated(changed) {
    super.updated(changed)
    // A language nobody must fill in is taken away by clearing its name, so that is no mistake.
    const name = this.renderRoot.querySelector('#name-input')
    if (name) name.required = this._activeVariant?.language?.isMandatory !== false
  }

  // Umbraco's names are white on the menu's white, and its button shows only under the pointer.
  static styles = [
    ...[UmbWorkspaceSplitViewVariantSelectorElement.styles].flat(),
    css`
      .switch-button {
        color: var(--uui-color-text);
        font-family: inherit;
      }
      .variant-name uui-tag {
        display: none;
      }
      .variant > .split-view {
        display: flex;
        flex: none;
        position: static;
        align-self: center;
        margin-right: var(--uui-size-space-4);
      }
    `,
  ]
}

customElements.define('crombolo-media-variant-selector', CromboloMediaVariantSelectorElement)

const splitViewOf = (Base) =>
  class CromboloMediaSplitViewElement extends Base {
    render() {
      if (!this._variants) return nothing
      return html`<div id="splitViews">
          ${repeat(
            this._variants,
            (view) => [view.index, view.culture, view.segment, this._variants.length].join('_'),
            (view) =>
              html`<umb-workspace-split-view
                .displayNavigation=${view.index === this._variants.length - 1}
                .overrides=${this._overrides}
                .splitViewIndex=${view.index}
              >
                <umb-icon slot="icon" name=${ifDefined(this._icon)}></umb-icon>
                <crombolo-media-variant-selector
                  slot="variant-selector"
                ></crombolo-media-variant-selector>
              </umb-workspace-split-view>`,
          )}
        </div>
        <umb-workspace-footer alias="Umb.Workspace.Media"></umb-workspace-footer>`
    }
  }

let made

/** Umbraco's media editor, with the split view above in place of its own. */
export function languageEditor(Base) {
  if (made) return made
  const plain = customElements.get('umb-media-workspace-split-view')
  customElements.define('crombolo-media-split-view', splitViewOf(plain))
  made = class CromboloMediaEditorElement extends Base {
    _splitViewElement = document.createElement('crombolo-media-split-view')
  }
  customElements.define('crombolo-media-editor', made)
  return made
}
