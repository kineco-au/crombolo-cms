/**
 * Story 581: a page, media or Library item open in the back office and the picker under Site
 * say the same language (`agree` in `language-model.js`). Registered by `languages.js`.
 */
import { UmbControllerBase } from '@umbraco-cms/backoffice/class-api'
import { UMB_APP_LANGUAGE_CONTEXT } from '@umbraco-cms/backoffice/language'
import { UMB_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/workspace'
import { addressIn, agree, opensUnnamed } from './language-model.js'
import { opened } from './language-open-items.js'

export class CromboloLanguageFollow extends UmbControllerBase {
  #workspace
  #languages
  #chosen
  #sides = []
  #named = !opensUnnamed(location.pathname)
  #closed

  constructor(host) {
    super(host)
    this.consumeContext(UMB_WORKSPACE_CONTEXT, (workspace) => {
      this.#closed?.()
      // An item opened over another leaves the one below, and the picker, as they are.
      if (!workspace || workspace.modalContext) {
        this.#workspace = undefined
        return
      }
      this.#workspace = workspace
      this.#closed = opened(workspace)
      this.observe(
        workspace.splitView?.activeVariantsInfo,
        (sides) => {
          this.#sides = sides ?? []
          this.#agree()
        },
        'crombolo-language-sides',
      )
    })
    this.consumeContext(UMB_APP_LANGUAGE_CONTEXT, (languages) => {
      this.#languages = languages
      this.observe(
        languages?.appLanguageCulture,
        (chosen) => {
          const before = this.#chosen
          this.#chosen = chosen
          if (before && chosen && before !== chosen) this.#open(chosen)
          else this.#agree()
        },
        'crombolo-language-chosen',
      )
    })
    window.addEventListener('changestate', this.#moved)
    window.addEventListener('popstate', this.#moved)
  }

  #moved = () => {
    if (opensUnnamed(location.pathname)) this.#named = false
  }

  #agree() {
    const next = agree({ sides: this.#sides, chosen: this.#chosen, named: this.#named })
    if (this.#sides.some((side) => side.culture)) this.#named = true
    if (next?.open) this.#open(next.open)
    if (next?.choose) this.#choose(next.choose)
  }

  #choose(culture) {
    try {
      this.#languages?.setLanguage(culture)
    } catch {
      // A language deleted since the item was opened.
    }
  }

  #open(culture) {
    if (this.#sides.length !== 1 || !this.#sides[0].culture) return
    if (this.#sides[0].culture === culture) return
    const address = addressIn(
      location.pathname,
      this.#workspace?.splitView?.getWorkspaceRoute?.(),
      culture,
    )
    if (address) history.replaceState(null, '', `${address}${location.search}`)
  }

  destroy() {
    this.#closed?.()
    window.removeEventListener('changestate', this.#moved)
    window.removeEventListener('popstate', this.#moved)
    super.destroy()
  }
}

export { CromboloLanguageFollow as api }
