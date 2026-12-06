import { page } from '@crombolo/crombolo/content'
import { blogList } from '../../../components/content-types/blogList.type.ts'

export default page(blogList, {
  name: { 'en-US': 'Blog', 'es-ES': 'Blog' },
  order: 4,
  values: {
    postsPerPage: 4,
    'en-US': { title: 'Blog', intro: 'Crombolo articles and notes from the team' },
    'es-ES': { title: 'Blog', intro: 'Artículos de Crombolo y notas del equipo' },
  },
})
