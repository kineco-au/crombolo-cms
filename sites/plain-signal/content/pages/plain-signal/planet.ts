import { page } from '@crombolo/crombolo/content'
import { sectionPage } from '../../../components/pages/sectionPage.type.ts'

export default page(sectionPage, {
  name: 'Planet',
  order: 1,
  values: {
    title: 'Planet',
    standfirst: 'Weather, climate and the systems that keep the lights on.',
  },
})
