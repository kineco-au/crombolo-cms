import { page } from '@crombolo/crombolo/content'
import { sectionPage } from '../../../components/content-types/sectionPage.type.ts'

export default page(sectionPage, {
  name: 'Discovery',
  order: 2,
  values: {
    title: 'Discovery',
    standfirst: 'AI in the lab and at the blackboard: science and mathematics.',
  },
})
