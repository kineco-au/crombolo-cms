/**
 * The languages that content is written in. A workspace can add one, which nothing can be written
 * in until the workspace is published (story 897), so in a workspace it is left out here; the
 * Languages screen and the dictionary read their own list, and keep it. Registered by `languages.js`.
 */
import { UmbAppLanguageContext } from '@umbraco-cms/backoffice/language'
import { UmbArrayState } from '@umbraco-cms/backoffice/observable-api'
import { callerAt, managementUrl, workspaceHeaders } from './api.js'
import { heldByMain } from './language-model.js'

const mainLanguages = callerAt(() => managementUrl('/language'))

export class CromboloAppLanguageContext extends UmbAppLanguageContext {
  #written = new UmbArrayState([], (language) => language.unique)
  #known

  constructor(host) {
    super(host)
    this.observe(this.languages, (languages) => this.#keep(languages), 'crombolo-all-languages')
    const written = this.#written
    this.#known = new Promise((resolve) => {
      this.observe(
        written.asObservable(),
        (languages) => languages.length > 0 && resolve(),
        'crombolo-languages-known',
      )
    })
    this.languages = written.asObservable()
    this.cultures = written.asObservablePart((all) => all.map((language) => language.unique))
    this.appDefaultLanguage = written.asObservablePart((all) =>
      all.find((language) => language.isDefault),
    )
    this.moreThanOneLanguage = written.asObservablePart((all) => all.length > 1)
    this.appMandatoryLanguages = written.asObservablePart((all) =>
      all.filter((language) => language.isMandatory),
    )
  }

  async getMandatoryLanguages() {
    await this.#known
    return this.#written.getValue().filter((language) => language.isMandatory)
  }

  async #keep(languages) {
    if (languages.length === 0) return
    const inWorkspace = Object.keys(workspaceHeaders()).length > 0
    const main = inWorkspace ? await mainLanguages('?skip=0&take=1000').catch(() => null) : null
    const written = heldByMain(languages, main?.items)
    const chosen = this.getAppCulture()
    // Chosen before Main had answered, as the one used last.
    if (chosen && !written.some((language) => language.unique === chosen))
      this.setLanguage((written.find((language) => language.isDefault) ?? written[0]).unique)
    this.#written.setValue(written)
  }
}

export { CromboloAppLanguageContext as api }
