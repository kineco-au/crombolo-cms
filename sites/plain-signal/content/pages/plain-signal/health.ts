import { page } from '@crombolo/crombolo/content'
import { sectionPage } from '../../../components/pages/sectionPage.type.ts'

export default page(sectionPage, {
  name: 'Health',
  order: 0,
  values: {
    title: 'Health',
    standfirst: 'Where AI is reaching patients: screening, treatment and the tools doctors use.',
  },
})
