import { element } from '@crombolo/crombolo/content'
import { feature } from '../../components/content-types/feature.type.ts'

export default element(feature, {
  key: '566477d3-97a4-446b-b9f1-d9b0f810caa8',
  name: 'Your content model in Git',
  order: 12,
  values: {
    heading: 'Structure and workflows as code',
    detail: `Page types, forms and approval workflows are TypeScript files in your repository. Your editor checks them as you type, templates are typed from them, and every change can be reviewed in a pull request.`,
  },
})
