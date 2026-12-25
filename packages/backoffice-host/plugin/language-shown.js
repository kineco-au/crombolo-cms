/** Story 581: the language chosen under Site, for anything that shows items in it. */
import { UMB_APP_LANGUAGE_CONTEXT } from '@umbraco-cms/backoffice/language'

/**
 * Tells `tell` the language chosen, the default and every one's name, now and when any changes.
 *
 * @param {any} host an element or controller that can consume a context
 * @param {(shown: { culture: string, defaultCulture?: string, nameOf: (culture: string) => string }) => void} tell
 */
export function followLanguage(host, tell) {
  let culture
  let languages = []
  const say = () => {
    if (!culture) return
    tell({
      culture,
      defaultCulture: languages.find((language) => language.isDefault)?.unique,
      nameOf: (wanted) => languages.find((l) => l.unique === wanted)?.name ?? wanted,
    })
  }
  host.consumeContext(UMB_APP_LANGUAGE_CONTEXT, (context) => {
    host.observe(
      context?.languages,
      (found) => {
        languages = found ?? []
        say()
      },
      'crombolo-shown-languages',
    )
    host.observe(
      context?.appLanguageCulture,
      (chosen) => {
        culture = chosen
        say()
      },
      'crombolo-shown-language',
    )
  })
}
