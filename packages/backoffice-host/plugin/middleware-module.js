/** Story 770: one middleware module, opened from Components' Middleware row: where each runs. */
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { middlewareFiles } from './middleware-client.js'
import {
  MIDDLEWARE,
  MIDDLEWARE_CHANGED,
  middlewareReadOnlyWords,
  stageLabel,
} from './middleware-model.js'
import { CromboloModuleEditorElement } from './module-editor.js'

const ROW = {
  making: 'A new middleware',
  heading: 'Middleware',
  folder: 'middleware',
  changed: MIDDLEWARE_CHANGED,
  at: MIDDLEWARE,
  files: middlewareFiles,
  readOnlyWords: middlewareReadOnlyWords,
  items: (module) => module?.middleware ?? [],
  count: (n) => `${n} middleware`,
  item: ({ name, stage, matcher }) => html`<strong>${name}</strong>
    <span class="quiet">${stageLabel(stage)}</span>
    ${
      matcher.length > 0
        ? matcher.map((path) => html`<code>${path}</code>`)
        : html`<span class="quiet">Every page</span>`
    }`,
}

export default class CromboloMiddlewareModuleElement extends CromboloModuleEditorElement {
  get row() {
    return ROW
  }

  static styles = [
    CromboloModuleEditorElement.styles,
    css`
      code {
        overflow-wrap: anywhere;
      }
    `,
  ]
}

if (!customElements.get('crombolo-middleware-module'))
  customElements.define('crombolo-middleware-module', CromboloMiddlewareModuleElement)
