import { page } from '@crombolo/crombolo/content'
import { developerPage } from '../../../../components/content-types/developerPage.type.ts'

export default page(developerPage, {
  key: '3c1e9b52-7d40-4f18-9a6e-150c11ec0150',
  name: 'Command line',
  order: 0,
  values: {
    title: 'The crombolo command line',
    umbracoRedirect: '/home/docs/reference/command-line',
  },
})
