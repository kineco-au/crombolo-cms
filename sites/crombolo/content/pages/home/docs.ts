import { page } from '@crombolo/crombolo/content'
import { docsSection } from '../../../components/content-types/docsSection.type.ts'

export default page(docsSection, {
  key: '3ae2a2eb-66a7-40a2-bcbf-72d32bc0b5d6',
  name: 'Docs',
  order: 1,
  values: {
    title: 'Crombolo docs',
    standfirst: `Guides to building and running a crombolo site, and a reference generated from the product itself.`,
  },
})
