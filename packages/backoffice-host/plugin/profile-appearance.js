/** The theme, in *Your profile* (stories 049, 870). `theme-sync.js` keeps the choice. */
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_THEME_CONTEXT } from '@umbraco-cms/backoffice/themes'
import { profileStyles } from './profile-styles.js'

export default class CromboloProfileAppearanceElement extends UmbLitElement {
  static properties = { _themes: { state: true }, _chosen: { state: true } }

  #context

  constructor() {
    super()
    this._themes = []
    this.consumeContext(UMB_THEME_CONTEXT, (context) => {
      this.#context = context
      this.observe(
        context?.theme,
        (alias) => {
          this._chosen = alias
        },
        'crombolo-profile-theme',
      )
    })
    this.observe(umbExtensionsRegistry.byType('theme'), (themes) => {
      this._themes = themes
    })
  }

  render() {
    if (this._themes.length === 0) return nothing
    return html`<uui-box headline="Appearance">
      <div class="field">
        <span class="label">Theme</span>
        <uui-select
          label="Theme"
          .options=${this._themes.map(({ name, alias }) => ({
            name,
            value: alias,
            selected: alias === this._chosen,
          }))}
          @change=${(event) => this.#context?.setThemeByAlias(event.target.value.toString())}
        ></uui-select>
      </div>
    </uui-box>`
  }

  static styles = profileStyles
}

customElements.define('crombolo-profile-appearance', CromboloProfileAppearanceElement)
