import { page } from '@crombolo/crombolo/content'
import { searchPage } from '../../../components/content-types/searchPage.type.ts'

export default page(searchPage, {
  name: { 'en-US': 'Search', 'es-ES': 'Buscar' },
  order: 8,
  values: { 'en-US': { title: 'Search' }, 'es-ES': { title: 'Buscar' } },
})
