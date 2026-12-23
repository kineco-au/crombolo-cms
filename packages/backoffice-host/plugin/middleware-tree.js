/** Story 770: Middleware, a row of Components: the modules under `components/middleware/`. */

import { middlewareFiles } from './middleware-client.js'
import {
  MIDDLEWARE,
  MIDDLEWARE_CHANGED,
  middlewareChoices,
  middlewareUnder,
  runsWords,
} from './middleware-model.js'
import { CromboloModuleTreeElement } from './module-tree.js'

const ROW = {
  label: 'Middleware',
  icon: 'icon-layers',
  moduleIcon: 'icon-document',
  folder: 'middleware',
  changed: MIDDLEWARE_CHANGED,
  at: MIDDLEWARE,
  files: middlewareFiles,
  choices: middlewareChoices,
  under: middlewareUnder,
  usedBy: runsWords,
}

export default class CromboloMiddlewareTreeElement extends CromboloModuleTreeElement {
  get row() {
    return ROW
  }
}

if (!customElements.get('crombolo-middleware-tree'))
  customElements.define('crombolo-middleware-tree', CromboloMiddlewareTreeElement)
