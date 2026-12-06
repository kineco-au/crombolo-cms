import { element } from '@crombolo/crombolo/content'
import { feature } from '../../components/content-types/feature.type.ts'

export default element(feature, {
  key: '6a683488-cad5-4765-b253-044090a86505',
  name: 'Edits that never overwrite each other',
  order: 10,
  values: {
    heading: 'Edits that never overwrite each other',
    detail: `If someone else saved a page after you opened it, you are told before your save would replace their work, and your changes stay on screen.`,
  },
})
