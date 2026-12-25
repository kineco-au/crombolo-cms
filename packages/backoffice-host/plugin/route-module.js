/**
 * Story 767: one route module, opened from Components' Routes row: the addresses it answers. A
 * save asks first where it turns a protection off or hides a page.
 */
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import { CromboloModuleEditorElement } from './module-editor.js'
import { badgeStyles, routeBadges } from './route-badges.js'
import { routeFiles } from './routes-client.js'
import {
  afterCheck,
  mayCallWords,
  ROUTES,
  ROUTES_CHANGED,
  routesCount,
  routesReadOnlyWords,
} from './routes-model.js'

const sure = (host, name, asks) =>
  ask(host, {
    headline: `Save ${name}?`,
    content: html`${asks.map(
      ({ address, says }) => html`<p style="margin: 0"><code>${address}</code> ${says}.</p>`,
    )}`,
    confirmLabel: 'Save',
    color: 'positive',
  })

const ROW = {
  making: 'A new route',
  heading: 'Routes',
  folder: 'routes',
  changed: ROUTES_CHANGED,
  at: ROUTES,
  files: routeFiles,
  readOnlyWords: routesReadOnlyWords,
  items: (module) => module?.routes ?? [],
  count: routesCount,
  item: (route) => html`<code>${route.address}</code>
    <span class="quiet">${route.methods.join(', ')}</span>
    <span class="quiet">${mayCallWords(route)}</span>
    ${routeBadges(route)}`,
  async before(host, { name, path, content }) {
    const { next, message, asks } = afterCheck(await routeFiles.check(path, content))
    if (next === 'problem') return { message }
    return next === 'ask' && !(await sure(host, name, asks)) ? {} : undefined
  },
}

export default class CromboloRouteModuleElement extends CromboloModuleEditorElement {
  get row() {
    return ROW
  }

  static styles = [
    CromboloModuleEditorElement.styles,
    badgeStyles,
    css`
      code {
        font-weight: 700;
        overflow-wrap: anywhere;
      }
    `,
  ]
}

if (!customElements.get('crombolo-route-module'))
  customElements.define('crombolo-route-module', CromboloRouteModuleElement)
