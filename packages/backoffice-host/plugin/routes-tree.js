/** Story 767: Routes, a row of Components: the modules under `components/routes/`. */
import { CromboloModuleTreeElement } from './module-tree.js'
import { routeFiles } from './routes-client.js'
import { answersWords, ROUTES, ROUTES_CHANGED, routeChoices, routesUnder } from './routes-model.js'

const ROW = {
  label: 'Routes',
  icon: 'icon-flag',
  moduleIcon: 'icon-document',
  folder: 'routes',
  changed: ROUTES_CHANGED,
  at: ROUTES,
  files: routeFiles,
  choices: routeChoices,
  under: routesUnder,
  usedBy: answersWords,
}

export default class CromboloRoutesTreeElement extends CromboloModuleTreeElement {
  get row() {
    return ROW
  }
}

if (!customElements.get('crombolo-routes-tree'))
  customElements.define('crombolo-routes-tree', CromboloRoutesTreeElement)
