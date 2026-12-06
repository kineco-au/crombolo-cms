import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  key: '36955f6e-d110-469e-b280-72096eccd148',
  name: 'Home',
  order: 0,
  values: {
    title: 'Welcome to Crombolo',
    image: '/crombolo-logo.png',
    description: `Your new site is up and running. This page is a Content Page: change its title, image and description in the back office, add pages beneath it, and make its template, components/content-types/contentPage.tsx, your own.`,
  },
})
