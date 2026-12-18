/**
 * Translations, a dashboard in Content and in Translation: the list of jobs, and New
 * translation job at `new` below it (story 600), started from pages at `new/pages/<keys>` or a
 * dictionary item at `new/dictionary/<key>`.
 */
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'

const newJob = () => import('./translation-new-job.js')

export default class CromboloTranslationScreenElement extends UmbLitElement {
  #routes = [
    {
      path: 'new/:kind/:keys',
      component: newJob,
      setup: (element, info) => {
        element.start = info.match.params
      },
    },
    {
      path: 'new',
      component: newJob,
      setup: (element) => {
        element.start = {}
      },
    },
    { path: '', component: () => import('./translation-dashboard.js') },
  ]

  render() {
    return html`<umb-router-slot .routes=${this.#routes}></umb-router-slot>`
  }

  static styles = css`
    :host,
    umb-router-slot {
      display: block;
      height: 100%;
    }
  `
}

customElements.define('crombolo-translation-screen', CromboloTranslationScreenElement)
