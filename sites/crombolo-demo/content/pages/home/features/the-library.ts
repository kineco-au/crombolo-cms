import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'The Library', 'es-ES': 'La Biblioteca' },
  order: 1,
  values: {
    category: ['editing'],
    role: ['editors'],
    stage: ['write'],
    image: '/library-person.jpg',
    'en-US': {
      title: 'The Library',
      summary: 'Shared content lives in one place, and pages point at it.',
      body: html`<p>People, menus and anything else used more than once belong in the Library. Elements can be kept in folders and picked from any page.</p><p>The names on this site's blog posts read from them: change a person once, and every post they wrote follows.</p>`,
    },
    'es-ES': {
      title: 'La Biblioteca',
      summary: 'El contenido compartido vive en un solo lugar y las páginas apuntan a él.',
      body: html`<p>Las personas, los menús y todo lo que se usa más de una vez pertenecen a la Biblioteca. Los elementos se pueden ordenar en carpetas y elegir desde cualquier página.</p><p>Los nombres de los artículos del blog leen de ellos: cambia a una persona una vez y todos sus artículos lo reflejan.</p>`,
    },
  },
})
