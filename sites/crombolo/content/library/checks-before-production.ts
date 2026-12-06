import { element } from '@crombolo/crombolo/content'
import { feature } from '../../components/content-types/feature.type.ts'

export default element(feature, {
  key: 'eda4ab14-74bf-446d-bb3e-064be4e5913b',
  name: 'Checks before production',
  order: 15,
  values: {
    heading: 'Checks before production',
    detail: `crombolo components check compiles every template in CI, so a broken page is caught before a visitor sees it.`,
  },
})
