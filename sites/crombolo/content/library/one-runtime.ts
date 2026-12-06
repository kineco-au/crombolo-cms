import { element } from '@crombolo/crombolo/content'
import { feature } from '../../components/content-types/feature.type.ts'

export default element(feature, {
  key: '6bd08968-76a1-4f96-a7bf-453bad090fdc',
  name: 'One runtime',
  order: 13,
  values: {
    heading: 'One runtime',
    detail: 'Bun runs the server, the build and the tests. No Node toolchain and no .NET SDK.',
  },
})
